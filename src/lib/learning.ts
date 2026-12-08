import type { ContactRecord, FlowNode, FlowRecord, MessageNodeData, TriggerNodeData } from "./types";
import type { PostContext } from "./post-automation";

export interface PlaybookMemoryRecord {
  id: string;
  signal: string;
  pattern: string;
  winningReply: string;
  sourceFlowId?: string | null;
  sourceContactId?: string | null;
  revenueCents: number;
  conversions: number;
  uses: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionRunLite {
  flowId: string;
  contactId: string;
  status?: string;
}

export interface SmartLinkLite {
  flowId?: string | null;
  postId?: string | null;
  clicks: number;
}

export interface AttributionEventLite {
  flowId?: string | null;
  postId?: string | null;
  contactId?: string | null;
  eventType: string;
  revenueCents: number;
}

export interface FlowLearningMetrics {
  flowId: string;
  name: string;
  status: string;
  dmsSent: number;
  clicks: number;
  ctr: number;
  conversions: number;
  revenueCents: number;
  revenueDollars: number;
  dollarsPerDm: number;
  optOuts: number;
  optOutRate: number;
  topic: string | null;
  hook: string | null;
}

export interface TopicLearningMetric {
  topic: string;
  hook: string | null;
  flowIds: string[];
  dmsSent: number;
  revenueCents: number;
  dollarsPerDm: number;
}

export interface LearningRecommendation {
  type: "safety_recalibration" | "propagate_winner" | "save_memory";
  priority: "high" | "medium" | "low";
  flowId?: string;
  message: string;
  suggestedAction: string;
}

export interface FlowLearningReport {
  summary: {
    totalFlows: number;
    totalDmsSent: number;
    totalClicks: number;
    totalConversions: number;
    totalRevenueDollars: number;
    overallDollarsPerDm: number;
    overallOptOutRate: number;
    playbookMemoryCount: number;
  };
  rankedFlows: FlowLearningMetrics[];
  topTopics: TopicLearningMetric[];
  playbookMemories: PlaybookMemoryRecord[];
  recommendations: LearningRecommendation[];
}

export function computeFlowLearningMetrics(input: {
  flows: FlowRecord[];
  runs: ExecutionRunLite[];
  smartLinks: SmartLinkLite[];
  contacts: Pick<ContactRecord, "id" | "subscribed" | "tags">[];
  events: AttributionEventLite[];
  memories: PlaybookMemoryRecord[];
}): FlowLearningReport {
  const contactMap = new Map(input.contacts.map((c) => [c.id, c]));

  const flowMetrics: FlowLearningMetrics[] = input.flows.map((flow) => {
    const flowRuns = input.runs.filter((r) => r.flowId === flow.id);
    const dmsSent = Math.max(flowRuns.length, flow.triggerCount || 0);

    const linkClicks = input.smartLinks
      .filter((l) => l.flowId === flow.id)
      .reduce((sum, l) => sum + (l.clicks || 0), 0);
    const eventClicks = input.events.filter(
      (e) => e.flowId === flow.id && e.eventType === "click"
    ).length;
    const clicks = Math.max(linkClicks, eventClicks);
    const ctr = dmsSent > 0 ? Math.round((clicks / dmsSent) * 1000) / 10 : 0;

    const purchaseEvents = input.events.filter(
      (e) => e.flowId === flow.id && e.eventType === "purchase"
    );
    const revenueEvents = input.events.filter(
      (e) =>
        e.flowId === flow.id &&
        (e.eventType === "purchase" || e.eventType === "refund")
    );
    const conversions = purchaseEvents.length;
    const revenueCents = revenueEvents.reduce(
      (sum, e) => sum + (e.revenueCents || 0),
      0
    );
    const revenueDollars = Math.round(revenueCents) / 100;
    const dollarsPerDm =
      dmsSent > 0 ? Math.round((revenueDollars / dmsSent) * 100) / 100 : 0;

    const uniqueContactIds = new Set(flowRuns.map((r) => r.contactId));
    let optOuts = 0;
    for (const cid of uniqueContactIds) {
      const c = contactMap.get(cid);
      if (c && (!c.subscribed || c.tags.includes("opted-out"))) {
        optOuts += 1;
      }
    }
    const denom = Math.max(uniqueContactIds.size, dmsSent);
    const optOutRate =
      denom > 0 ? Math.round((optOuts / denom) * 1000) / 10 : 0;

    const trig = flow.nodes.find((n) => n.type === "trigger");
    const postCtx = trig?.data?.postContext as PostContext | undefined;

    return {
      flowId: flow.id,
      name: flow.name,
      status: flow.status,
      dmsSent,
      clicks,
      ctr,
      conversions,
      revenueCents,
      revenueDollars,
      dollarsPerDm,
      optOuts,
      optOutRate,
      topic: postCtx?.topic || null,
      hook: postCtx?.hook || null,
    };
  });

  const rankedFlows = [...flowMetrics].sort((a, b) => {
    if (b.dollarsPerDm !== a.dollarsPerDm) return b.dollarsPerDm - a.dollarsPerDm;
    if (b.revenueCents !== a.revenueCents) return b.revenueCents - a.revenueCents;
    return b.ctr - a.ctr;
  });

  // Aggregate top postContext topics/hooks by $/DM
  const topicAgg = new Map<
    string,
    { topic: string; hook: string | null; flowIds: string[]; dmsSent: number; revenueCents: number }
  >();
  for (const fm of rankedFlows) {
    if (!fm.topic) continue;
    const key = fm.topic.toLowerCase();
    const existing = topicAgg.get(key) ?? {
      topic: fm.topic,
      hook: fm.hook,
      flowIds: [],
      dmsSent: 0,
      revenueCents: 0,
    };
    existing.flowIds.push(fm.flowId);
    existing.dmsSent += fm.dmsSent;
    existing.revenueCents += fm.revenueCents;
    if (!existing.hook && fm.hook) existing.hook = fm.hook;
    topicAgg.set(key, existing);
  }

  const topTopics: TopicLearningMetric[] = Array.from(topicAgg.values())
    .map((t) => ({
      ...t,
      dollarsPerDm:
        t.dmsSent > 0
          ? Math.round((t.revenueCents / 100 / t.dmsSent) * 100) / 100
          : 0,
    }))
    .sort((a, b) => b.dollarsPerDm - a.dollarsPerDm || b.revenueCents - a.revenueCents)
    .slice(0, 10);

  const totalDmsSent = rankedFlows.reduce((s, f) => s + f.dmsSent, 0);
  const totalClicks = rankedFlows.reduce((s, f) => s + f.clicks, 0);
  const totalConversions = rankedFlows.reduce((s, f) => s + f.conversions, 0);
  const totalRevenueCents = rankedFlows.reduce((s, f) => s + f.revenueCents, 0);
  const totalRevenueDollars = Math.round(totalRevenueCents) / 100;
  const overallDollarsPerDm =
    totalDmsSent > 0
      ? Math.round((totalRevenueDollars / totalDmsSent) * 100) / 100
      : 0;

  const totalOptOuts = input.contacts.filter(
    (c) => !c.subscribed || c.tags.includes("opted-out")
  ).length;
  const overallOptOutRate =
    input.contacts.length > 0
      ? Math.round((totalOptOuts / input.contacts.length) * 1000) / 10
      : 0;

  // Build concrete recommendations
  const recommendations: LearningRecommendation[] = [];

  for (const fm of rankedFlows) {
    if (fm.optOutRate > 3) {
      recommendations.push({
        type: "safety_recalibration",
        priority: "high",
        flowId: fm.flowId,
        message: `Flow "${fm.name}" has a ${fm.optOutRate}% opt-out rate (> 3% threshold). Soften opener copy and widen anti-ban jitter.`,
        suggestedAction:
          "Call optimize_flow with softer warm opener copy and autoCalibrateSafety: true.",
      });
    }
  }

  if (
    overallOptOutRate > 3 &&
    !recommendations.some((r) => r.type === "safety_recalibration")
  ) {
    recommendations.push({
      type: "safety_recalibration",
      priority: "high",
      message: `Workspace opt-out rate is ${overallOptOutRate}% (> 3%). Tighten hourly DM velocity cap and increase humanized jitter.`,
      suggestedAction:
        "Call set_safety_policy or optimize_flow with autoCalibrateSafety: true.",
    });
  }

  const winner = rankedFlows[0];
  if (winner && winner.dollarsPerDm > 0 && rankedFlows.length > 1) {
    const laggards = rankedFlows
      .slice(1)
      .filter((f) => f.dmsSent >= 5 && f.dollarsPerDm < winner.dollarsPerDm * 0.5);
    for (const lag of laggards.slice(0, 2)) {
      recommendations.push({
        type: "propagate_winner",
        priority: "medium",
        flowId: lag.flowId,
        message: `Flow "${winner.name}" earns $${winner.dollarsPerDm}/DM vs $${lag.dollarsPerDm}/DM on "${lag.name}". Propagate the winning opener style.`,
        suggestedAction: `Call optimize_flow on "${lag.flowId}" with winning opener/public reply copy.`,
      });
    }
  }

  if (totalConversions > 0 && input.memories.length === 0) {
    recommendations.push({
      type: "save_memory",
      priority: "low",
      message: `You have ${totalConversions} paid conversion(s) but 0 saved playbook memories. Record winning 1:1 replies so AI drafts compound over time.`,
      suggestedAction: "Call save_playbook_win with your best converting 1:1 reply.",
    });
  }

  const sortedMemories = [...input.memories].sort(
    (a, b) => b.revenueCents - a.revenueCents || b.conversions - a.conversions
  );

  return {
    summary: {
      totalFlows: input.flows.length,
      totalDmsSent,
      totalClicks,
      totalConversions,
      totalRevenueDollars,
      overallDollarsPerDm,
      overallOptOutRate,
      playbookMemoryCount: input.memories.length,
    },
    rankedFlows,
    topTopics,
    playbookMemories: sortedMemories,
    recommendations,
  };
}

export interface FlowOptimizationPatch {
  openerMessage?: string;
  deliveryMessage?: string;
  publicReplies?: string[];
}

export function applyFlowOptimization(
  nodes: FlowNode[],
  patch: FlowOptimizationPatch
): { nodes: FlowNode[]; changes: string[] } {
  const changes: string[] = [];

  const msgNodes = nodes.filter((n) => n.type === "message");
  const openerNode =
    msgNodes.find((n) =>
      ((n.data as MessageNodeData).buttons || []).some(
        (b) => b.type === "quick_reply"
      )
    ) ?? null;
  const deliveryNode =
    msgNodes.find(
      (n) =>
        n.id !== openerNode?.id &&
        ((n.data as MessageNodeData).buttons || []).some((b) => b.type === "url")
    ) ??
    msgNodes.find((n) => n.id !== openerNode?.id) ??
    msgNodes[0] ??
    null;

  const cleanedReplies = Array.isArray(patch.publicReplies)
    ? patch.publicReplies.map((r) => r.trim()).filter(Boolean)
    : [];

  const nextNodes = nodes.map((node) => {
    if (node.type === "trigger" && cleanedReplies.length > 0) {
      const trig = node.data as TriggerNodeData;
      changes.push(
        `Updated ${cleanedReplies.length} rotating public replies on trigger "${trig.label || node.id}"`
      );
      return {
        ...node,
        data: {
          ...trig,
          publicReplies: cleanedReplies,
          publicReply: cleanedReplies[0],
        },
      };
    }

    if (
      patch.openerMessage?.trim() &&
      openerNode &&
      node.id === openerNode.id
    ) {
      const msg = node.data as MessageNodeData;
      changes.push(`Updated warm opener copy on "${msg.label || node.id}"`);
      return {
        ...node,
        data: {
          ...msg,
          text: patch.openerMessage.trim(),
        },
      };
    }

    if (
      patch.deliveryMessage?.trim() &&
      deliveryNode &&
      node.id === deliveryNode.id
    ) {
      const msg = node.data as MessageNodeData;
      changes.push(`Updated delivery DM copy on "${msg.label || node.id}"`);
      return {
        ...node,
        data: {
          ...msg,
          text: patch.deliveryMessage.trim(),
        },
      };
    }

    // If openerMessage was requested on a 1-step flow without a quick_reply opener, update the primary delivery node
    if (
      patch.openerMessage?.trim() &&
      !openerNode &&
      deliveryNode &&
      node.id === deliveryNode.id &&
      !patch.deliveryMessage?.trim()
    ) {
      const msg = node.data as MessageNodeData;
      changes.push(`Updated primary DM copy on "${msg.label || node.id}"`);
      return {
        ...node,
        data: {
          ...msg,
          text: patch.openerMessage.trim(),
        },
      };
    }

    return node;
  });

  return { nodes: nextNodes, changes };
}

export function formatPlaybookContext(
  memories: PlaybookMemoryRecord[],
  signals: string[] = []
): string {
  if (!memories || memories.length === 0) return "";

  const signalSet = new Set(signals.map((s) => s.toLowerCase().trim()));
  const ranked = [...memories]
    .map((m) => {
      const matched = signalSet.has(m.signal.toLowerCase().trim()) ? 1 : 0;
      const score = matched * 1_000_000 + (m.revenueCents || 0) + (m.conversions || 0) * 500;
      return { memory: m, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const lines = ranked.map(({ memory }) => {
    const revStr =
      memory.revenueCents > 0
        ? ` ($${(memory.revenueCents / 100).toFixed(2)}, ${memory.conversions} conv)`
        : ` (${memory.conversions} conv)`;
    return `- [${memory.signal}] ${memory.pattern}${revStr}: "${memory.winningReply}"`;
  });

  return `Proven high-converting 1:1 reply patterns from Playbook Memory:\n${lines.join("\n")}`;
}
