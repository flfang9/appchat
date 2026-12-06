import { NextResponse } from "next/server";
import { getSafetyStatus, setSafetyPolicy } from "@/lib/safety";

export async function GET() {
  return NextResponse.json(getSafetyStatus());
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const policy = setSafetyPolicy({
      ...(typeof body.maxDmsPerHour === "number"
        ? { maxDmsPerHour: body.maxDmsPerHour }
        : {}),
      ...(typeof body.maxDmsPerDay === "number"
        ? { maxDmsPerDay: body.maxDmsPerDay }
        : {}),
      ...(typeof body.jitterMinSec === "number"
        ? { jitterMinSec: body.jitterMinSec }
        : {}),
      ...(typeof body.jitterMaxSec === "number"
        ? { jitterMaxSec: body.jitterMaxSec }
        : {}),
      ...(typeof body.autoPauseOnHumanReplyHours === "number"
        ? { autoPauseOnHumanReplyHours: body.autoPauseOnHumanReplyHours }
        : {}),
      ...(typeof body.requireWarmOpener === "boolean"
        ? { requireWarmOpener: body.requireWarmOpener }
        : {}),
    });
    return NextResponse.json({ ok: true, policy, status: getSafetyStatus() });
  } catch {
    return NextResponse.json({ error: "Invalid safety policy payload" }, { status: 400 });
  }
}
