import crypto from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  attributionEvents,
  clickFingerprints,
  contacts,
  settings,
  smartLinks,
} from "../db/schema.ts";
import {
  normalizeMobileWebhook,
  type MobilePlatform,
  type NormalizedMobileWebhook,
} from "./attribution.ts";
import { dispatchAgentWebhook } from "./intelligence.ts";
import { distillPlaybookWinFromConversion } from "./learning-server.ts";

const EVENT_TAG_MAP: Record<string, string> = {
  install: "app-installed",
  trial_started: "trial-started",
  purchase: "paid-subscriber",
  refund: "refunded",
};

export function hashClientIp(ip: string, salt?: string): string {
  const effectiveSalt =
    salt ?? process.env.ATTRIBUTION_HASH_SALT ?? "appchat-v1";
  return crypto
    .createHash("sha256")
    .update(`${ip.trim()}:${effectiveSalt}`)
    .digest("hex");
}

export function getMatchWindowMs(): number {
  const raw = Number(process.env.ATTRIBUTION_MATCH_WINDOW_HOURS ?? "24");
  const hours = Number.isFinite(raw) ? Math.min(168, Math.max(1, raw)) : 24;
  return hours * 60 * 60 * 1000;
}

export function getConfiguredMobileWebhookSecret(): string {
  const envSecret = (process.env.MOBILE_WEBHOOK_SECRET || "").trim();
  if (envSecret) return envSecret;

  try {
    const row = db
      .select()
      .from(settings)
      .where(eq(settings.key, "mobile_webhook_secret"))
      .get();
    return (row?.value || "").trim();
  } catch {
    return "";
  }
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyMobileWebhookAuth(
  request: Request,
  configuredSecret?: string
): boolean {
  const secret = (configuredSecret ?? "").trim();
  if (!secret) return true;

  const authHeader = (request.headers.get("authorization") || "").trim();
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const customHeader = (request.headers.get("x-appchat-secret") || "").trim();
  let querySecret = "";
  try {
    querySecret = (new URL(request.url).searchParams.get("secret") || "").trim();
  } catch {
    // ignore malformed URL
  }

  const candidates = [
    bearerMatch?.[1]?.trim() || "",
    authHeader,
    customHeader,
    querySecret,
  ].filter(Boolean);

  return candidates.some((candidate) => timingSafeMatch(candidate, secret));
}

export interface RecordMobileEventResult {
  ok: true;
  ignored?: boolean;
  duplicate?: boolean;
  id?: string;
  provider: NormalizedMobileWebhook["provider"];
  eventType: NormalizedMobileWebhook["eventType"];
  rawEventType: string;
  platform: NormalizedMobileWebhook["platform"];
  revenueCents: number;
  flowId: string | null;
  postId: string | null;
  contactId: string | null;
}

export function applyContactAttributionUpdate(params: {
  contactId: string;
  eventType: string;
  platform: string;
  revenueCents: number;
  now: string;
}): void {
  const contact = db
    .select()
    .from(contacts)
    .where(eq(contacts.id, params.contactId))
    .get();

  if (!contact) return;

  const tags = JSON.parse(contact.tagsJson) as string[];
  const customFields = JSON.parse(contact.customFieldsJson) as Record<
    string,
    string
  >;
  const autoTag = EVENT_TAG_MAP[params.eventType];
  if (autoTag && !tags.includes(autoTag)) {
    tags.push(autoTag);
  }
  customFields.platform = params.platform;
  if (params.revenueCents !== 0) {
    const prevLtv = Number(customFields.ltv_usd || "0");
    const nextLtv = Math.max(0, prevLtv + params.revenueCents / 100);
    customFields.ltv_usd = nextLtv.toFixed(2);
  }

  db.update(contacts)
    .set({
      tagsJson: JSON.stringify(tags),
      customFieldsJson: JSON.stringify(customFields),
      lastActiveAt: params.now,
    })
    .where(eq(contacts.id, params.contactId))
    .run();
}

export function recordMobileAttributionEvent(
  body: Record<string, unknown>,
  opts?: { suppressWebhook?: boolean }
): RecordMobileEventResult {
  const normalized = normalizeMobileWebhook(body);

  if (normalized.eventType === "ignored") {
    return {
      ok: true,
      ignored: true,
      provider: normalized.provider,
      eventType: normalized.eventType,
      rawEventType: normalized.rawEventType,
      platform: normalized.platform,
      revenueCents: 0,
      flowId: null,
      postId: null,
      contactId: null,
    };
  }

  if (normalized.externalEventId) {
    const existing = db
      .select({ id: attributionEvents.id })
      .from(attributionEvents)
      .where(
        and(
          eq(attributionEvents.provider, normalized.provider),
          eq(attributionEvents.externalEventId, normalized.externalEventId)
        )
      )
      .get();
    if (existing) {
      return {
        ok: true,
        duplicate: true,
        id: existing.id,
        provider: normalized.provider,
        eventType: normalized.eventType,
        rawEventType: normalized.rawEventType,
        platform: normalized.platform,
        revenueCents: 0,
        flowId: normalized.flowId,
        postId: normalized.postId,
        contactId: normalized.contactId,
      };
    }
  }

  // Backfill clickCode / flowId / postId / contactId / projectId from smart link or claimed profileId
  let clickCode = normalized.clickCode;
  let flowId = normalized.flowId;
  let postId = normalized.postId;
  let contactId = normalized.contactId;
  let projectId: string | null = null;

  if ((!clickCode || !flowId || !contactId || !postId) && normalized.profileId) {
    const claimed = db
      .select()
      .from(clickFingerprints)
      .where(eq(clickFingerprints.claimedProfileId, normalized.profileId))
      .orderBy(desc(clickFingerprints.claimedAt))
      .get();
    if (claimed) {
      clickCode = clickCode || claimed.clickCode;
      flowId = flowId || claimed.flowId;
      postId = postId || claimed.postId;
      contactId = contactId || claimed.contactId;
    }
  }

  if (clickCode && (!flowId || !contactId || !postId || !projectId)) {
    const link = db
      .select()
      .from(smartLinks)
      .where(eq(smartLinks.code, clickCode))
      .get();
    if (link) {
      flowId = flowId || link.flowId;
      postId = postId || link.postId;
      contactId = contactId || link.contactId;
      projectId = projectId || link.projectId;
    }
  }

  const now = new Date().toISOString();
  const id = `attr-${crypto.randomUUID().slice(0, 8)}`;

  try {
    db.insert(attributionEvents)
      .values({
        id,
        externalEventId: normalized.externalEventId,
        clickCode,
        flowId,
        postId,
        contactId,
        projectId,
        provider: normalized.provider,
        eventType: normalized.eventType,
        platform: normalized.platform,
        revenueCents: normalized.revenueCents,
        currency: normalized.currency,
        productId: normalized.productId,
        createdAt: now,
      })
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE") && normalized.externalEventId) {
      return {
        ok: true,
        duplicate: true,
        provider: normalized.provider,
        eventType: normalized.eventType,
        rawEventType: normalized.rawEventType,
        platform: normalized.platform,
        revenueCents: 0,
        flowId,
        postId,
        contactId,
      };
    }
    throw err;
  }

  if (contactId) {
    applyContactAttributionUpdate({
      contactId,
      eventType: normalized.eventType,
      platform: normalized.platform,
      revenueCents: normalized.revenueCents,
      now,
    });

    // Self-recursive learning: automatically distill winning DM copy on paid conversion
    if (normalized.eventType === "purchase") {
      try {
        distillPlaybookWinFromConversion({
          contactId,
          flowId,
          projectId,
          revenueCents: normalized.revenueCents,
        });
      } catch {
        // Never fail revenue ingestion if distillation hits an edge case
      }
    }
  }

  if (
    !opts?.suppressWebhook &&
    (normalized.eventType === "trial_started" ||
      normalized.eventType === "purchase" ||
      normalized.eventType === "refund")
  ) {
    dispatchAgentWebhook({
      event: `attribution.${normalized.eventType}`,
      provider: normalized.provider,
      platform: normalized.platform,
      revenueCents: normalized.revenueCents,
      currency: normalized.currency,
      productId: normalized.productId,
      clickCode,
      flowId,
      postId,
      contactId,
      timestamp: now,
    });
  }

  return {
    ok: true,
    id,
    provider: normalized.provider,
    eventType: normalized.eventType,
    rawEventType: normalized.rawEventType,
    platform: normalized.platform,
    revenueCents: normalized.revenueCents,
    flowId,
    postId,
    contactId,
  };
}

export function recordClickFingerprint(params: {
  clickCode: string;
  flowId?: string | null;
  postId?: string | null;
  contactId?: string | null;
  ip: string;
  platform: MobilePlatform;
  osMajor?: string | null;
  now?: Date;
}): string {
  const nowDate = params.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const expiresIso = new Date(nowDate.getTime() + getMatchWindowMs()).toISOString();
  const id = `fp-${crypto.randomUUID().slice(0, 10)}`;

  db.insert(clickFingerprints)
    .values({
      id,
      clickCode: params.clickCode,
      flowId: params.flowId ?? null,
      postId: params.postId ?? null,
      contactId: params.contactId ?? null,
      ipHash: hashClientIp(params.ip),
      platform: params.platform,
      osMajor: params.osMajor ?? null,
      createdAt: nowIso,
      expiresAt: expiresIso,
      claimedAt: null,
      claimedProfileId: null,
    })
    .run();

  return id;
}

export interface ClaimClickAttributionResult {
  matched: boolean;
  matchMethod?: "direct" | "fingerprint";
  clickCode?: string;
  flowId?: string | null;
  postId?: string | null;
  contactId?: string | null;
}

function recordDedupedInstall(params: {
  externalEventId: string;
  clickCode: string;
  flowId: string | null;
  postId: string | null;
  contactId: string | null;
  platform: MobilePlatform;
  now: string;
}): void {
  const existing = db
    .select({ id: attributionEvents.id })
    .from(attributionEvents)
    .where(
      and(
        eq(attributionEvents.provider, "appchat"),
        eq(attributionEvents.externalEventId, params.externalEventId)
      )
    )
    .get();
  if (existing) return;

  try {
    db.insert(attributionEvents)
      .values({
        id: `attr-${crypto.randomUUID().slice(0, 8)}`,
        externalEventId: params.externalEventId,
        clickCode: params.clickCode,
        flowId: params.flowId,
        postId: params.postId,
        contactId: params.contactId,
        provider: "appchat",
        eventType: "install",
        platform: params.platform,
        revenueCents: 0,
        currency: "USD",
        productId: null,
        createdAt: params.now,
      })
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE")) return;
    throw err;
  }

  if (params.contactId) {
    applyContactAttributionUpdate({
      contactId: params.contactId,
      eventType: "install",
      platform: params.platform,
      revenueCents: 0,
      now: params.now,
    });
  }
}

export function claimClickAttribution(params: {
  ip?: string | null;
  platform: MobilePlatform;
  osMajor?: string | null;
  profileId?: string | null;
  clickCode?: string | null;
}): ClaimClickAttributionResult {
  const now = new Date().toISOString();

  // 1. Deterministic claim when app already captured clickCode (Universal Link or Web-to-App)
  if (params.clickCode) {
    const link = db
      .select()
      .from(smartLinks)
      .where(eq(smartLinks.code, params.clickCode))
      .get();
    if (!link) return { matched: false };

    const extId = `direct:${link.code}:${params.profileId || "anon"}`;
    recordDedupedInstall({
      externalEventId: extId,
      clickCode: link.code,
      flowId: link.flowId,
      postId: link.postId,
      contactId: link.contactId,
      platform: params.platform,
      now,
    });

    return {
      matched: true,
      matchMethod: "direct",
      clickCode: link.code,
      flowId: link.flowId,
      postId: link.postId,
      contactId: link.contactId,
    };
  }

  // 2. Probabilistic deferred direct-link match within the configured window (default 24h)
  if (!params.ip) return { matched: false };
  const ipHash = hashClientIp(params.ip);

  const candidates = db
    .select()
    .from(clickFingerprints)
    .where(
      and(
        eq(clickFingerprints.ipHash, ipHash),
        eq(clickFingerprints.platform, params.platform),
        isNull(clickFingerprints.claimedAt),
        gt(clickFingerprints.expiresAt, now)
      )
    )
    .orderBy(desc(clickFingerprints.createdAt))
    .limit(20)
    .all();

  if (candidates.length === 0) return { matched: false };

  const ordered = params.osMajor
    ? [
        ...candidates.filter((c) => c.osMajor === params.osMajor),
        ...candidates.filter((c) => c.osMajor !== params.osMajor),
      ]
    : candidates;

  for (const candidate of ordered) {
    const updated = db
      .update(clickFingerprints)
      .set({
        claimedAt: now,
        claimedProfileId: params.profileId ?? null,
      })
      .where(
        and(
          eq(clickFingerprints.id, candidate.id),
          isNull(clickFingerprints.claimedAt)
        )
      )
      .run();

    if (updated.changes === 0) continue;

    recordDedupedInstall({
      externalEventId: `match:${candidate.id}`,
      clickCode: candidate.clickCode,
      flowId: candidate.flowId,
      postId: candidate.postId,
      contactId: candidate.contactId,
      platform: params.platform,
      now,
    });

    return {
      matched: true,
      matchMethod: "fingerprint",
      clickCode: candidate.clickCode,
      flowId: candidate.flowId,
      postId: candidate.postId,
      contactId: candidate.contactId,
    };
  }

  return { matched: false };
}
