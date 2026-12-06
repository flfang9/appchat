import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts, settings } from "@/db/schema";
import { serializeContact } from "./serializers";
import { verifyTikTokHmac } from "./rules";
import type { ContactRecord, MessageButton } from "./types";

const TIKTOK_API_BASE = "https://business-api.tiktok.com/open_api/v1.3";

export interface TikTokConfig {
  accessToken: string;
  businessId: string;
  clientSecret: string;
  username: string;
}

export function getTikTokConfig(): TikTokConfig {
  const rows = db.select().from(settings).all();
  const map = new Map(rows.map((r) => [r.key, r.value]));

  return {
    accessToken:
      map.get("tt_access_token") || process.env.TIKTOK_ACCESS_TOKEN || "",
    businessId:
      map.get("tt_business_id") || process.env.TIKTOK_BUSINESS_ID || "",
    clientSecret:
      map.get("tt_client_secret") || process.env.TIKTOK_CLIENT_SECRET || "",
    username: map.get("tt_username") || "",
  };
}

export function saveTikTokConfig(patch: Partial<TikTokConfig>) {
  const now = new Date().toISOString();
  const entries: [string, string | undefined][] = [
    ["tt_access_token", patch.accessToken],
    ["tt_business_id", patch.businessId],
    ["tt_client_secret", patch.clientSecret],
    ["tt_username", patch.username],
  ];

  for (const [key, value] of entries) {
    if (value === undefined) continue;
    const existing = db
      .select()
      .from(settings)
      .where(eq(settings.key, key))
      .get();
    if (existing) {
      db.update(settings)
        .set({ value: value.trim(), updatedAt: now })
        .where(eq(settings.key, key))
        .run();
    } else {
      db.insert(settings)
        .values({ key, value: value.trim(), updatedAt: now })
        .run();
    }
  }
}

export const verifyTikTokSignature = verifyTikTokHmac;

export function upsertTikTokContact(
  openId: string,
  fallbackUsername?: string
): ContactRecord {
  const existing = db
    .select()
    .from(contacts)
    .where(eq(contacts.externalId, openId))
    .get();

  if (existing) {
    return serializeContact(existing);
  }

  const now = new Date().toISOString();
  const handle = fallbackUsername
    ? `@${fallbackUsername.replace(/^@/, "")}`
    : `@tt_${openId.slice(-6)}`;

  const row = {
    id: `contact-${crypto.randomUUID().slice(0, 8)}`,
    externalId: openId,
    firstName: fallbackUsername?.replace(/^@/, "") || "TikTok User",
    lastName: "",
    username: handle,
    avatarColor: "from-slate-800 to-cyan-600",
    channel: "tiktok",
    tagsJson: JSON.stringify(["tiktok"]),
    customFieldsJson: JSON.stringify({ tiktok_open_id: openId }),
    subscribed: 1,
    lastActiveAt: now,
    createdAt: now,
  };

  db.insert(contacts).values(row).run();
  return serializeContact(row);
}

export async function sendTikTokDM(params: {
  conversationId?: string;
  recipientOpenId?: string;
  text: string;
  buttons?: MessageButton[];
}): Promise<{ ok: boolean; error?: string }> {
  const cfg = getTikTokConfig();
  if (!cfg.accessToken || !cfg.businessId) {
    return {
      ok: false,
      error: "TikTok Business Access Token or Business ID not configured",
    };
  }

  const urlButtons = (params.buttons || []).filter(
    (b) => b.type === "url" && b.url
  );
  const fullText =
    urlButtons.length > 0
      ? `${params.text}\n${urlButtons
          .map((b) => `${b.label}: ${b.url}`)
          .join("\n")}`
      : params.text;

  try {
    const res = await fetch(`${TIKTOK_API_BASE}/business/message/send/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Access-Token": cfg.accessToken,
      },
      body: JSON.stringify({
        business_id: cfg.businessId,
        recipient_type: params.conversationId ? "CONVERSATION" : "USER",
        recipient: params.conversationId || params.recipientOpenId,
        message_type: "TEXT",
        text: { body: fullText },
      }),
    });
    const data = await res.json();
    if (!res.ok || data.code !== 0) {
      return {
        ok: false,
        error: data.message || `TikTok API returned ${res.status}`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to send TikTok DM",
    };
  }
}

export async function replyToTikTokComment(params: {
  videoId: string;
  commentId: string;
  text: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cfg = getTikTokConfig();
  if (!cfg.accessToken || !cfg.businessId) {
    return { ok: false, error: "TikTok credentials not configured" };
  }

  try {
    const res = await fetch(`${TIKTOK_API_BASE}/business/comment/reply/create/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Access-Token": cfg.accessToken,
      },
      body: JSON.stringify({
        business_id: cfg.businessId,
        video_id: params.videoId,
        comment_id: params.commentId,
        text: params.text,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.code !== 0) {
      return {
        ok: false,
        error: data.message || `TikTok Comment API error ${res.status}`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : "Failed to reply to TikTok comment",
    };
  }
}
