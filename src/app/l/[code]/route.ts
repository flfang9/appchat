import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { attributionEvents, smartLinks } from "@/db/schema";
import {
  buildDeferredRedirectUrl,
  detectMobilePlatform,
  extractClientIp,
  extractOsMajorVersion,
} from "@/lib/attribution";
import { recordClickFingerprint } from "@/lib/attribution-server";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const link = db
    .select()
    .from(smartLinks)
    .where(eq(smartLinks.code, code))
    .get();

  if (!link) {
    return NextResponse.json({ error: "Smart link not found" }, { status: 404 });
  }

  const ua = request.headers.get("user-agent") || "";
  const platform = detectMobilePlatform(ua);
  const osMajor = extractOsMajorVersion(ua);
  const ip = extractClientIp(request.headers);
  const now = new Date().toISOString();

  db.update(smartLinks)
    .set({ clicks: sql`${smartLinks.clicks} + 1` })
    .where(eq(smartLinks.code, code))
    .run();

  db.insert(attributionEvents)
    .values({
      id: `attr-${crypto.randomUUID().slice(0, 8)}`,
      externalEventId: null,
      clickCode: link.code,
      flowId: link.flowId,
      postId: link.postId,
      contactId: link.contactId,
      provider: "appchat",
      eventType: "click",
      platform,
      revenueCents: 0,
      currency: "USD",
      productId: null,
      createdAt: now,
    })
    .run();

  if (ip) {
    recordClickFingerprint({
      clickCode: link.code,
      flowId: link.flowId,
      postId: link.postId,
      contactId: link.contactId,
      ip,
      platform,
      osMajor,
    });
  }

  const destination = buildDeferredRedirectUrl({
    platform,
    iosUrl: link.iosUrl,
    androidUrl: link.androidUrl,
    fallbackUrl: link.fallbackUrl,
    clickCode: link.code,
    flowId: link.flowId,
    postId: link.postId,
    contactId: link.contactId,
    channel: link.channel,
  });

  try {
    const parsed = new URL(destination);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return NextResponse.json(
        { error: "Invalid destination URL protocol" },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid destination URL" },
      { status: 400 }
    );
  }

  return NextResponse.redirect(destination, 302);
}
