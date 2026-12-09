import crypto from "node:crypto";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  attributionEvents,
  flows,
  igAccounts,
  projects,
  smartLinks,
} from "@/db/schema";

export async function GET() {
  const allProjects = db
    .select()
    .from(projects)
    .orderBy(desc(projects.createdAt))
    .all();
  const allAccounts = db.select().from(igAccounts).all();
  const allFlows = db.select().from(flows).all();
  const allLinks = db.select().from(smartLinks).all();
  const allEvents = db.select().from(attributionEvents).all();

  const enriched = allProjects.map((p) => {
    const pAccounts = allAccounts.filter((a) => a.projectId === p.id);
    const pFlows = allFlows.filter((f) => f.projectId === p.id);
    const pFlowIds = new Set(pFlows.map((f) => f.id));
    const pLinks = allLinks.filter(
      (l) => l.projectId === p.id || (l.flowId && pFlowIds.has(l.flowId))
    );
    const pEvents = allEvents.filter(
      (e) => e.projectId === p.id || (e.flowId && pFlowIds.has(e.flowId))
    );

    const clicks = Math.max(
      pLinks.reduce((s, l) => s + l.clicks, 0),
      pEvents.filter((e) => e.eventType === "click").length
    );
    const revenueCents = pEvents.reduce((s, e) => s + (e.revenueCents || 0), 0);

    return {
      ...p,
      accountCount: pAccounts.length,
      flowCount: pFlows.length,
      clicks,
      revenueCents,
    };
  });

  return NextResponse.json({ projects: enriched });
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const name = String(body.name || "").trim();
  if (!name) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  const mode = body.mode === "creator" ? "creator" : "app_campaign";
  const now = new Date().toISOString();
  const row = {
    id: `proj-${crypto.randomUUID().slice(0, 8)}`,
    name,
    mode,
    description: String(body.description || "").trim(),
    defaultIosUrl: String(body.defaultIosUrl || "").trim(),
    defaultAndroidUrl: String(body.defaultAndroidUrl || "").trim(),
    createdAt: now,
    updatedAt: now,
  };

  db.insert(projects).values(row).run();
  return NextResponse.json(row, { status: 201 });
}
