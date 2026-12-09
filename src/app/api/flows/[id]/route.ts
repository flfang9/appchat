import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { flows } from "@/db/schema";
import { serializeFlow } from "@/lib/serializers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const row = db.select().from(flows).where(eq(flows.id, id)).get();
  if (!row) {
    return NextResponse.json({ error: "Flow not found" }, { status: 404 });
  }
  return NextResponse.json(serializeFlow(row));
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const existing = db.select().from(flows).where(eq(flows.id, id)).get();
  if (!existing) {
    return NextResponse.json({ error: "Flow not found" }, { status: 404 });
  }

  const body = await request.json();
  const now = new Date().toISOString();

  const updated = {
    name: body.name ?? existing.name,
    description: body.description ?? existing.description,
    channel: body.channel ?? existing.channel,
    accountId:
      body.accountId !== undefined
        ? body.accountId
          ? String(body.accountId).trim() || null
          : null
        : existing.accountId,
    projectId:
      body.projectId !== undefined
        ? body.projectId
          ? String(body.projectId).trim() || null
          : null
        : existing.projectId,
    status: body.status ?? existing.status,
    nodesJson: body.nodes ? JSON.stringify(body.nodes) : existing.nodesJson,
    edgesJson: body.edges ? JSON.stringify(body.edges) : existing.edgesJson,
    updatedAt: now,
  };

  db.update(flows).set(updated).where(eq(flows.id, id)).run();

  const refreshed = db.select().from(flows).where(eq(flows.id, id)).get()!;
  return NextResponse.json(serializeFlow(refreshed));
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  db.delete(flows).where(eq(flows.id, id)).run();
  return NextResponse.json({ ok: true });
}
