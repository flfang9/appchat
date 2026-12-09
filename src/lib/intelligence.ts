import { asc, desc, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { contacts, messages, settings } from "../db/schema.ts";
import { serializeContact, serializeMessage } from "./serializers.ts";
import {
  classifyMessageSignals,
  computeMetaWindow,
  summarizeInboxIntelligence,
  type ThreadSummaryInput,
} from "./intelligence-rules.ts";

export * from "./intelligence-rules.ts";

export function getAgentWebhookUrl(): string {
  const row = db
    .select()
    .from(settings)
    .where(eq(settings.key, "agent_webhook_url"))
    .get();
  return (row?.value || process.env.AGENT_WEBHOOK_URL || "").trim();
}

export function setAgentWebhookUrl(url: string): void {
  const now = new Date().toISOString();
  db.insert(settings)
    .values({ key: "agent_webhook_url", value: url.trim(), updatedAt: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: url.trim(), updatedAt: now },
    })
    .run();
}

export function dispatchAgentWebhook(payload: Record<string, unknown>): void {
  const url = getAgentWebhookUrl();
  if (!url) return;
  try {
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-AppChat-Event": String(payload.event || "inbound.message"),
      },
      body: JSON.stringify({
        source: "appchat",
        timestamp: new Date().toISOString(),
        ...payload,
      }),
    }).catch(() => {
      // Non-blocking outbound webhook
    });
  } catch {
    // Ignore invalid URL or network errors
  }
}

export function buildAllThreadSummaries(): ThreadSummaryInput[] {
  const allContacts = db
    .select()
    .from(contacts)
    .orderBy(desc(contacts.lastActiveAt))
    .all()
    .map(serializeContact);

  const allMessages = db
    .select()
    .from(messages)
    .orderBy(asc(messages.createdAt))
    .all()
    .map(serializeMessage);

  const byContact = new Map<string, ReturnType<typeof serializeMessage>[]>();
  for (const m of allMessages) {
    const arr = byContact.get(m.contactId) ?? [];
    arr.push(m);
    byContact.set(m.contactId, arr);
  }

  return allContacts.map((c) => {
    const thread = byContact.get(c.id) ?? [];
    const lastMsg = thread[thread.length - 1];
    const userMsgs = thread.filter((m) => m.sender === "user");
    const lastUserMsg = userMsgs[userMsgs.length - 1];
    const window = computeMetaWindow(lastUserMsg?.createdAt ?? null);
    const ltvUsd = Number(c.customFields.ltv_usd || 0);

    return {
      contactId: c.id,
      name: `${c.firstName} ${c.lastName}`.trim(),
      username: c.username,
      channel: c.channel,
      tags: c.tags,
      ltvUsd: Number.isFinite(ltvUsd) ? ltvUsd : 0,
      needsReply: lastMsg?.sender === "user",
      window,
      lastMessageText: lastMsg?.content ?? "",
      lastMessageAt: lastMsg?.createdAt ?? c.lastActiveAt,
      userMessages: userMsgs.map((m) => m.content),
    };
  });
}

export function getInboxIntelligenceReport() {
  const summaries = buildAllThreadSummaries();
  return summarizeInboxIntelligence(summaries);
}

export function detectSignalsForText(text: string) {
  return classifyMessageSignals(text);
}
