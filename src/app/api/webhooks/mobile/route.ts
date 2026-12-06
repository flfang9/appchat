import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { attributionEvents, contacts, smartLinks } from "@/db/schema";
import { normalizeMobileWebhook } from "@/lib/attribution";

const EVENT_TAG_MAP: Record<string, string> = {
  install: "app-installed",
  trial_started: "trial-started",
  purchase: "paid-subscriber",
};

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const normalized = normalizeMobileWebhook(body);

  // Backfill flowId / contactId from smart link if clickCode provided
  let flowId = normalized.flowId;
  let postId = normalized.postId;
  let contactId = normalized.contactId;

  if (normalized.clickCode && (!flowId || !contactId || !postId)) {
    const link = db
      .select()
      .from(smartLinks)
      .where(eq(smartLinks.code, normalized.clickCode))
      .get();
    if (link) {
      flowId = flowId || link.flowId;
      postId = postId || link.postId;
      contactId = contactId || link.contactId;
    }
  }

  const now = new Date().toISOString();
  const id = `attr-${crypto.randomUUID().slice(0, 8)}`;

  db.insert(attributionEvents)
    .values({
      id,
      clickCode: normalized.clickCode,
      flowId,
      postId,
      contactId,
      provider: normalized.provider,
      eventType: normalized.eventType,
      platform: normalized.platform,
      revenueCents: normalized.revenueCents,
      currency: normalized.currency,
      productId: normalized.productId,
      createdAt: now,
    })
    .run();

  // Auto-tag CRM contact and update LTV
  if (contactId) {
    const contact = db
      .select()
      .from(contacts)
      .where(eq(contacts.id, contactId))
      .get();

    if (contact) {
      const tags = JSON.parse(contact.tagsJson) as string[];
      const customFields = JSON.parse(contact.customFieldsJson) as Record<
        string,
        string
      >;
      const autoTag = EVENT_TAG_MAP[normalized.eventType];
      if (autoTag && !tags.includes(autoTag)) {
        tags.push(autoTag);
      }
      customFields.platform = normalized.platform;
      if (normalized.revenueCents > 0) {
        const prevLtv = Number(customFields.ltv_usd || "0");
        customFields.ltv_usd = (
          prevLtv +
          normalized.revenueCents / 100
        ).toFixed(2);
      }

      db.update(contacts)
        .set({
          tagsJson: JSON.stringify(tags),
          customFieldsJson: JSON.stringify(customFields),
          lastActiveAt: now,
        })
        .where(eq(contacts.id, contactId))
        .run();
    }
  }

  return NextResponse.json(
    {
      ok: true,
      id,
      provider: normalized.provider,
      eventType: normalized.eventType,
      platform: normalized.platform,
      revenueCents: normalized.revenueCents,
      flowId,
      contactId,
    },
    { status: 201 }
  );
}
