import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  attributionEvents,
  clickFingerprints,
  contacts,
  flows,
  igAccounts,
  messages,
  playbookMemories,
  projects,
  smartLinks,
} from "@/db/schema";
import {
  claimClickAttribution,
  getConfiguredMobileWebhookSecret,
  recordClickFingerprint,
  recordMobileAttributionEvent,
} from "@/lib/attribution-server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = (searchParams.get("projectId") || "").trim() || null;

  const activeProject = projectId
    ? db.select().from(projects).where(eq(projects.id, projectId)).get() ?? null
    : null;

  const allFlowsRaw = db.select().from(flows).all();
  const allFlows = projectId
    ? allFlowsRaw.filter((f) => f.projectId === projectId)
    : allFlowsRaw;
  const flowIdSet = new Set(allFlows.map((f) => f.id));

  const allContacts = db.select().from(contacts).all();
  const allAccountsRaw = db.select().from(igAccounts).all();
  const allAccounts = projectId
    ? allAccountsRaw.filter((a) => a.projectId === projectId)
    : allAccountsRaw;

  const allLinksRaw = db
    .select()
    .from(smartLinks)
    .orderBy(desc(smartLinks.createdAt))
    .all();
  const allLinks = projectId
    ? allLinksRaw.filter(
        (l) => l.projectId === projectId || (l.flowId && flowIdSet.has(l.flowId))
      )
    : allLinksRaw;

  const allEventsRaw = db
    .select()
    .from(attributionEvents)
    .orderBy(desc(attributionEvents.createdAt))
    .all();
  const allEvents = projectId
    ? allEventsRaw.filter(
        (e) => e.projectId === projectId || (e.flowId && flowIdSet.has(e.flowId))
      )
    : allEventsRaw;

  const totalTriggers = allFlows.reduce((s, f) => s + f.triggerCount, 0);
  const linkClicks = allLinks.reduce((s, l) => s + l.clicks, 0);
  const eventClicks = allEvents.filter((e) => e.eventType === "click").length;
  const totalClicks = Math.max(linkClicks, eventClicks);

  const installs = allEvents.filter((e) => e.eventType === "install").length;
  const trials = allEvents.filter(
    (e) => e.eventType === "trial_started"
  ).length;
  const purchases = allEvents.filter((e) => e.eventType === "purchase").length;
  const refunds = allEvents.filter((e) => e.eventType === "refund").length;
  const totalRevenueCents = allEvents.reduce(
    (s, e) => s + (e.revenueCents || 0),
    0
  );
  const webhookAuthEnabled = Boolean(getConfiguredMobileWebhookSecret());
  const iosCount = allEvents.filter((e) => e.platform === "ios").length;
  const iosShare =
    allEvents.length > 0 ? Math.round((iosCount / allEvents.length) * 100) : 80;

  const flowMap = new Map(allFlows.map((f) => [f.id, f.name]));
  const contactMap = new Map(
    allContacts.map((c) => [
      c.id,
      { name: `${c.firstName} ${c.lastName}`.trim(), username: c.username },
    ])
  );

  // Per-flow ROI leaderboard
  const perFlow = allFlows
    .map((flow) => {
      const fEvents = allEvents.filter((e) => e.flowId === flow.id);
      const fLinks = allLinks.filter((l) => l.flowId === flow.id);
      const fClicks = Math.max(
        fLinks.reduce((s, l) => s + l.clicks, 0),
        fEvents.filter((e) => e.eventType === "click").length
      );
      const fInstalls = fEvents.filter((e) => e.eventType === "install").length;
      const fTrials = fEvents.filter(
        (e) => e.eventType === "trial_started"
      ).length;
      const fPurchases = fEvents.filter(
        (e) => e.eventType === "purchase"
      ).length;
      const fRevenueCents = fEvents.reduce((s, e) => s + e.revenueCents, 0);
      const revPerDmCents =
        flow.triggerCount > 0
          ? Math.round(fRevenueCents / flow.triggerCount)
          : 0;

      return {
        flowId: flow.id,
        flowName: flow.name,
        channel: flow.channel,
        triggers: flow.triggerCount,
        clicks: fClicks,
        installs: fInstalls,
        trials: fTrials,
        purchases: fPurchases,
        revenueCents: fRevenueCents,
        revPerDmCents,
      };
    })
    .sort((a, b) => b.revenueCents - a.revenueCents);

  // Per-post / Reel revenue leaderboard
  const postGroups = new Map<
    string,
    {
      postId: string;
      flowName: string;
      clicks: number;
      installs: number;
      trials: number;
      purchases: number;
      revenueCents: number;
    }
  >();

  for (const ev of allEvents) {
    const key = ev.postId || ev.flowId || "direct";
    const curr = postGroups.get(key) ?? {
      postId: key,
      flowName: ev.flowId ? flowMap.get(ev.flowId) ?? "Unlinked" : "Direct",
      clicks: 0,
      installs: 0,
      trials: 0,
      purchases: 0,
      revenueCents: 0,
    };
    if (ev.eventType === "click") curr.clicks += 1;
    if (ev.eventType === "install") curr.installs += 1;
    if (ev.eventType === "trial_started") curr.trials += 1;
    if (ev.eventType === "purchase") curr.purchases += 1;
    curr.revenueCents += ev.revenueCents;
    postGroups.set(key, curr);
  }

  const topPosts = Array.from(postGroups.values()).sort(
    (a, b) => b.revenueCents - a.revenueCents
  );

  // Per-account Creator Leaderboard (for multi-creator app campaigns)
  const perAccount = allAccounts
    .map((acc) => {
      const accFlows = allFlows.filter((f) => f.accountId === acc.id);
      const accFlowIds = new Set(accFlows.map((f) => f.id));
      const accTriggers = accFlows.reduce((s, f) => s + f.triggerCount, 0);
      const accLinks = allLinks.filter(
        (l) => l.flowId && accFlowIds.has(l.flowId)
      );
      const accEvents = allEvents.filter(
        (e) => e.flowId && accFlowIds.has(e.flowId)
      );
      const accClicks = Math.max(
        accLinks.reduce((s, l) => s + l.clicks, 0),
        accEvents.filter((e) => e.eventType === "click").length
      );
      const accPurchases = accEvents.filter(
        (e) => e.eventType === "purchase"
      ).length;
      const accRevenueCents = accEvents.reduce(
        (s, e) => s + (e.revenueCents || 0),
        0
      );
      return {
        accountId: acc.id,
        username: acc.username,
        flowCount: accFlows.length,
        triggers: accTriggers,
        clicks: accClicks,
        ctr:
          accTriggers > 0
            ? Math.round((accClicks / accTriggers) * 1000) / 10
            : 0,
        purchases: accPurchases,
        revenueCents: accRevenueCents,
        revPerDmCents:
          accTriggers > 0 ? Math.round(accRevenueCents / accTriggers) : 0,
      };
    })
    .sort((a, b) => b.revenueCents - a.revenueCents || b.clicks - a.clicks);

  return NextResponse.json({
    project: activeProject,
    summary: {
      totalTriggers,
      totalClicks,
      installs,
      trials,
      purchases,
      refunds,
      totalRevenueCents,
      iosShare,
      webhookAuthEnabled,
      revenuePerDmCents:
        totalTriggers > 0 ? Math.round(totalRevenueCents / totalTriggers) : 0,
      trialToPaidRate:
        trials > 0 ? Math.min(100, Math.round((purchases / trials) * 100)) : 0,
    },
    perFlow,
    perAccount,
    topPosts,
    smartLinks: allLinks.map((l) => ({
      ...l,
      flowName: l.flowId ? flowMap.get(l.flowId) ?? "Unlinked" : "Any Flow",
    })),
    recentEvents: allEvents.slice(0, 20).map((ev) => {
      const c = ev.contactId ? contactMap.get(ev.contactId) : undefined;
      return {
        ...ev,
        flowName: ev.flowId ? flowMap.get(ev.flowId) ?? "Unknown Flow" : "Direct",
        contactName: c?.name ?? "Anonymous",
        contactHandle: c?.username ?? "",
      };
    }),
  });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (body.action === "self_test") {
    const suffix = crypto.randomUUID().slice(0, 6);
    const now = new Date().toISOString();
    const testContactId = `contact-selftest-${suffix}`;
    const testLinkCode = `fc_test_${suffix}`;
    const testProfileId = `adapty_selftest_${suffix}`;
    const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
    const steps: Array<{ step: string; ok: boolean; detail: string }> = [];

    try {
      db.insert(contacts)
        .values({
          id: testContactId,
          externalId: null,
          firstName: "SelfTest",
          lastName: "User",
          username: `@selftest_${suffix}`,
          avatarColor: "from-emerald-500 to-teal-600",
          channel: "instagram",
          tagsJson: "[]",
          customFieldsJson: "{}",
          subscribed: 1,
          lastActiveAt: now,
          createdAt: now,
        })
        .run();

      db.insert(messages)
        .values([
          {
            id: `msg-st-u-${suffix}`,
            contactId: testContactId,
            flowId: null,
            sender: "user",
            channel: "instagram",
            eventType: "dm",
            content: "How much is the annual subscription?",
            buttonsJson: "[]",
            createdAt: new Date(Date.now() - 2000).toISOString(),
          },
          {
            id: `msg-st-b-${suffix}`,
            contactId: testContactId,
            flowId: null,
            sender: "bot",
            channel: "instagram",
            eventType: "dm",
            content: `Self-test converting reply (${suffix}): 7-day free trial included!`,
            buttonsJson: "[]",
            createdAt: new Date(Date.now() - 1000).toISOString(),
          },
        ])
        .run();

      db.insert(smartLinks)
        .values({
          code: testLinkCode,
          flowId: null,
          postId: `reel_selftest_${suffix}`,
          contactId: testContactId,
          channel: "instagram",
          label: "Self-Test Smart Link",
          iosUrl: "https://apps.apple.com/app/id000000000",
          androidUrl: "",
          fallbackUrl: "https://apps.apple.com/app/id000000000",
          clicks: 1,
          createdAt: now,
        })
        .run();
      steps.push({
        step: "Smart Link Minted",
        ok: true,
        detail: `/l/${testLinkCode}`,
      });

      const fpId = recordClickFingerprint({
        clickCode: testLinkCode,
        flowId: null,
        postId: `reel_selftest_${suffix}`,
        contactId: testContactId,
        ip: testIp,
        platform: "ios",
        osMajor: "18",
      });
      steps.push({
        step: "Click Fingerprint Recorded",
        ok: Boolean(fpId),
        detail: "IP hash + iOS 18 window stored",
      });

      const matchRes = claimClickAttribution({
        ip: testIp,
        platform: "ios",
        osMajor: "18",
        profileId: testProfileId,
      });
      steps.push({
        step: "Deferred /api/attribution/match",
        ok: matchRes.matched && matchRes.clickCode === testLinkCode,
        detail: matchRes.matched
          ? `Matched (${matchRes.matchMethod}) → bound ${testProfileId}`
          : "Match failed",
      });

      // Fire Adapty purchase webhook with ONLY profile_id (no custom_attributes)
      const purchaseRes = recordMobileAttributionEvent(
        {
          event_id: `adapty_st_${suffix}`,
          event_type: "subscription_initial_purchase",
          profile_id: testProfileId,
          event_properties: {
            store: "app_store",
            price_usd: 29.99,
            currency: "USD",
            vendor_product_id: "annual_2999",
          },
        },
        { suppressWebhook: true }
      );
      steps.push({
        step: "Adapty Webhook + profileId Bridge",
        ok:
          purchaseRes.eventType === "purchase" &&
          purchaseRes.contactId === testContactId &&
          purchaseRes.revenueCents === 2999,
        detail: `Attributed $29.99 → ${purchaseRes.contactId}`,
      });

      const mem = db
        .select()
        .from(playbookMemories)
        .where(eq(playbookMemories.sourceContactId, testContactId))
        .get();
      steps.push({
        step: "Auto-Distill Playbook Memory",
        ok: Boolean(mem && mem.revenueCents === 2999),
        detail: mem
          ? `Saved signal "${mem.signal}" ($29.99)`
          : "No memory distilled",
      });

      return NextResponse.json({
        ok: steps.every((s) => s.ok),
        steps,
      });
    } finally {
      // Clean up temporary self-test records so workspace metrics stay clean
      db.delete(playbookMemories)
        .where(eq(playbookMemories.sourceContactId, testContactId))
        .run();
      db.delete(attributionEvents)
        .where(eq(attributionEvents.contactId, testContactId))
        .run();
      db.delete(clickFingerprints)
        .where(eq(clickFingerprints.clickCode, testLinkCode))
        .run();
      db.delete(smartLinks).where(eq(smartLinks.code, testLinkCode)).run();
      db.delete(messages).where(eq(messages.contactId, testContactId)).run();
      db.delete(contacts).where(eq(contacts.id, testContactId)).run();
    }
  }

  if (body.action === "simulate_webhook") {
    const result = recordMobileAttributionEvent(body);
    return NextResponse.json(result, {
      status: result.ignored || result.duplicate ? 200 : 201,
    });
  }

  const iosUrl = String(body.iosUrl || "").trim();
  const androidUrl = String(body.androidUrl || "").trim();
  const fallbackUrl = String(body.fallbackUrl || iosUrl || "").trim();
  const channel = body.channel === "tiktok" ? "tiktok" : "instagram";

  const isValidHttpUrl = (raw: string) => {
    if (!raw) return true;
    try {
      const u = new URL(raw);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  };

  if (!iosUrl && !fallbackUrl) {
    return NextResponse.json(
      { error: "At least an iOS App Store URL or Fallback URL is required" },
      { status: 400 }
    );
  }
  if (
    !isValidHttpUrl(iosUrl) ||
    !isValidHttpUrl(androidUrl) ||
    !isValidHttpUrl(fallbackUrl)
  ) {
    return NextResponse.json(
      { error: "Smart link URLs must be valid http:// or https:// URLs" },
      { status: 400 }
    );
  }

  const code = `fc_${crypto.randomUUID().slice(0, 6)}`;
  const now = new Date().toISOString();
  const row = {
    code,
    flowId: body.flowId ? String(body.flowId) : null,
    contactId: body.contactId ? String(body.contactId) : null,
    channel,
    label: String(body.label || "App Deep Link").trim(),
    iosUrl: iosUrl || fallbackUrl,
    androidUrl,
    fallbackUrl: fallbackUrl || iosUrl,
    clicks: 0,
    createdAt: now,
  };

  db.insert(smartLinks).values(row).run();
  return NextResponse.json(row, { status: 201 });
}
