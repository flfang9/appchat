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

export async function GET() {
  const allFlows = db.select().from(flows).all();
  const allContacts = db.select().from(contacts).all();
  const allMessages = db.select().from(messages).all();
  const allAttr = db.select().from(attributionEvents).all();
  const recentLogs = db
    .select()
    .from(executionLogs)
    .orderBy(desc(executionLogs.createdAt))
    .limit(12)
    .all();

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
