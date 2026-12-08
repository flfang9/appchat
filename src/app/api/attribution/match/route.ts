import { NextResponse } from "next/server";
import {
  detectMobilePlatform,
  extractClientIp,
  extractOsMajorVersion,
  type MobilePlatform,
} from "@/lib/attribution";
import { claimClickAttribution } from "@/lib/attribution-server";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const ua = request.headers.get("user-agent") || "";
  const rawPlatform = String(body.platform || "").toLowerCase();
  const platform: MobilePlatform =
    rawPlatform === "ios" || rawPlatform === "android" || rawPlatform === "web"
      ? rawPlatform
      : detectMobilePlatform(ua);

  const osMajor =
    extractOsMajorVersion(String(body.osVersion || body.os_version || "")) ??
    extractOsMajorVersion(ua);

  const ip = extractClientIp(request.headers);
  const profileId =
    typeof body.profileId === "string"
      ? body.profileId.trim()
      : typeof body.profile_id === "string"
        ? body.profile_id.trim()
        : null;
  const clickCode =
    typeof body.clickCode === "string"
      ? body.clickCode.trim()
      : typeof body.click_code === "string"
        ? body.click_code.trim()
        : null;

  const result = claimClickAttribution({
    ip,
    platform,
    osMajor,
    profileId: profileId || null,
    clickCode: clickCode || null,
  });

  return NextResponse.json(result, { status: 200, headers: CORS_HEADERS });
}
