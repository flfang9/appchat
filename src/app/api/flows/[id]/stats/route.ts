import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { executionLogs, flows } from "@/db/schema";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const flow = db.select().from(flows).where(eq(flows.id, id)).get();
  if (!flow) {
    return NextResponse.json({ error: "Flow not found" }, { status: 404 });
  }

  const logs = db
    .select()
    .from(executionLogs)
    .where(eq(executionLogs.flowId, id))
    .all();

  const nodeHits: Record<string, number> = {};
  for (const log of logs) {
    try {
      const ids = JSON.parse(log.nodesExecutedJson) as string[];
      for (const nid of ids) {
        nodeHits[nid] = (nodeHits[nid] ?? 0) + 1;
      }
    } catch {
      // ignore malformed log
    }
  }

  const totalRuns = Math.max(logs.length, 1);
  return NextResponse.json({
    totalRuns: logs.length,
    nodeHits,
    nodeRates: Object.fromEntries(
      Object.entries(nodeHits).map(([nid, count]) => [
        nid,
        Math.min(100, Math.round((count / totalRuns) * 100)),
      ])
    ),
  });
}
