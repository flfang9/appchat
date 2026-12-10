import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { flows, igAccounts, scheduledJobs, settings } from "@/db/schema";
import { isWorkspaceAuthEnabled } from "@/lib/auth";
import { getConfiguredMobileWebhookSecret } from "@/lib/attribution-server";

export async function GET() {
  try {
    const activeFlows = db
      .select({ id: flows.id })
      .from(flows)
      .where(eq(flows.status, "active"))
      .all().length;
    const connectedList = db
      .select()
      .from(igAccounts)
      .where(eq(igAccounts.status, "connected"))
      .all();
    const pendingJobs = db
      .select({ id: scheduledJobs.id })
      .from(scheduledJobs)
      .where(eq(scheduledJobs.status, "pending"))
      .all().length;

    const nowMs = Date.now();
    const expiringTokensCount = connectedList.filter((acc) => {
      if (!acc.tokenExpiresAt) return false;
      const msLeft = new Date(acc.tokenExpiresAt).getTime() - nowMs;
      return msLeft <= 14 * 24 * 60 * 60 * 1000;
    }).length;

    const settingRows = db.select().from(settings).all();
    const settingMap = new Map(settingRows.map((r) => [r.key, r.value]));
    const publicUrl = (process.env.APP_PUBLIC_URL || "").trim();
    const usingDefaultRailwayDomain =
      !publicUrl || publicUrl.includes(".up.railway.app");

    return NextResponse.json({
      ok: true,
      db: "sqlite_wal",
      authEnabled: isWorkspaceAuthEnabled(),
      webhookSecretConfigured: Boolean(getConfiguredMobileWebhookSecret()),
      activeFlows,
      connectedAccounts: connectedList.length,
      pendingScheduledJobs: pendingJobs,
      expiringTokensCount,
      usingDefaultRailwayDomain,
      cronStatus: {
        lastDelaysAt: settingMap.get("last_cron_delays_at") || null,
        lastLearningAt: settingMap.get("last_cron_learning_at") || null,
        lastRefreshAt: settingMap.get("last_cron_refresh_at") || null,
      },
      timestamp: new Date(nowMs).toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Health check failed",
      },
      { status: 500 }
    );
  }
}
