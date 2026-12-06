import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { webhookEvents } from "@/db/schema";
import {
  getInstagramConfig,
  saveInstagramConfig,
  testInstagramConnection,
} from "@/lib/instagram";

function maskSecret(val: string): string {
  if (!val) return "";
  if (val.length <= 10) return "••••••••";
  return `${val.slice(0, 6)}••••••${val.slice(-4)}`;
}

export async function GET() {
  const cfg = getInstagramConfig();
  const recentEvents = db
    .select()
    .from(webhookEvents)
    .orderBy(desc(webhookEvents.createdAt))
    .limit(15)
    .all();

  return NextResponse.json({
    connected: Boolean(cfg.accessToken),
    accountId: cfg.accountId,
    username: cfg.username,
    verifyToken: cfg.verifyToken,
    hasAccessToken: Boolean(cfg.accessToken),
    maskedAccessToken: maskSecret(cfg.accessToken),
    hasAppSecret: Boolean(cfg.appSecret),
    maskedAppSecret: maskSecret(cfg.appSecret),
    recentEvents,
  });
}

export async function POST(request: Request) {
  const body = await request.json();
  const patch: Record<string, string | undefined> = {};

  if (typeof body.accessToken === "string" && body.accessToken.trim() !== "") {
    patch.accessToken = body.accessToken;
  }
  if (typeof body.accountId === "string") {
    patch.accountId = body.accountId;
  }
  if (typeof body.appSecret === "string" && body.appSecret.trim() !== "") {
    patch.appSecret = body.appSecret;
  }
  if (typeof body.verifyToken === "string" && body.verifyToken.trim() !== "") {
    patch.verifyToken = body.verifyToken;
  }
  if (body.clearToken === true) {
    patch.accessToken = "";
    patch.username = "";
  }

  saveInstagramConfig(patch);

  return NextResponse.json({ ok: true });
}

export async function PUT(request: Request) {
  let overrideToken: string | undefined;
  try {
    const body = await request.json();
    if (typeof body.accessToken === "string" && body.accessToken.trim()) {
      overrideToken = body.accessToken.trim();
    }
  } catch {
    // no body provided
  }

  const result = await testInstagramConnection(overrideToken);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
