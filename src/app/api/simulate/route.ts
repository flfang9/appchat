import { NextResponse } from "next/server";
import { resolvePublicBaseUrl } from "@/lib/attribution";
import { runFlowExecution } from "@/lib/engine";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { contactId, eventType, text, flowId, postId, buttonId } = body;

    if (!contactId || !eventType || !text) {
      return NextResponse.json(
        { error: "contactId, eventType, and text are required" },
        { status: 400 }
      );
    }

    const publicBaseUrl = resolvePublicBaseUrl(
      request,
      process.env.APP_PUBLIC_URL
    );

    const result = await runFlowExecution({
      contactId,
      eventType,
      text,
      flowId,
      postId,
      buttonId,
      publicBaseUrl,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Simulation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
