import { desc, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { contacts, messages, settings } from "../db/schema.ts";
import { serializeContact } from "./serializers.ts";
import type { ContactRecord } from "./types.ts";

export interface SafetyPolicy {
  maxDmsPerHour: number;
  maxDmsPerDay: number;
  jitterMinSec: number;
  jitterMaxSec: number;
  autoPauseOnHumanReplyHours: number;
  requireWarmOpener: boolean;
}

export const DEFAULT_SAFETY_POLICY: SafetyPolicy = {
  maxDmsPerHour: 100,
  maxDmsPerDay: 600,
  jitterMinSec: 3,
  jitterMaxSec: 12,
  autoPauseOnHumanReplyHours: 12,
  requireWarmOpener: true,
};

export function getSafetyPolicy(): SafetyPolicy {
  const row = db
    .select()
    .from(settings)
    .where(eq(settings.key, "safety_policy_json"))
    .get();
  if (!row?.value) return { ...DEFAULT_SAFETY_POLICY };
  try {
    const parsed = JSON.parse(row.value) as Partial<SafetyPolicy>;
    return {
      maxDmsPerHour:
        typeof parsed.maxDmsPerHour === "number" && parsed.maxDmsPerHour > 0
          ? Math.min(500, Math.round(parsed.maxDmsPerHour))
          : DEFAULT_SAFETY_POLICY.maxDmsPerHour,
      maxDmsPerDay:
        typeof parsed.maxDmsPerDay === "number" && parsed.maxDmsPerDay > 0
          ? Math.min(5000, Math.round(parsed.maxDmsPerDay))
          : DEFAULT_SAFETY_POLICY.maxDmsPerDay,
      jitterMinSec:
        typeof parsed.jitterMinSec === "number" && parsed.jitterMinSec >= 0
          ? Math.min(60, parsed.jitterMinSec)
          : DEFAULT_SAFETY_POLICY.jitterMinSec,
      jitterMaxSec:
        typeof parsed.jitterMaxSec === "number" && parsed.jitterMaxSec >= 0
          ? Math.min(120, parsed.jitterMaxSec)
          : DEFAULT_SAFETY_POLICY.jitterMaxSec,
      autoPauseOnHumanReplyHours:
        typeof parsed.autoPauseOnHumanReplyHours === "number" &&
        parsed.autoPauseOnHumanReplyHours >= 0
          ? Math.min(168, parsed.autoPauseOnHumanReplyHours)
          : DEFAULT_SAFETY_POLICY.autoPauseOnHumanReplyHours,
      requireWarmOpener:
        typeof parsed.requireWarmOpener === "boolean"
          ? parsed.requireWarmOpener
          : DEFAULT_SAFETY_POLICY.requireWarmOpener,
    };
  } catch {
    return { ...DEFAULT_SAFETY_POLICY };
  }
}

export function setSafetyPolicy(partial: Partial<SafetyPolicy>): SafetyPolicy {
  const current = getSafetyPolicy();
  const next: SafetyPolicy = {
    ...current,
    ...partial,
  };
  if (next.jitterMaxSec < next.jitterMinSec) {
    next.jitterMaxSec = next.jitterMinSec;
  }
  const now = new Date().toISOString();
  db.insert(settings)
    .values({
      key: "safety_policy_json",
      value: JSON.stringify(next),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: JSON.stringify(next), updatedAt: now },
    })
    .run();
  return next;
}

export function isContactAutomationPaused(
  contact: ContactRecord,
  nowMs: number = Date.now()
): { paused: boolean; reason?: string; until?: string } {
  if (!contact.subscribed || contact.tags.includes("opted-out")) {
    return { paused: true, reason: "Contact opted out" };
  }
  if (contact.customFields.bot_paused === "true") {
    return {
      paused: true,
      reason: contact.customFields.bot_pause_reason || "Paused by agent/human",
    };
  }
  const until = contact.customFields.bot_paused_until;
  if (until) {
    const untilMs = new Date(until).getTime();
    if (Number.isFinite(untilMs) && untilMs > nowMs) {
      return {
        paused: true,
        reason:
          contact.customFields.bot_pause_reason || "Human/agent takeover active",
        until,
      };
    }
  }
  return { paused: false };
}

export function pauseContactAutomation(
  contactId: string,
  opts: { hours?: number; permanent?: boolean; reason?: string } = {}
): { ok: boolean; pausedUntil?: string } {
  const row = db
    .select()
    .from(contacts)
    .where(eq(contacts.id, contactId))
    .get();
  if (!row) return { ok: false };
  const contact = serializeContact(row);
  const nextFields = { ...contact.customFields };

  if (opts.permanent) {
    nextFields.bot_paused = "true";
    delete nextFields.bot_paused_until;
  } else {
    const hours = opts.hours ?? getSafetyPolicy().autoPauseOnHumanReplyHours;
    if (hours <= 0) return { ok: true };
    const until = new Date(Date.now() + hours * 3600000).toISOString();
    nextFields.bot_paused_until = until;
    delete nextFields.bot_paused;
  }
  if (opts.reason) {
    nextFields.bot_pause_reason = opts.reason;
  }

  db.update(contacts)
    .set({ customFieldsJson: JSON.stringify(nextFields) })
    .where(eq(contacts.id, contactId))
    .run();

  return { ok: true, pausedUntil: nextFields.bot_paused_until };
}

export function resumeContactAutomation(contactId: string): { ok: boolean } {
  const row = db
    .select()
    .from(contacts)
    .where(eq(contacts.id, contactId))
    .get();
  if (!row) return { ok: false };
  const contact = serializeContact(row);
  const nextFields = { ...contact.customFields };
  delete nextFields.bot_paused;
  delete nextFields.bot_paused_until;
  delete nextFields.bot_pause_reason;

  db.update(contacts)
    .set({ customFieldsJson: JSON.stringify(nextFields) })
    .where(eq(contacts.id, contactId))
    .run();

  return { ok: true };
}

export function getSafetyStatus(
  nowMs: number = Date.now(),
  accountId?: string
) {
  const policy = getSafetyPolicy();
  const oneHourAgo = nowMs - 3600000;
  const oneDayAgo = nowMs - 86400000;

  const recentMsgs = accountId
    ? db
        .select()
        .from(messages)
        .where(eq(messages.accountId, accountId))
        .orderBy(desc(messages.createdAt))
        .all()
    : db.select().from(messages).orderBy(desc(messages.createdAt)).all();

  let dmsLastHour = 0;
  let dmsLast24h = 0;
  for (const m of recentMsgs) {
    if (m.sender !== "bot" && m.sender !== "agent") continue;
    const ts = new Date(m.createdAt).getTime();
    if (ts >= oneDayAgo) {
      dmsLast24h += 1;
      if (ts >= oneHourAgo) dmsLastHour += 1;
    }
  }

  const allContacts = db.select().from(contacts).all().map(serializeContact);
  const optedOutCount = allContacts.filter(
    (c) => !c.subscribed || c.tags.includes("opted-out")
  ).length;
  const pausedContactsCount = allContacts.filter(
    (c) =>
      c.subscribed &&
      !c.tags.includes("opted-out") &&
      isContactAutomationPaused(c, nowMs).paused
  ).length;

  const hourlyRemaining = Math.max(0, policy.maxDmsPerHour - dmsLastHour);
  const dailyRemaining = Math.max(0, policy.maxDmsPerDay - dmsLast24h);
  const throttled = hourlyRemaining === 0 || dailyRemaining === 0;
  const hourlyRatio = policy.maxDmsPerHour > 0 ? dmsLastHour / policy.maxDmsPerHour : 0;

  const health: "healthy" | "caution" | "throttled" = throttled
    ? "throttled"
    : hourlyRatio >= 0.75
    ? "caution"
    : "healthy";

  return {
    health,
    throttled,
    policy,
    velocity: {
      dmsLastHour,
      dmsLast24h,
      hourlyRemaining,
      dailyRemaining,
    },
    guards: {
      optedOutCount,
      pausedContactsCount,
    },
  };
}

export function computeHumanJitterMs(policy: SafetyPolicy = getSafetyPolicy()): number {
  const minMs = Math.max(0, policy.jitterMinSec * 1000);
  const maxMs = Math.max(minMs, policy.jitterMaxSec * 1000);
  if (maxMs === 0) return 0;
  return Math.round(minMs + Math.random() * (maxMs - minMs));
}
