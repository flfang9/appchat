import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  attributionEvents,
  contacts,
  executionLogs,
  flows,
  messages,
} from "@/db/schema";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = (searchParams.get("projectId") || "").trim() || null;

  const allFlowsRaw = db.select().from(flows).all();
  const allFlows = projectId
    ? allFlowsRaw.filter((f) => f.projectId === projectId)
    : allFlowsRaw;
  const flowIdSet = new Set(allFlows.map((f) => f.id));

  const allContacts = db.select().from(contacts).all();
  const allMessagesRaw = db.select().from(messages).all();
  const allMessages = projectId
    ? allMessagesRaw.filter((m) => m.flowId && flowIdSet.has(m.flowId))
    : allMessagesRaw;

  const allAttrRaw = db.select().from(attributionEvents).all();
  const allAttr = projectId
    ? allAttrRaw.filter(
        (e) => e.projectId === projectId || (e.flowId && flowIdSet.has(e.flowId))
      )
    : allAttrRaw;

  const recentLogsRaw = db
    .select()
    .from(executionLogs)
    .orderBy(desc(executionLogs.createdAt))
    .limit(projectId ? 50 : 12)
    .all();
  const recentLogs = projectId
    ? recentLogsRaw.filter((l) => flowIdSet.has(l.flowId)).slice(0, 12)
    : recentLogsRaw;

  const totalTriggers = allFlows.reduce((sum, f) => sum + f.triggerCount, 0);
  const totalCompleted = allFlows.reduce((sum, f) => sum + f.completedCount, 0);
  const activeFlows = allFlows.filter((f) => f.status === "active").length;
  const botMessages = allMessages.filter((m) => m.sender === "bot").length;
  const totalRevenueCents = allAttr.reduce((s, e) => s + e.revenueCents, 0);
  const totalInstalls = allAttr.filter((e) => e.eventType === "install").length;

  const flowMap = new Map(allFlows.map((f) => [f.id, f.name]));
  const contactMap = new Map(
    allContacts.map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim()])
  );

  return NextResponse.json({
    stats: {
      totalContacts: allContacts.length,
      activeFlows,
      totalFlows: allFlows.length,
      totalTriggers,
      totalCompleted,
      completionRate:
        totalTriggers > 0
          ? Math.round((totalCompleted / totalTriggers) * 100)
          : 0,
      botMessages,
      totalRevenueCents,
      totalInstalls,
    },
    recentLogs: recentLogs.map((log) => ({
      id: log.id,
      flowId: log.flowId,
      flowName: flowMap.get(log.flowId) ?? "Unknown Flow",
      contactId: log.contactId,
      contactName: contactMap.get(log.contactId) ?? "Unknown Contact",
      triggerType: log.triggerType,
      triggerText: log.triggerText,
      nodesCount: (JSON.parse(log.nodesExecutedJson) as string[]).length,
      status: log.status,
      createdAt: log.createdAt,
    })),
  });
}
