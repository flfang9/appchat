import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { contacts, messages } from "@/db/schema";
import { serializeMessage } from "@/lib/serializers";
import { getInstagramConfig, sendInstagramDM } from "@/lib/instagram";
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

  const contact = db
    .select()
    .from(contacts)
    .where(eq(contacts.id, contactId))
    .get();

  if (!contact) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }

  let igDelivery: { delivered: boolean; error?: string } | undefined;
  const cfg = getInstagramConfig();
  if (contact.externalId && cfg.accessToken) {
    const sent = await sendInstagramDM({
      recipientId: contact.externalId,
      text: content.trim(),
    });
    igDelivery = { delivered: sent.ok, error: sent.error };
  }

  const now = new Date().toISOString();
  const row = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    contactId,
    flowId: null,
    sender: "agent",
    channel: "instagram",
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
