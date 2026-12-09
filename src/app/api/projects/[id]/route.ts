import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  flows,
  igAccounts,
  playbookMemories,
  projects,
  smartLinks,
} from "@/db/schema";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const existing = db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .get();
  if (!existing) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const now = new Date().toISOString();
  db.update(projects)
    .set({
      name: body.name ? String(body.name).trim() : existing.name,
      mode:
        body.mode === "creator" || body.mode === "app_campaign"
          ? body.mode
          : existing.mode,
      description:
        body.description !== undefined
          ? String(body.description).trim()
          : existing.description,
      defaultIosUrl:
        body.defaultIosUrl !== undefined
          ? String(body.defaultIosUrl).trim()
          : existing.defaultIosUrl,
      defaultAndroidUrl:
        body.defaultAndroidUrl !== undefined
          ? String(body.defaultAndroidUrl).trim()
          : existing.defaultAndroidUrl,
      updatedAt: now,
    })
    .where(eq(projects.id, id))
    .run();

  const refreshed = db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .get();
  return NextResponse.json(refreshed);
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  // Unassign linked entities cleanly instead of deleting them
  db.update(igAccounts)
    .set({ projectId: null })
    .where(eq(igAccounts.projectId, id))
    .run();
  db.update(flows)
    .set({ projectId: null })
    .where(eq(flows.projectId, id))
    .run();
  db.update(smartLinks)
    .set({ projectId: null })
    .where(eq(smartLinks.projectId, id))
    .run();
  db.update(playbookMemories)
    .set({ projectId: null })
    .where(eq(playbookMemories.projectId, id))
    .run();
  db.delete(projects).where(eq(projects.id, id)).run();
  return NextResponse.json({ ok: true });
}
