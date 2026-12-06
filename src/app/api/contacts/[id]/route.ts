import { asc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { contacts, messages } from "@/db/schema";
import { serializeContact, serializeMessage } from "@/lib/serializers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const row = db.select().from(contacts).where(eq(contacts.id, id)).get();
  if (!row) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }

  const msgRows = db
    .select()
    .from(messages)
    .where(eq(messages.contactId, id))
    .orderBy(asc(messages.createdAt))
    .all();

  return NextResponse.json({
    contact: serializeContact(row),
    messages: msgRows.map(serializeMessage),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const existing = db.select().from(contacts).where(eq(contacts.id, id)).get();
  if (!existing) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }

  const body = await request.json();
  db.update(contacts)
    .set({
      firstName: body.firstName ?? existing.firstName,
      lastName: body.lastName ?? existing.lastName,
      username: body.username ?? existing.username,
      tagsJson: body.tags ? JSON.stringify(body.tags) : existing.tagsJson,
      customFieldsJson: body.customFields
        ? JSON.stringify(body.customFields)
        : existing.customFieldsJson,
      subscribed:
        typeof body.subscribed === "boolean"
          ? body.subscribed
            ? 1
            : 0
          : existing.subscribed,
    })
    .where(eq(contacts.id, id))
    .run();

  const updated = db.select().from(contacts).where(eq(contacts.id, id)).get()!;
  return NextResponse.json(serializeContact(updated));
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const existing = db.select().from(contacts).where(eq(contacts.id, id)).get();
  if (!existing) {
    return NextResponse.json({ error: "Contact not found" }, { status: 404 });
  }
  db.delete(messages).where(eq(messages.contactId, id)).run();
  db.delete(contacts).where(eq(contacts.id, id)).run();
  return NextResponse.json({ ok: true, id });
}
