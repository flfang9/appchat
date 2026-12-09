import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { playbookMemories } from "@/db/schema";
import {
  applyLearningRun,
  dismissLearningRun,
  getFullLearningState,
  rollbackLearningRun,
  runAutonomousLearningCycle,
} from "@/lib/learning-server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get("projectId");
  return NextResponse.json(getFullLearningState(projectId));
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const action = String(body.action || "");

  if (action === "run_cycle") {
    const mode = body.mode === "auto" ? "auto" : "suggest";
    const result = runAutonomousLearningCycle({ mode });
    return NextResponse.json({ ok: true, ...result });
  }

  if (action === "apply") {
    const runId = String(body.runId || "").trim();
    if (!runId) {
      return NextResponse.json({ error: "runId is required" }, { status: 400 });
    }
    const res = applyLearningRun(runId);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "rollback") {
    const runId = String(body.runId || "").trim();
    if (!runId) {
      return NextResponse.json({ error: "runId is required" }, { status: 400 });
    }
    const res = rollbackLearningRun(runId);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "dismiss") {
    const runId = String(body.runId || "").trim();
    if (!runId) {
      return NextResponse.json({ error: "runId is required" }, { status: 400 });
    }
    const res = dismissLearningRun(runId);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "save_memory") {
    const signal = String(body.signal || "").trim();
    const pattern = String(body.pattern || "").trim();
    const winningReply = String(body.winningReply || "").trim();
    if (!signal || !pattern || !winningReply) {
      return NextResponse.json(
        { error: "signal, pattern, and winningReply are required" },
        { status: 400 }
      );
    }
    const now = new Date().toISOString();
    const id = `mem-${crypto.randomUUID().slice(0, 8)}`;
    const revenueCents =
      typeof body.revenueCents === "number" && Number.isFinite(body.revenueCents)
        ? Math.max(0, Math.round(body.revenueCents))
        : 0;
    db.insert(playbookMemories)
      .values({
        id,
        signal,
        pattern,
        winningReply,
        sourceFlowId: body.sourceFlowId ? String(body.sourceFlowId) : null,
        sourceContactId: null,
        revenueCents,
        conversions: 1,
        uses: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return NextResponse.json({ ok: true, id }, { status: 201 });
  }

  if (action === "delete_memory") {
    const memoryId = String(body.memoryId || "").trim();
    if (!memoryId) {
      return NextResponse.json({ error: "memoryId is required" }, { status: 400 });
    }
    db.delete(playbookMemories).where(eq(playbookMemories.id, memoryId)).run();
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
}
