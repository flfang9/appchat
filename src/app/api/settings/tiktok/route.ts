import { NextResponse } from "next/server";
import { getTikTokConfig, saveTikTokConfig } from "@/lib/tiktok";

function maskSecret(val: string): string {
  if (!val) return "";
  if (val.length <= 10) return "••••••••";
  return `${val.slice(0, 6)}••••••${val.slice(-4)}`;
}

export async function GET() {
  const cfg = getTikTokConfig();
  return NextResponse.json({
    connected: Boolean(cfg.accessToken && cfg.businessId),
    businessId: cfg.businessId,
    username: cfg.username,
    hasAccessToken: Boolean(cfg.accessToken),
    maskedAccessToken: maskSecret(cfg.accessToken),
    hasClientSecret: Boolean(cfg.clientSecret),
    maskedClientSecret: maskSecret(cfg.clientSecret),
  });
}

export async function POST(request: Request) {
  const body = await request.json();
  const patch: Record<string, string | undefined> = {};

  if (typeof body.accessToken === "string" && body.accessToken.trim() !== "") {
    patch.accessToken = body.accessToken;
  }
  if (typeof body.businessId === "string") {
    patch.businessId = body.businessId;
  }
  if (typeof body.clientSecret === "string" && body.clientSecret.trim() !== "") {
    patch.clientSecret = body.clientSecret;
  }
  if (typeof body.username === "string") {
    patch.username = body.username;
  }

  saveTikTokConfig(patch);
  return NextResponse.json({ ok: true });
}
