import crypto from "node:crypto";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  attributionEvents,
  contacts,
  flows,
  smartLinks,
} from "@/db/schema";
import {
  getConfiguredMobileWebhookSecret,
  recordMobileAttributionEvent,
} from "@/lib/attribution-server";

export async function GET() {
  const allFlows = db.select().from(flows).all();
  const allContacts = db.select().from(contacts).all();
  const allLinks = db
    .select()
    .from(smartLinks)
    .orderBy(desc(smartLinks.createdAt))
    .all();
  const allEvents = db
    .select()
    .from(attributionEvents)
    .orderBy(desc(attributionEvents.createdAt))
    .all();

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

  return NextResponse.json({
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

  if (body.action === "simulate_webhook") {
    const result = recordMobileAttributionEvent(body);
    return NextResponse.json(result, {
      status: result.ignored || result.duplicate ? 200 : 201,
    });
  }

  const iosUrl = String(body.iosUrl || "").trim();
  const androidUrl = String(body.androidUrl || "").trim();
  const fallbackUrl = String(body.fallbackUrl || iosUrl || "").trim();

  if (!iosUrl && !fallbackUrl) {
    return NextResponse.json(
      { error: "At least an iOS App Store URL or Fallback URL is required" },
      { status: 400 }
    );
  }

  const code = `fc_${crypto.randomUUID().slice(0, 6)}`;
  const now = new Date().toISOString();
  const row = {
    code,
    flowId: body.flowId ? String(body.flowId) : null,
    contactId: body.contactId ? String(body.contactId) : null,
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
