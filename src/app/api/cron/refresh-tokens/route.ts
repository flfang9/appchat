import { NextResponse } from "next/server";
import { db } from "@/db";
import { settings } from "@/db/schema";
import {
  getConfiguredMobileWebhookSecret,
  verifyMobileWebhookAuth,
} from "@/lib/attribution-server";
import { getApiKey, isWorkspaceAuthEnabled } from "@/lib/auth";
import {
  listInstagramAccounts,
  refreshInstagramAccountToken,
} from "@/lib/instagram";

const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;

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

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const accounts = listInstagramAccounts();
  const results: Array<{
    accountId: string;
    username: string;
    ok: boolean;
    error?: string;
  }> = [];

  for (const acc of accounts) {
    if (acc.status !== "connected" || !acc.accessToken?.startsWith("IG")) {
      continue;
    }
    const expMs = acc.tokenExpiresAt ? new Date(acc.tokenExpiresAt).getTime() : 0;
    const needsRefresh = !expMs || expMs - nowMs <= FIFTEEN_DAYS_MS;
    if (!needsRefresh) continue;

    const res = await refreshInstagramAccountToken(acc.id);
    results.push({
      accountId: acc.id,
      username: acc.username,
      ok: res.ok,
      ...(res.error ? { error: res.error } : {}),
    });
  }

  db.insert(settings)
    .values({ key: "last_cron_refresh_at", value: nowIso, updatedAt: nowIso })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: nowIso, updatedAt: nowIso },
    })
    .run();

  return NextResponse.json({
    ok: true,
    checked: accounts.length,
    refreshed: results.filter((r) => r.ok).length,
    results,
  });
}
