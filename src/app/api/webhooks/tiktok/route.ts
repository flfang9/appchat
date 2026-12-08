import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import { resolvePublicBaseUrl } from "@/lib/attribution";
import { runSimulation } from "@/lib/engine";
import {
  getTikTokConfig,
  replyToTikTokComment,
  sendTikTokDM,
  upsertTikTokContact,
  verifyTikTokSignature,
} from "@/lib/tiktok";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const challenge = searchParams.get("challenge");
  if (challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return NextResponse.json({ ok: true, channel: "tiktok" });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("tiktok-signature");
  const cfg = getTikTokConfig();

  if (!verifyTikTokSignature(rawBody, signature, cfg.clientSecret)) {
    return NextResponse.json(
      { error: "Invalid TikTok signature" },
      { status: 401 }
    );
  }

  let body: {
    event?: string;
    user_openid?: string;
    content?: string | Record<string, unknown>;
  };

  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const content: Record<string, unknown> =
    typeof body.content === "string"
      ? JSON.parse(body.content)
      : body.content || {};

  const eventName = body.event || "";
  const now = new Date().toISOString();
  const publicBaseUrl = resolvePublicBaseUrl(
    request,
    process.env.APP_PUBLIC_URL
  );

  // 1. TikTok Video Comment Event
  if (eventName === "comment.create" || eventName === "video.comment") {
    const senderId =
      (content.user_openid as string) ||
      (content.from_user_id as string) ||
      body.user_openid ||
      "tt_unknown";
    const username = (content.username as string) || undefined;
    const text = (content.text as string) || "";
    const videoId = (content.video_id as string) || "";
    const commentId = (content.comment_id as string) || "";

    if (!text) {
      return NextResponse.json({ ok: true, skipped: "empty text" });
    }

    const contact = upsertTikTokContact(senderId, username);
    const sim = runSimulation({
      contactId: contact.id,
      eventType: "tt_comment",
      text,
      postId: videoId || undefined,
      publicBaseUrl,
    });

    const botMessages = sim.messages.filter((m) => m.sender === "bot");
    const sendErrors: string[] = [];

    if (cfg.accessToken && cfg.businessId) {
      if (sim.publicReply && videoId && commentId) {
        const pub = await replyToTikTokComment({
          videoId,
          commentId,
          text: sim.publicReply,
        });
        if (!pub.ok && pub.error) sendErrors.push(pub.error);
      }

      for (const bm of botMessages) {
        const sent = await sendTikTokDM({
          recipientOpenId: senderId,
          text: bm.content,
          buttons: bm.buttons,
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
        eventType: "tt_comment",
        senderId,
        payloadJson: rawBody,
        status,
        error: sendErrors.length > 0 ? sendErrors.join("; ") : null,
        createdAt: now,
      })
      .run();

    return NextResponse.json({
      ok: true,
      event: "tt_comment",
      status,
      matchedFlowId: sim.matchedFlowId,
    });
  }

  // 2. TikTok Direct Message Event
  if (eventName === "im.receive_message" || eventName === "im.message") {
    const senderId =
      (content.from_user_id as string) ||
      (content.sender_id as string) ||
      body.user_openid ||
      "tt_unknown";
    const username = (content.username as string) || undefined;
    const conversationId = (content.conversation_id as string) || undefined;
    const text = (content.text as string) || "";

    if (!text) {
      return NextResponse.json({ ok: true, skipped: "empty text" });
    }

    const contact = upsertTikTokContact(senderId, username);
    const sim = runSimulation({
      contactId: contact.id,
      eventType: "tt_dm",
      text,
      publicBaseUrl,
    });

    const botMessages = sim.messages.filter((m) => m.sender === "bot");
    const sendErrors: string[] = [];

    if (cfg.accessToken && cfg.businessId) {
      for (const bm of botMessages) {
        const sent = await sendTikTokDM({
          conversationId,
          recipientOpenId: senderId,
          text: bm.content,
          buttons: bm.buttons,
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
        eventType: "tt_dm",
        senderId,
        payloadJson: rawBody,
        status,
        error: sendErrors.length > 0 ? sendErrors.join("; ") : null,
        createdAt: now,
      })
      .run();

    return NextResponse.json({
      ok: true,
      event: "tt_dm",
      status,
      matchedFlowId: sim.matchedFlowId,
    });
  }

  return NextResponse.json({ ok: true, ignored: eventName });
}
