import { NextResponse } from "next/server";
import { db } from "@/db";
import { settings } from "@/db/schema";
import {
  getConfiguredMobileWebhookSecret,
  verifyMobileWebhookAuth,
} from "@/lib/attribution-server";
import { getApiKey, isWorkspaceAuthEnabled } from "@/lib/auth";
import { runAutonomousLearningCycle } from "@/lib/learning-server";

export async function POST(request: Request) {
  const secret =
    (process.env.CRON_SECRET || "").trim() ||
    getConfiguredMobileWebhookSecret() ||
    getApiKey();
  if (!secret && isWorkspaceAuthEnabled()) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 }
    );
  }
  if (!verifyMobileWebhookAuth(request, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let mode: "suggest" | "auto" = "suggest";
  try {
    const text = await request.text();
    if (text.trim()) {
      const body = JSON.parse(text) as { mode?: string };
      if (body.mode === "auto") mode = "auto";
    }
  } catch {
    // Default to safe suggest mode
  }

  const result = runAutonomousLearningCycle({ mode });
  const now = new Date().toISOString();
  db.insert(settings)
    .values({ key: "last_cron_learning_at", value: now, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: now, updatedAt: now },
    })
    .run();
  return NextResponse.json({ ok: true, ...result });
}
