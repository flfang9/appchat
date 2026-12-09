import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts, igAccounts, settings } from "@/db/schema";
import { serializeContact } from "./serializers";
import { verifyMetaHmac } from "./rules";
import type { ContactRecord, MessageButton } from "./types";

function getGraphBase(token: string): string {
  return token.startsWith("IG")
    ? "https://graph.instagram.com/v21.0"
    : "https://graph.facebook.com/v21.0";
}

export interface InstagramConfig {
  accessToken: string;
  accountId: string;
  appSecret: string;
  verifyToken: string;
  username: string;
}

export function getInstagramConfig(): InstagramConfig {
  const rows = db.select().from(settings).all();
  const map = new Map(rows.map((r) => [r.key, r.value]));

  return {
    accessToken:
      map.get("ig_access_token") || process.env.INSTAGRAM_ACCESS_TOKEN || "",
    accountId:
      map.get("ig_account_id") || process.env.INSTAGRAM_ACCOUNT_ID || "me",
    appSecret:
      map.get("ig_app_secret") ||
      process.env.INSTAGRAM_APP_SECRET ||
      process.env.META_APP_SECRET ||
      "",
    verifyToken:
      map.get("ig_verify_token") ||
      process.env.INSTAGRAM_VERIFY_TOKEN ||
      "appchat-verify-token",
    username: map.get("ig_username") || "",
  };
}

export function saveInstagramConfig(patch: Partial<InstagramConfig>) {
  const now = new Date().toISOString();
  const entries: [string, string | undefined][] = [
    ["ig_access_token", patch.accessToken],
    ["ig_account_id", patch.accountId],
    ["ig_app_secret", patch.appSecret],
    ["ig_verify_token", patch.verifyToken],
    ["ig_username", patch.username],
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

export const verifyMetaSignature = verifyMetaHmac;

export async function testInstagramConnection(
  overrideToken?: string
): Promise<{
  ok: boolean;
  id?: string;
  username?: string;
  name?: string;
  accountType?: string;
  error?: string;
}> {
  const cfg = getInstagramConfig();
  const token = overrideToken?.trim() || cfg.accessToken;
  if (!token) {
    return { ok: false, error: "No Instagram Access Token configured." };
  }

  try {
    const graphBase = getGraphBase(token);
    const targetNode =
      token.startsWith("IG") || !cfg.accountId || cfg.accountId === "me"
        ? "me"
        : cfg.accountId;
    const fields = token.startsWith("IG")
      ? "id,username,name,account_type"
      : "id,username,name";
    const url = `${graphBase}/${encodeURIComponent(
      targetNode
    )}?fields=${fields}&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message || `Meta API returned ${res.status}`,
      };
    }

    if (data.id || data.username) {
      saveInstagramConfig({
        accountId: data.id || cfg.accountId,
        username: data.username ? `@${data.username.replace(/^@/, "")}` : cfg.username,
      });
    }

    return {
      ok: true,
      id: data.id,
      username: data.username,
      name: data.name,
      accountType: data.account_type,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error contacting Meta",
    };
  }
}

export async function fetchInstagramProfile(igUserId: string): Promise<{
  firstName: string;
  lastName: string;
  username: string;
} | null> {
  const cfg = getInstagramConfig();
  if (!cfg.accessToken) return null;

  try {
    const graphBase = getGraphBase(cfg.accessToken);
    const url = `${graphBase}/${encodeURIComponent(
      igUserId
    )}?fields=name,username&access_token=${encodeURIComponent(cfg.accessToken)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const fullName = (data.name || data.username || "Instagram User").trim();
    const parts = fullName.split(/\s+/);
    return {
      firstName: parts[0] || "Instagram",
      lastName: parts.slice(1).join(" "),
      username: data.username
        ? `@${data.username.replace(/^@/, "")}`
        : `@ig_${igUserId.slice(-6)}`,
    };
  } catch {
    return null;
  }
}

export async function upsertInstagramContact(
  igUserId: string,
  fallbackUsername?: string,
  accountId?: string
): Promise<ContactRecord> {
  const existing = db
    .select()
    .from(contacts)
    .where(eq(contacts.externalId, igUserId))
    .get();

  if (existing) {
    const serialized = serializeContact(existing);
    if (accountId && serialized.customFields.ig_account_id !== accountId) {
      const nextFields = { ...serialized.customFields, ig_account_id: accountId };
      db.update(contacts)
        .set({ customFieldsJson: JSON.stringify(nextFields) })
        .where(eq(contacts.id, existing.id))
        .run();
      serialized.customFields = nextFields;
    }
    return serialized;
  }

  const profile = await fetchInstagramProfile(igUserId);
  const now = new Date().toISOString();
  const colors = [
    "from-pink-500 to-rose-500",
    "from-blue-500 to-indigo-600",
    "from-violet-500 to-purple-600",
    "from-emerald-500 to-teal-600",
    "from-amber-500 to-orange-500",
  ];

  const firstName =
    profile?.firstName ||
    (fallbackUsername ? fallbackUsername.replace(/^@/, "") : "IG User");
  const lastName = profile?.lastName || "";
  const username =
    profile?.username ||
    (fallbackUsername
      ? `@${fallbackUsername.replace(/^@/, "")}`
      : `@ig_${igUserId.slice(-6)}`);

  const row = {
    id: `contact-${crypto.randomUUID().slice(0, 8)}`,
    externalId: igUserId,
    firstName,
    lastName,
    username,
    avatarColor: colors[Math.floor(Math.random() * colors.length)],
    channel: "instagram",
    tagsJson: JSON.stringify(["instagram"]),
    customFieldsJson: JSON.stringify({
      ig_user_id: igUserId,
      ...(accountId ? { ig_account_id: accountId } : {}),
    }),
    subscribed: 1,
    lastActiveAt: now,
    createdAt: now,
  };

  db.insert(contacts).values(row).run();
  return serializeContact(row);
}

export interface ConnectedIgAccount {
  id: string;
  username: string;
  name: string;
  accessToken: string;
  tokenExpiresAt?: string | null;
  projectId?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function listInstagramAccounts(): ConnectedIgAccount[] {
  return db.select().from(igAccounts).all();
}

export function upsertInstagramAccount(acc: {
  id: string;
  username: string;
  name?: string;
  accessToken: string;
  projectId?: string | null;
  status?: string;
}) {
  const now = new Date().toISOString();
  const cleanHandle = acc.username.startsWith("@")
    ? acc.username
    : `@${acc.username}`;
  const existing = db
    .select()
    .from(igAccounts)
    .where(eq(igAccounts.id, acc.id))
    .get();
  if (existing) {
    db.update(igAccounts)
      .set({
        username: cleanHandle,
        name: acc.name ?? existing.name,
        accessToken: acc.accessToken || existing.accessToken,
        projectId:
          acc.projectId !== undefined ? acc.projectId : existing.projectId,
        status: acc.status ?? "connected",
        updatedAt: now,
      })
      .where(eq(igAccounts.id, acc.id))
      .run();
  } else {
    db.insert(igAccounts)
      .values({
        id: acc.id,
        username: cleanHandle,
        name: acc.name ?? cleanHandle,
        accessToken: acc.accessToken,
        projectId: acc.projectId ?? null,
        status: acc.status ?? "connected",
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
}

export function deleteInstagramAccount(id: string) {
  db.delete(igAccounts).where(eq(igAccounts.id, id)).run();
}

export async function refreshInstagramAccountToken(id: string): Promise<{
  ok: boolean;
  tokenExpiresAt?: string | null;
  error?: string;
}> {
  const row = db
    .select()
    .from(igAccounts)
    .where(eq(igAccounts.id, id))
    .get();
  if (!row || !row.accessToken) {
    return { ok: false, error: "Account or access token not found" };
  }
  if (!row.accessToken.startsWith("IG")) {
    return {
      ok: false,
      error: "Only Instagram Login (IGAA...) long-lived tokens support ig_refresh_token",
    };
  }
  try {
    const res = await fetch(
      `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(
        row.accessToken
      )}`
    );
    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!res.ok || !json.access_token) {
      return {
        ok: false,
        error: json.error?.message || `Meta returned ${res.status}`,
      };
    }
    const now = new Date().toISOString();
    const tokenExpiresAt =
      typeof json.expires_in === "number" && json.expires_in > 0
        ? new Date(Date.now() + json.expires_in * 1000).toISOString()
        : null;
    db.update(igAccounts)
      .set({
        accessToken: json.access_token,
        tokenExpiresAt,
        status: "connected",
        updatedAt: now,
      })
      .where(eq(igAccounts.id, id))
      .run();
    return { ok: true, tokenExpiresAt };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to refresh token",
    };
  }
}

export function resolveInstagramCredentials(accountId?: string): {
  accessToken: string;
  accountId: string;
} {
  if (accountId) {
    const matched = db
      .select()
      .from(igAccounts)
      .where(eq(igAccounts.id, accountId))
      .get();
    if (matched?.accessToken) {
      return { accessToken: matched.accessToken, accountId: matched.id };
    }
  }
  const cfg = getInstagramConfig();
  return { accessToken: cfg.accessToken, accountId: cfg.accountId };
}

export async function sendInstagramDM(params: {
  recipientId?: string;
  commentId?: string;
  text: string;
  buttons?: MessageButton[];
  accountId?: string;
  accessToken?: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const resolved = params.accessToken
    ? { accessToken: params.accessToken, accountId: params.accountId || "me" }
    : resolveInstagramCredentials(params.accountId);
  if (!resolved.accessToken) {
    return { ok: false, error: "Instagram access token not configured" };
  }

  const recipient = params.commentId
    ? { comment_id: params.commentId }
    : params.recipientId
    ? { id: params.recipientId }
    : null;

  if (!recipient) {
    return { ok: false, error: "Missing recipientId or commentId" };
  }

  const buttons = params.buttons || [];
  const quickReplies = buttons.filter((b) => b.type === "quick_reply");
  const urlButtons = buttons.filter((b) => b.type === "url" && b.url);

  let messagePayload: Record<string, unknown>;

  if (urlButtons.length > 0 && quickReplies.length === 0) {
    // Button Template for clickable URL CTAs
    messagePayload = {
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text: params.text,
          buttons: urlButtons.slice(0, 3).map((b) => ({
            type: "web_url",
            url: b.url,
            title: b.label.slice(0, 20),
          })),
        },
      },
    };
  } else {
    // Standard text message (with optional quick replies)
    const linkSuffix =
      urlButtons.length > 0
        ? "\n" + urlButtons.map((b) => `${b.label}: ${b.url}`).join("\n")
        : "";
    messagePayload = {
      text: `${params.text}${linkSuffix}`,
    };
    if (quickReplies.length > 0) {
      messagePayload.quick_replies = quickReplies.slice(0, 13).map((b) => ({
        content_type: "text",
        title: b.label.slice(0, 20),
        payload: b.id,
      }));
    }
  }

  try {
    const graphBase = getGraphBase(resolved.accessToken);
    const endpoint = `${graphBase}/${encodeURIComponent(
      resolved.accountId || "me"
    )}/messages`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resolved.accessToken}`,
      },
      body: JSON.stringify({
        recipient,
        message: messagePayload,
      }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message || `Meta API error ${res.status}`,
      };
    }
    return { ok: true, messageId: data.message_id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to send Instagram DM",
    };
  }
}

export async function replyToInstagramComment(params: {
  commentId: string;
  message: string;
  accountId?: string;
  accessToken?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const resolved = params.accessToken
    ? { accessToken: params.accessToken, accountId: params.accountId || "me" }
    : resolveInstagramCredentials(params.accountId);
  if (!resolved.accessToken) {
    return { ok: false, error: "Instagram access token not configured" };
  }

  try {
    const graphBase = getGraphBase(resolved.accessToken);
    const endpoint = `${graphBase}/${encodeURIComponent(
      params.commentId
    )}/replies`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resolved.accessToken}`,
      },
      body: JSON.stringify({ message: params.message }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message || `Comment reply error ${res.status}`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to reply to comment",
    };
  }
}

export interface InstagramMediaItem {
  id: string;
  caption?: string;
  permalink?: string;
  media_type?: string;
  timestamp?: string;
}

export function extractInstagramShortcode(permalinkOrUrl: string): string | null {
  const m = permalinkOrUrl
    .trim()
    .match(/instagram\.com\/(?:p|reel|reels|tv)\/([a-zA-Z0-9_-]+)/i);
  return m?.[1] ?? null;
}

export async function listInstagramRecentMedia(params?: {
  accountId?: string;
  accessToken?: string;
  limit?: number;
}): Promise<{ ok: boolean; media: InstagramMediaItem[]; error?: string }> {
  const resolved = params?.accessToken
    ? { accessToken: params.accessToken, accountId: params.accountId || "me" }
    : resolveInstagramCredentials(params?.accountId);
  if (!resolved.accessToken) {
    return {
      ok: false,
      media: [],
      error: "Instagram access token not configured",
    };
  }

  const limit = Math.min(50, Math.max(1, params?.limit ?? 25));
  const graphBase = getGraphBase(resolved.accessToken);
  const targetNode =
    resolved.accessToken.startsWith("IG") ||
    !resolved.accountId ||
    resolved.accountId === "me"
      ? "me"
      : resolved.accountId;

  try {
    const url = `${graphBase}/${encodeURIComponent(
      targetNode
    )}/media?fields=id,caption,permalink,media_type,timestamp&limit=${limit}&access_token=${encodeURIComponent(
      resolved.accessToken
    )}`;
    const res = await fetch(url);
    const json = (await res.json()) as {
      data?: InstagramMediaItem[];
      error?: { message?: string };
    };
    if (!res.ok || json.error) {
      return {
        ok: false,
        media: [],
        error: json.error?.message || `Meta API returned ${res.status}`,
      };
    }
    return { ok: true, media: Array.isArray(json.data) ? json.data : [] };
  } catch (err) {
    return {
      ok: false,
      media: [],
      error: err instanceof Error ? err.message : "Failed to fetch IG media",
    };
  }
}

export async function resolveInstagramMediaIdFromUrl(
  postUrl: string,
  accountId?: string
): Promise<{
  ok: boolean;
  mediaId?: string;
  permalink?: string;
  caption?: string;
  error?: string;
}> {
  const shortcode = extractInstagramShortcode(postUrl);
  if (!shortcode) {
    return {
      ok: false,
      error: `Could not extract Instagram shortcode from URL: ${postUrl}`,
    };
  }
  const listed = await listInstagramRecentMedia({ accountId, limit: 50 });
  if (!listed.ok) {
    return { ok: false, error: listed.error };
  }
  const match = listed.media.find(
    (m) => m.permalink && extractInstagramShortcode(m.permalink) === shortcode
  );
  if (!match) {
    return {
      ok: false,
      error: `No recent IG post found matching shortcode "${shortcode}" (checked ${listed.media.length} recent posts).`,
    };
  }
  return {
    ok: true,
    mediaId: match.id,
    permalink: match.permalink,
    caption: match.caption,
  };
}
