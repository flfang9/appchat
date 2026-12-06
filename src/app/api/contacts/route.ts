import crypto from "node:crypto";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { contacts, messages } from "@/db/schema";
import { serializeContact } from "@/lib/serializers";

const AVATAR_COLORS = [
  "from-pink-500 to-rose-500",
  "from-blue-500 to-indigo-600",
  "from-violet-500 to-purple-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-500",
  "from-cyan-500 to-sky-600",
];

export async function GET() {
  const contactRows = db
    .select()
    .from(contacts)
    .orderBy(desc(contacts.lastActiveAt))
    .all();

  const allMessages = db
    .select()
    .from(messages)
    .orderBy(desc(messages.createdAt))
    .all();

  const msgMap = new Map<string, { count: number; lastMessage?: string }>();
  for (const m of allMessages) {
    const entry = msgMap.get(m.contactId);
    if (!entry) {
      msgMap.set(m.contactId, { count: 1, lastMessage: m.content });
    } else {
      entry.count += 1;
    }
  }

  const enriched = contactRows.map((row) => {
    const base = serializeContact(row);
    const stats = msgMap.get(row.id);
    return {
      ...base,
      messageCount: stats?.count ?? 0,
      lastMessage: stats?.lastMessage ?? "",
    };
  });

  return NextResponse.json(enriched);
}

export async function POST(request: Request) {
  const body = await request.json();
  const id = `contact-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const firstName = (body.firstName || "Alex").trim();
  const lastName = (body.lastName || "").trim();
  const rawHandle = (body.username || firstName.toLowerCase()).trim();
  const username = rawHandle.startsWith("@") ? rawHandle : `@${rawHandle}`;
  const avatarColor =
    body.avatarColor ||
    AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

  const newRow = {
    id,
    firstName,
    lastName,
    username,
    avatarColor,
    channel: body.channel || "instagram",
    tagsJson: JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
    customFieldsJson: JSON.stringify(body.customFields || {}),
    subscribed: 1,
    lastActiveAt: now,
    createdAt: now,
  };

  db.insert(contacts).values(newRow).run();
  return NextResponse.json(
    { ...serializeContact(newRow), messageCount: 0, lastMessage: "" },
    { status: 201 }
  );
}
