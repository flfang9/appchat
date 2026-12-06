import { NextResponse } from "next/server";
import { runSimulation } from "@/lib/engine";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { contactId, eventType, text, flowId, buttonId } = body;

    if (!contactId || !eventType || !text) {
      return NextResponse.json(
        { error: "contactId, eventType, and text are required" },
        { status: 400 }
      );
    }

    const result = runSimulation({
      contactId,
      eventType,
      text,
      flowId,
      buttonId,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Simulation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
