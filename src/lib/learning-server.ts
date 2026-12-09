import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  attributionEvents,
  contacts,
  executionLogs,
  flows,
  learningRuns,
  messages,
  playbookMemories,
  smartLinks,
} from "../db/schema.ts";
import { classifyMessageSignals } from "./intelligence-rules.ts";
import {
  applyFlowOptimization,
  computeFlowLearningMetrics,
  type FlowLearningReport,
} from "./learning.ts";
import { getSafetyPolicy, setSafetyPolicy } from "./safety.ts";
import { serializeContact, serializeFlow } from "./serializers.ts";
import type { FlowNode, MessageNodeData, TriggerNodeData } from "./types.ts";

export interface DistilledWinResult {
  saved: boolean;
  action?: "created" | "reinforced";
  memoryId?: string;
  signal?: string;
}

/**
 * Automatically extracts or reinforces a Playbook Memory win whenever a
 * mobile subscription purchase attributes back to a DM contact.
 */
export function distillPlaybookWinFromConversion(params: {
  contactId: string;
  flowId?: string | null;
  projectId?: string | null;
  revenueCents: number;
}): DistilledWinResult {
  const recentMsgs = db
    .select()
    .from(messages)
    .where(eq(messages.contactId, params.contactId))
    .orderBy(desc(messages.createdAt))
    .limit(12)
    .all();

  if (recentMsgs.length === 0) return { saved: false };

  const lastOutbound = recentMsgs.find(
    (m) => (m.sender === "bot" || m.sender === "agent") && m.content.trim().length >= 12
  );
  if (!lastOutbound) return { saved: false };

  const lastInbound = recentMsgs.find((m) => m.sender === "user");
  const signals = lastInbound ? classifyMessageSignals(lastInbound.content) : [];
  const primarySignal = signals[0] || "conversion_reply";
  const winningReply = lastOutbound.content.trim();
  const normalizedReply = winningReply.toLowerCase().replace(/\s+/g, " ");
  const now = new Date().toISOString();
  const revDelta = Math.max(0, Math.round(params.revenueCents));

  const existingMemories = db
    .select()
    .from(playbookMemories)
    .where(eq(playbookMemories.signal, primarySignal))
    .all();

  const match = existingMemories.find(
    (m) => m.winningReply.toLowerCase().replace(/\s+/g, " ") === normalizedReply
  );

  if (match) {
    db.update(playbookMemories)
      .set({
        conversions: match.conversions + 1,
        revenueCents: match.revenueCents + revDelta,
        updatedAt: now,
      })
      .where(eq(playbookMemories.id, match.id))
      .run();
    return {
      saved: true,
      action: "reinforced",
      memoryId: match.id,
      signal: primarySignal,
    };
  }

  const flowRow = params.flowId
    ? db.select().from(flows).where(eq(flows.id, params.flowId)).get()
    : undefined;
  const pattern = flowRow
    ? `Auto-captured from "${flowRow.name}" (${primarySignal})`
    : `Auto-captured converting DM (${primarySignal})`;

  const id = `mem-${crypto.randomUUID().slice(0, 8)}`;
  db.insert(playbookMemories)
    .values({
      id,
      projectId: params.projectId ?? flowRow?.projectId ?? null,
      signal: primarySignal,
      pattern,
      winningReply,
      sourceFlowId: params.flowId ?? lastOutbound.flowId ?? null,
      sourceContactId: params.contactId,
      revenueCents: revDelta,
      conversions: 1,
      uses: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  return {
    saved: true,
    action: "created",
    memoryId: id,
    signal: primarySignal,
  };
}

export interface VariantBreakdown {
  flowId: string;
  flowName: string;
  variant: "A" | "B";
  dmsSent: number;
  clicks: number;
  purchases: number;
  revenueCents: number;
  dollarsPerDm: number;
}

export interface LearningRunRecord {
  id: string;
  mode: string;
  flowId: string | null;
  actionType: string;
  summary: string;
  beforeSnapshotJson: string | null;
  afterSnapshotJson: string | null;
  status: string;
  createdAt: string;
  appliedAt: string | null;
}

export interface FullLearningState {
  report: FlowLearningReport;
  variantBreakdown: VariantBreakdown[];
  runs: LearningRunRecord[];
}

export function getFullLearningState(projectId?: string | null): FullLearningState {
  const pid = projectId?.trim() || null;
  const allFlowsRaw = db.select().from(flows).all().map(serializeFlow);
  const allFlows = pid
    ? allFlowsRaw.filter((f) => f.projectId === pid)
    : allFlowsRaw;
  const flowIdSet = new Set(allFlows.map((f) => f.id));

  const allRunsRaw = db.select().from(executionLogs).all();
  const allRuns = pid
    ? allRunsRaw.filter((r) => flowIdSet.has(r.flowId))
    : allRunsRaw;

  const allLinksRaw = db.select().from(smartLinks).all();
  const allLinks = pid
    ? allLinksRaw.filter(
        (l) => l.projectId === pid || (l.flowId && flowIdSet.has(l.flowId))
      )
    : allLinksRaw;

  const allContacts = db.select().from(contacts).all().map(serializeContact);

  const allEventsRaw = db.select().from(attributionEvents).all();
  const allEvents = pid
    ? allEventsRaw.filter(
        (e) => e.projectId === pid || (e.flowId && flowIdSet.has(e.flowId))
      )
    : allEventsRaw;

  const allMemoriesRaw = db
    .select()
    .from(playbookMemories)
    .orderBy(desc(playbookMemories.revenueCents))
    .all();
  const allMemories = pid
    ? allMemoriesRaw.filter((m) => m.projectId === pid)
    : allMemoriesRaw;

  const report = computeFlowLearningMetrics({
    flows: allFlows,
    runs: allRuns,
    smartLinks: allLinks,
    contacts: allContacts,
    events: allEvents,
    memories: allMemories,
  });

  // Compute A/B variant metrics per flow where variants exist
  const flowNameMap = new Map(allFlows.map((f) => [f.id, f.name]));
  const linkVariantMap = new Map(
    allLinks
      .filter((l) => l.variant === "A" || l.variant === "B")
      .map((l) => [l.code, l.variant as "A" | "B"])
  );

  const variantAgg = new Map<string, VariantBreakdown>();
  for (const r of allRuns) {
    if (r.variant !== "A" && r.variant !== "B") continue;
    const key = `${r.flowId}:${r.variant}`;
    const curr = variantAgg.get(key) ?? {
      flowId: r.flowId,
      flowName: flowNameMap.get(r.flowId) ?? r.flowId,
      variant: r.variant,
      dmsSent: 0,
      clicks: 0,
      purchases: 0,
      revenueCents: 0,
      dollarsPerDm: 0,
    };
    curr.dmsSent += 1;
    variantAgg.set(key, curr);
  }

  for (const ev of allEvents) {
    if (!ev.flowId || !ev.clickCode) continue;
    const v = linkVariantMap.get(ev.clickCode);
    if (!v) continue;
    const key = `${ev.flowId}:${v}`;
    const curr = variantAgg.get(key) ?? {
      flowId: ev.flowId,
      flowName: flowNameMap.get(ev.flowId) ?? ev.flowId,
      variant: v,
      dmsSent: 0,
      clicks: 0,
      purchases: 0,
      revenueCents: 0,
      dollarsPerDm: 0,
    };
    if (ev.eventType === "click") curr.clicks += 1;
    if (ev.eventType === "purchase") curr.purchases += 1;
    if (ev.eventType === "purchase" || ev.eventType === "refund") {
      curr.revenueCents += ev.revenueCents || 0;
    }
    variantAgg.set(key, curr);
  }

  const variantBreakdown = Array.from(variantAgg.values())
    .map((v) => ({
      ...v,
      dollarsPerDm:
        v.dmsSent > 0
          ? Math.round((v.revenueCents / 100 / v.dmsSent) * 100) / 100
          : 0,
    }))
    .sort((a, b) => b.dollarsPerDm - a.dollarsPerDm);

  const runs = db
    .select()
    .from(learningRuns)
    .orderBy(desc(learningRuns.createdAt))
    .limit(30)
    .all();

  return { report, variantBreakdown, runs };
}

function extractFlowCopy(nodes: FlowNode[]): {
  openerMessage?: string;
  publicReplies?: string[];
} {
  const trig = nodes.find((n) => n.type === "trigger")?.data as
    | TriggerNodeData
    | undefined;
  const msgNodes = nodes.filter((n) => n.type === "message");
  const openerNode =
    msgNodes.find((n) =>
      ((n.data as MessageNodeData).buttons || []).some(
        (b) => b.type === "quick_reply"
      )
    ) ?? msgNodes[0];

  const openerText = (openerNode?.data as MessageNodeData | undefined)?.text?.trim();
  const publicReplies = (trig?.publicReplies || [])
    .map((r) => r.trim())
    .filter(Boolean);

  return {
    ...(openerText ? { openerMessage: openerText } : {}),
    ...(publicReplies.length > 0 ? { publicReplies } : {}),
  };
}

/**
 * Runs a recursive self-improvement cycle.
 * Default mode is `"suggest"` (creates reviewable proposals in `learning_runs`
 * for 1-click approval). Passing `"auto"` applies them immediately with rollback snapshots.
 */
export function runAutonomousLearningCycle(opts?: {
  mode?: "suggest" | "auto";
}): {
  mode: "suggest" | "auto";
  created: LearningRunRecord[];
  appliedCount: number;
} {
  const mode = opts?.mode === "auto" ? "auto" : "suggest";
  const { report } = getFullLearningState();
  const now = new Date().toISOString();
  const created: LearningRunRecord[] = [];
  let appliedCount = 0;

  const existingProposed = db
    .select()
    .from(learningRuns)
    .where(eq(learningRuns.status, "proposed"))
    .all();

  const hasPending = (actionType: string, flowId: string | null) =>
    existingProposed.some(
      (r) => r.actionType === actionType && (r.flowId ?? null) === flowId
    );

  // 1. Safety recalibration when opt-out rate exceeds 3%
  const safetyRec = report.recommendations.find(
    (r) => r.type === "safety_recalibration"
  );
  if (safetyRec && !hasPending("calibrate_safety", safetyRec.flowId ?? null)) {
    const beforePolicy = getSafetyPolicy();
    const afterPolicy = {
      ...beforePolicy,
      maxDmsPerHour: Math.max(20, Math.round(beforePolicy.maxDmsPerHour * 0.8)),
      jitterMinSec: Math.min(30, beforePolicy.jitterMinSec + 2),
      jitterMaxSec: Math.min(60, beforePolicy.jitterMaxSec + 4),
      requireWarmOpener: true,
    };

    const runId = `lrun-${crypto.randomUUID().slice(0, 8)}`;
    const row: LearningRunRecord = {
      id: runId,
      mode,
      flowId: safetyRec.flowId ?? null,
      actionType: "calibrate_safety",
      summary: safetyRec.message,
      beforeSnapshotJson: JSON.stringify(beforePolicy),
      afterSnapshotJson: JSON.stringify(afterPolicy),
      status: mode === "auto" ? "applied" : "proposed",
      createdAt: now,
      appliedAt: mode === "auto" ? now : null,
    };
    db.insert(learningRuns).values(row).run();
    if (mode === "auto") {
      setSafetyPolicy(afterPolicy);
      appliedCount += 1;
    }
    created.push(row);
  }

  // 2. Propagate winning flow's opener & public replies to laggard flows
  const winnerMetric = report.rankedFlows[0];
  const winnerRow = winnerMetric
    ? db.select().from(flows).where(eq(flows.id, winnerMetric.flowId)).get()
    : undefined;

  if (winnerRow) {
    const winnerCopy = extractFlowCopy(serializeFlow(winnerRow).nodes);
    const propRecs = report.recommendations.filter(
      (r) => r.type === "propagate_winner" && r.flowId
    );

    for (const rec of propRecs) {
      const targetFlowId = rec.flowId!;
      if (hasPending("optimize_flow", targetFlowId)) continue;
      const lagRow = db
        .select()
        .from(flows)
        .where(eq(flows.id, targetFlowId))
        .get();
      if (!lagRow) continue;

      const lagFlow = serializeFlow(lagRow);
      const { nodes: nextNodes, changes } = applyFlowOptimization(
        lagFlow.nodes,
        winnerCopy
      );
      if (changes.length === 0) continue;

      const runId = `lrun-${crypto.randomUUID().slice(0, 8)}`;
      const row: LearningRunRecord = {
        id: runId,
        mode,
        flowId: targetFlowId,
        actionType: "optimize_flow",
        summary: `${rec.message} (${changes.join("; ")})`,
        beforeSnapshotJson: JSON.stringify(lagFlow.nodes),
        afterSnapshotJson: JSON.stringify(nextNodes),
        status: mode === "auto" ? "applied" : "proposed",
        createdAt: now,
        appliedAt: mode === "auto" ? now : null,
      };
      db.insert(learningRuns).values(row).run();

      if (mode === "auto") {
        db.update(flows)
          .set({ nodesJson: JSON.stringify(nextNodes), updatedAt: now })
          .where(eq(flows.id, targetFlowId))
          .run();
        appliedCount += 1;
      }
      created.push(row);
    }
  }

  return { mode, created, appliedCount };
}

export function applyLearningRun(runId: string): {
  ok: boolean;
  error?: string;
} {
  const run = db
    .select()
    .from(learningRuns)
    .where(eq(learningRuns.id, runId))
    .get();
  if (!run) return { ok: false, error: "Learning run not found" };
  if (run.status !== "proposed") {
    return { ok: false, error: `Cannot apply run in status "${run.status}"` };
  }
  if (!run.afterSnapshotJson) {
    return { ok: false, error: "Missing after-snapshot payload" };
  }

  const now = new Date().toISOString();
  if (run.actionType === "calibrate_safety") {
    const policy = JSON.parse(run.afterSnapshotJson);
    setSafetyPolicy(policy);
  } else if (run.actionType === "optimize_flow" && run.flowId) {
    db.update(flows)
      .set({ nodesJson: run.afterSnapshotJson, updatedAt: now })
      .where(eq(flows.id, run.flowId))
      .run();
  } else {
    return { ok: false, error: `Unsupported actionType: ${run.actionType}` };
  }

  db.update(learningRuns)
    .set({ status: "applied", appliedAt: now })
    .where(eq(learningRuns.id, runId))
    .run();

  return { ok: true };
}

export function rollbackLearningRun(runId: string): {
  ok: boolean;
  error?: string;
} {
  const run = db
    .select()
    .from(learningRuns)
    .where(eq(learningRuns.id, runId))
    .get();
  if (!run) return { ok: false, error: "Learning run not found" };
  if (run.status !== "applied") {
    return { ok: false, error: `Cannot rollback run in status "${run.status}"` };
  }
  if (!run.beforeSnapshotJson) {
    return { ok: false, error: "Missing before-snapshot payload" };
  }

  const now = new Date().toISOString();
  if (run.actionType === "calibrate_safety") {
    const policy = JSON.parse(run.beforeSnapshotJson);
    setSafetyPolicy(policy);
  } else if (run.actionType === "optimize_flow" && run.flowId) {
    db.update(flows)
      .set({ nodesJson: run.beforeSnapshotJson, updatedAt: now })
      .where(eq(flows.id, run.flowId))
      .run();
  } else {
    return { ok: false, error: `Unsupported actionType: ${run.actionType}` };
  }

  db.update(learningRuns)
    .set({ status: "rolled_back" })
    .where(eq(learningRuns.id, runId))
    .run();

  return { ok: true };
}

export function dismissLearningRun(runId: string): { ok: boolean } {
  const res = db
    .update(learningRuns)
    .set({ status: "dismissed" })
    .where(and(eq(learningRuns.id, runId), eq(learningRuns.status, "proposed")))
    .run();
  return { ok: res.changes > 0 };
}
