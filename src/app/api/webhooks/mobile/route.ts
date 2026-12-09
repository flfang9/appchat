import { NextResponse } from "next/server";
import {
  getConfiguredMobileWebhookSecret,
  recordMobileAttributionEvent,
  verifyMobileWebhookAuth,
} from "@/lib/attribution-server";
import { isWorkspaceAuthEnabled } from "@/lib/auth";

export async function POST(request: Request) {
  const configuredSecret = getConfiguredMobileWebhookSecret();
  if (!configuredSecret && isWorkspaceAuthEnabled()) {
    return NextResponse.json(
      { error: "MOBILE_WEBHOOK_SECRET is not configured" },
      { status: 503 }
    );
  }
  if (!verifyMobileWebhookAuth(request, configuredSecret)) {
    return NextResponse.json(
      { error: "Unauthorized webhook request" },
      { status: 401 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const result = recordMobileAttributionEvent(body);

  if (result.ignored || result.duplicate) {
    return NextResponse.json(result, { status: 200 });
  }

  return NextResponse.json(result, { status: 201 });
}
