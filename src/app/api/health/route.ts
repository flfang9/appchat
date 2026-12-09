import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { flows, igAccounts, scheduledJobs } from "@/db/schema";
import { isWorkspaceAuthEnabled } from "@/lib/auth";
import { getConfiguredMobileWebhookSecret } from "@/lib/attribution-server";

export async function GET() {
  try {
    const activeFlows = db
      .select({ id: flows.id })
      .from(flows)
      .where(eq(flows.status, "active"))
      .all().length;
    const connectedAccounts = db
      .select({ id: igAccounts.id })
      .from(igAccounts)
      .where(eq(igAccounts.status, "connected"))
      .all().length;
    const pendingJobs = db
      .select({ id: scheduledJobs.id })
      .from(scheduledJobs)
      .where(eq(scheduledJobs.status, "pending"))
      .all().length;

    return NextResponse.json({
      ok: true,
      db: "sqlite_wal",
      authEnabled: isWorkspaceAuthEnabled(),
      webhookSecretConfigured: Boolean(getConfiguredMobileWebhookSecret()),
      activeFlows,
      connectedAccounts,
      pendingScheduledJobs: pendingJobs,
      timestamp: new Date().toISOString(),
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
