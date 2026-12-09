import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { flows } from "@/db/schema";
import { serializeFlow } from "@/lib/serializers";
import type { FlowEdge, FlowNode } from "@/lib/types";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const projectId = (searchParams.get("projectId") || "").trim();
  const rows = projectId
    ? db
        .select()
        .from(flows)
        .where(eq(flows.projectId, projectId))
        .orderBy(desc(flows.updatedAt))
        .all()
    : db.select().from(flows).orderBy(desc(flows.updatedAt)).all();
  return NextResponse.json(rows.map(serializeFlow));
}

export async function POST(request: Request) {
  const body = await request.json();
  const id = `flow-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  const defaultNodes: FlowNode[] = body.nodes ?? [
    {
      id: `trigger-${crypto.randomUUID().slice(0, 6)}`,
      type: "trigger",
      position: { x: 80, y: 150 },
      data: {
        label: "IG Comment Trigger",
        triggerType: body.triggerType ?? "ig_comment",
        keywords: ["LINK"],
        matchMode: "contains",
        postCaption: "Comment LINK to get the resource!",
        publicReply: "Sent you a DM! 📩",
      },
    },
    {
      id: `msg-${crypto.randomUUID().slice(0, 6)}`,
      type: "message",
      position: { x: 460, y: 130 },
      data: {
        label: "Welcome DM",
        text: "Hey {{first_name}}! 👋 Thanks for reaching out. Here is what you asked for:",
        buttons: [
          {
            id: `btn-${crypto.randomUUID().slice(0, 5)}`,
            label: "Get the Link",
            type: "url",
            url: "https://example.com",
          },
        ],
      },
    },
  ];

  const defaultEdges: FlowEdge[] = body.edges ?? [
    {
      id: `e-${crypto.randomUUID().slice(0, 6)}`,
      source: defaultNodes[0].id,
      target: defaultNodes[1].id,
      animated: true,
    },
  ];

  const newRow = {
    id,
    name: body.name || "Untitled Automation",
    description: body.description || "Custom DM automation flow",
    channel: body.channel || "instagram",
    accountId: body.accountId ? String(body.accountId).trim() || null : null,
    projectId: body.projectId ? String(body.projectId).trim() || null : null,
    status: body.status || "draft",
    nodesJson: JSON.stringify(defaultNodes),
    edgesJson: JSON.stringify(defaultEdges),
    triggerCount: 0,
    completedCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  db.insert(flows).values(newRow).run();
  return NextResponse.json(serializeFlow(newRow), { status: 201 });
}
