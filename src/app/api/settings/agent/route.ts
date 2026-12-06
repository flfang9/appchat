import { NextResponse } from "next/server";
import { getAgentWebhookUrl, setAgentWebhookUrl } from "@/lib/intelligence";

export async function GET() {
  return NextResponse.json({
    agentWebhookUrl: getAgentWebhookUrl(),
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const url = typeof body.agentWebhookUrl === "string" ? body.agentWebhookUrl.trim() : "";
    if (url && !/^https?:\/\//i.test(url)) {
      return NextResponse.json(
        { error: "Webhook URL must start with http:// or https://" },
        { status: 400 }
      );
    }
    setAgentWebhookUrl(url);
    return NextResponse.json({ ok: true, agentWebhookUrl: url });
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
}
