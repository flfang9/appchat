import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { contacts, messages } from "@/db/schema";
import { serializeContact, serializeMessage } from "@/lib/serializers";
import { resolveInstagramCredentials, sendInstagramDM } from "@/lib/instagram";
import { getTikTokConfig, sendTikTokDM } from "@/lib/tiktok";
import { pauseContactAutomation } from "@/lib/safety";

export async function POST(request: Request) {
  const body = await request.json();
  const { contactId, content } = body;

  if (!contactId || !content?.trim()) {
    return NextResponse.json(
      { error: "contactId and content are required" },
      { status: 400 }
    );
  }

  const contactRow = db
    .select()
    .from(contacts)
    .where(eq(contacts.id, contactId))
    .get();

  if (!contactRow) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }

  const contact = serializeContact(contactRow);
  let igDelivery: { delivered: boolean; error?: string } | undefined;

  if (contact.externalId) {
    if (contact.channel === "tiktok") {
      const ttCfg = getTikTokConfig();
      if (ttCfg.accessToken && ttCfg.businessId) {
        const sent = await sendTikTokDM({
          recipientOpenId: contact.externalId,
          text: content.trim(),
        });
        igDelivery = { delivered: sent.ok, error: sent.error };
      }
    } else {
      const creds = resolveInstagramCredentials(contact.customFields.ig_account_id);
      if (creds.accessToken) {
        const sent = await sendInstagramDM({
          recipientId: contact.externalId,
          text: content.trim(),
          accountId: creds.accountId,
          accessToken: creds.accessToken,
        });
        igDelivery = { delivered: sent.ok, error: sent.error };
      }
    }
  }

  const now = new Date().toISOString();
  const row = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    contactId,
    flowId: null,
    sender: "agent",
    channel: contact.channel || "instagram",
    eventType: "dm",
    content: content.trim(),
    buttonsJson: "[]",
    createdAt: now,
  };

  db.insert(messages).values(row).run();
  db.update(contacts)
    .set({ lastActiveAt: now })
    .where(eq(contacts.id, contactId))
    .run();

  // Auto-pause static bots for this contact so human 1:1 replies are never interrupted
  pauseContactAutomation(contactId, { reason: "Human replied in Live Chat" });

  return NextResponse.json(
    { ...serializeMessage(row), igDelivery },
    { status: 201 }
  );
}
