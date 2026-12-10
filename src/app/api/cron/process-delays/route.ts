import { and, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { scheduledJobs, settings } from "@/db/schema";
import {
  getConfiguredMobileWebhookSecret,
  verifyMobileWebhookAuth,
} from "@/lib/attribution-server";
import { getApiKey, isWorkspaceAuthEnabled } from "@/lib/auth";
import { resumeScheduledJob } from "@/lib/engine";
import { resolveInstagramCredentials, sendInstagramDM } from "@/lib/instagram";
import { getTikTokConfig, sendTikTokDM } from "@/lib/tiktok";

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

  const now = new Date().toISOString();
  const dueJobs = db
    .select()
    .from(scheduledJobs)
    .where(and(eq(scheduledJobs.status, "pending"), lte(scheduledJobs.runAt, now)))
    .limit(50)
    .all();

  const processed: Array<{
    jobId: string;
    ok: boolean;
    delivered: number;
    errors: string[];
  }> = [];

  for (const job of dueJobs) {
    const res = await resumeScheduledJob(job.id);
    const errors: string[] = [];
    let delivered = 0;

    if (res.ok && res.contact?.externalId && res.messages.length > 0) {
      if (job.channel === "tiktok") {
        const ttCfg = getTikTokConfig();
        if (ttCfg.accessToken && ttCfg.businessId) {
          for (const bm of res.messages) {
            const sent = await sendTikTokDM({
              recipientOpenId: res.contact.externalId,
              text: bm.content,
              buttons: bm.buttons,
            });
            if (sent.ok) delivered += 1;
            else if (sent.error) errors.push(sent.error);
          }
        }
      } else {
        const creds = resolveInstagramCredentials(
          job.accountId ?? res.contact.customFields.ig_account_id
        );
        if (creds.accessToken) {
          for (const bm of res.messages) {
            const sent = await sendInstagramDM({
              recipientId: res.contact.externalId,
              text: bm.content,
              buttons: bm.buttons,
              accountId: creds.accountId,
              accessToken: creds.accessToken,
            });
            if (sent.ok) delivered += 1;
            else if (sent.error) errors.push(sent.error);
          }
        }
      }
    }

    processed.push({
      jobId: job.id,
      ok: res.ok && errors.length === 0,
      delivered,
      errors: res.error ? [res.error, ...errors] : errors,
    });
  }

  db.insert(settings)
    .values({ key: "last_cron_delays_at", value: now, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: now, updatedAt: now },
    })
    .run();

  return NextResponse.json({
    ok: true,
    dueCount: dueJobs.length,
    processed,
  });
}
