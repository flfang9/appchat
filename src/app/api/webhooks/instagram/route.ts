import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import { runFlowExecution } from "@/lib/engine";
import {
  getInstagramConfig,
  replyToInstagramComment,
  resolveInstagramCredentials,
  sendInstagramDM,
  upsertInstagramContact,
  verifyMetaSignature,
} from "@/lib/instagram";
import { resolvePublicBaseUrl } from "@/lib/attribution";
import { isWorkspaceAuthEnabled } from "@/lib/auth";
import { computeHumanJitterMs } from "@/lib/safety";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Meta Webhook Verification (GET)
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const cfg = getInstagramConfig();

  if (mode === "subscribe" && token === cfg.verifyToken && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return NextResponse.json(
    { error: "Webhook verification failed" },
    { status: 403 }
  );
}

// Meta Webhook Event Receiver (POST)
export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  const cfg = getInstagramConfig();
  if (!cfg.appSecret && isWorkspaceAuthEnabled()) {
    return NextResponse.json(
      { error: "INSTAGRAM_APP_SECRET is not configured" },
      { status: 503 }
    );
  }

  if (!verifyMetaSignature(rawBody, signature, cfg.appSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let body: {
    object?: string;
    entry?: Array<{
      id?: string;
      messaging?: Array<{
        sender?: { id?: string };
        recipient?: { id?: string };
        message?: {
          is_echo?: boolean;
          text?: string;
          quick_reply?: { payload?: string };
          reply_to?: { story?: { id?: string; url?: string } };
        };
        postback?: {
          title?: string;
          payload?: string;
        };
      }>;
      changes?: Array<{
        field?: string;
        value?: {
          id?: string;
          text?: string;
          from?: { id?: string; username?: string };
          media?: { id?: string; media_product_type?: string };
        };
      }>;
    }>;
  };

  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const now = new Date().toISOString();
  const publicBaseUrl = resolvePublicBaseUrl(
    request,
    process.env.APP_PUBLIC_URL
  );
  const results: Array<{ type: string; status: string; detail?: string }> = [];

  for (const entry of body.entry || []) {
    const entryCreds = resolveInstagramCredentials(entry.id);
    // 1. Direct Messages, Story Replies, Quick Replies & Postbacks
    for (const msgEvent of entry.messaging || []) {
      const senderId = msgEvent.sender?.id;
      if (!senderId || senderId === entryCreds.accountId) continue;
      if (msgEvent.message?.is_echo) continue;

      let eventType: "dm" | "story_reply" | "button_click" = "dm";
      let text = msgEvent.message?.text || "";
      let buttonId: string | undefined;

      if (msgEvent.message?.quick_reply?.payload) {
        eventType = "button_click";
        buttonId = msgEvent.message.quick_reply.payload;
        text = text || buttonId;
      } else if (msgEvent.postback?.payload) {
        eventType = "button_click";
        buttonId = msgEvent.postback.payload;
        text = msgEvent.postback.title || buttonId;
      } else if (msgEvent.message?.reply_to?.story) {
        eventType = "story_reply";
      }

      if (!text) continue;

      try {
        const contact = await upsertInstagramContact(
          senderId,
          undefined,
          entryCreds.accountId
        );
        const sim = await runFlowExecution({
          contactId: contact.id,
          eventType,
          text,
          buttonId,
          publicBaseUrl,
          accountId: entryCreds.accountId,
          scheduleDelays: true,
        });

        const botMessages = sim.messages.filter((m) => m.sender === "bot");
        const sendErrors: string[] = [];

        if (entryCreds.accessToken) {
          for (const bm of botMessages) {
            const sent = await sendInstagramDM({
              recipientId: senderId,
              text: bm.content,
              buttons: bm.buttons,
              accountId: entryCreds.accountId,
              accessToken: entryCreds.accessToken,
            });
            if (!sent.ok && sent.error) sendErrors.push(sent.error);
          }
        }

        const status =
          sendErrors.length > 0
            ? "partial_error"
            : sim.matchedFlowId
            ? "processed"
            : "unmatched";

        db.insert(webhookEvents)
          .values({
            id: `wh-${crypto.randomUUID().slice(0, 8)}`,
            eventType,
            senderId,
            payloadJson: JSON.stringify(msgEvent),
            status,
            error: sendErrors.length > 0 ? sendErrors.join("; ") : null,
            createdAt: now,
          })
          .run();

        results.push({ type: eventType, status });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Processing error";
        db.insert(webhookEvents)
          .values({
            id: `wh-${crypto.randomUUID().slice(0, 8)}`,
            eventType,
            senderId,
            payloadJson: JSON.stringify(msgEvent),
            status: "error",
            error: message,
            createdAt: now,
          })
          .run();
        results.push({ type: eventType, status: "error", detail: message });
      }
    }

    // 2. Post / Reel Comments (Comment-to-DM)
    for (const change of entry.changes || []) {
      if (change.field !== "comments") continue;
      const val = change.value;
      const commentId = val?.id;
      const senderId = val?.from?.id;
      const text = val?.text || "";

      if (!commentId || !senderId || !text) continue;
      if (senderId === entryCreds.accountId) continue;

      try {
        const contact = await upsertInstagramContact(
          senderId,
          val?.from?.username,
          entryCreds.accountId
        );
        const sim = await runFlowExecution({
          contactId: contact.id,
          eventType: "comment",
          text,
          postId: val?.media?.id,
          publicBaseUrl,
          accountId: entryCreds.accountId,
          scheduleDelays: true,
        });

        const botMessages = sim.messages.filter((m) => m.sender === "bot");
        const sendErrors: string[] = [];

        if (entryCreds.accessToken && (sim.publicReply || botMessages.length > 0)) {
          // Humanized pacing delay (capped at 4s inside webhook HTTP lifecycle so Meta never times out)
          const jitterMs = Math.min(4000, computeHumanJitterMs());
          if (jitterMs > 0) await sleep(jitterMs);

          if (sim.publicReply) {
            const pub = await replyToInstagramComment({
              commentId,
              message: sim.publicReply,
              accountId: entryCreds.accountId,
              accessToken: entryCreds.accessToken,
            });
            if (!pub.ok && pub.error) sendErrors.push(pub.error);
          }

          for (let i = 0; i < botMessages.length; i++) {
            const bm = botMessages[i];
            // First DM uses Instagram's official Private Reply to Comment API
            const sent = await sendInstagramDM({
              ...(i === 0 ? { commentId } : { recipientId: senderId }),
              text: bm.content,
              buttons: bm.buttons,
              accountId: entryCreds.accountId,
              accessToken: entryCreds.accessToken,
            });
            if (!sent.ok && sent.error) sendErrors.push(sent.error);
          }
        }

        const status =
          sendErrors.length > 0
            ? "partial_error"
            : sim.matchedFlowId
            ? "processed"
            : "unmatched";

        db.insert(webhookEvents)
          .values({
            id: `wh-${crypto.randomUUID().slice(0, 8)}`,
            eventType: "ig_comment",
            senderId,
            payloadJson: JSON.stringify(change),
            status,
            error: sendErrors.length > 0 ? sendErrors.join("; ") : null,
            createdAt: now,
          })
          .run();

        results.push({ type: "ig_comment", status });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Processing error";
        db.insert(webhookEvents)
          .values({
            id: `wh-${crypto.randomUUID().slice(0, 8)}`,
            eventType: "ig_comment",
            senderId,
            payloadJson: JSON.stringify(change),
            status: "error",
            error: message,
            createdAt: now,
          })
          .run();
        results.push({ type: "ig_comment", status: "error", detail: message });
      }
    }
  }

  return NextResponse.json({ ok: true, processed: results });
}
