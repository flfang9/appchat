import assert from "node:assert/strict";
import test from "node:test";
import {
  applyFlowOptimization,
  computeFlowLearningMetrics,
  formatPlaybookContext,
  type PlaybookMemoryRecord,
} from "../src/lib/learning.ts";
import { buildPostAutomationGraph } from "../src/lib/post-automation.ts";
import type {
  FlowRecord,
  MessageNodeData,
  TriggerNodeData,
} from "../src/lib/types.ts";

test("computeFlowLearningMetrics ranks flows by $/DM and emits safety recalibration when opt-out > 3%", () => {
  const winGraph = buildPostAutomationGraph({
    topic: "Daily focus timer",
    hook: "How I reclaimed 2 hours/day",
    keyword: "FOCUS",
    postId: "post_1",
  });
  const lagGraph = buildPostAutomationGraph({
    topic: "Generic newsletter",
    keyword: "NEWS",
    postId: "post_2",
  });

  const now = new Date().toISOString();
  const flows: FlowRecord[] = [
    {
      id: "flow-lag",
      name: lagGraph.name,
      description: lagGraph.description,
      channel: "instagram",
      status: "active",
      nodes: lagGraph.nodes,
      edges: lagGraph.edges,
      triggerCount: 10,
      completedCount: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "flow-win",
      name: winGraph.name,
      description: winGraph.description,
      channel: "instagram",
      status: "active",
      nodes: winGraph.nodes,
      edges: winGraph.edges,
      triggerCount: 10,
      completedCount: 10,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const runs = [
    ...Array.from({ length: 10 }, (_, i) => ({
      flowId: "flow-win",
      contactId: `c-win-${i}`,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      flowId: "flow-lag",
      contactId: `c-lag-${i}`,
    })),
  ];

  const contacts = [
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `c-win-${i}`,
      subscribed: true,
      tags: [],
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `c-lag-${i}`,
      subscribed: i >= 2, // 2 of 10 opted out => 20% opt-out rate
      tags: i < 2 ? ["opted-out"] : [],
    })),
  ];

  const report = computeFlowLearningMetrics({
    flows,
    runs,
    smartLinks: [
      { flowId: "flow-win", clicks: 6 },
      { flowId: "flow-lag", clicks: 1 },
    ],
    contacts,
    events: [
      { flowId: "flow-win", eventType: "purchase", revenueCents: 4999 },
      { flowId: "flow-win", eventType: "purchase", revenueCents: 4999 },
    ],
    memories: [],
  });

  assert.equal(report.rankedFlows[0].flowId, "flow-win");
  assert.equal(report.rankedFlows[0].dollarsPerDm, 10);
  assert.equal(report.rankedFlows[0].ctr, 60);
  assert.equal(report.rankedFlows[1].flowId, "flow-lag");
  assert.equal(report.rankedFlows[1].optOutRate, 20);
  assert.equal(report.topTopics[0]?.topic, "Daily focus timer");
  assert.ok(
    report.recommendations.some(
      (r) => r.type === "safety_recalibration" && r.flowId === "flow-lag"
    )
  );
  assert.ok(
    report.recommendations.some(
      (r) => r.type === "propagate_winner" && r.flowId === "flow-lag"
    )
  );
});

test("applyFlowOptimization updates warm opener & public replies while preserving postContext and buttons", () => {
  const graph = buildPostAutomationGraph({
    topic: "Morning workout routine",
    hook: "3 exercises in 10 minutes",
    keyword: "FIT",
    iosUrl: "https://apps.apple.com/app/id999",
    warmOpener: true,
  });

  const { nodes: optimized, changes } = applyFlowOptimization(graph.nodes, {
    openerMessage: "{Hey|Hi} {{first_name}}! Want the 10-min routine link?",
    deliveryMessage: "Here it is, {{first_name}} — enjoy!",
    publicReplies: ["Sent to your DMs!", "Check your inbox ✨"],
  });

  assert.equal(changes.length, 3);
  const trig = optimized.find((n) => n.type === "trigger");
  const trigData = trig?.data as TriggerNodeData & {
    postContext?: { topic?: string; hook?: string };
  };
  assert.deepEqual(trigData.publicReplies, [
    "Sent to your DMs!",
    "Check your inbox ✨",
  ]);
  assert.equal(trigData.postContext?.topic, "Morning workout routine");
  assert.equal(trigData.postContext?.hook, "3 exercises in 10 minutes");

  const opener = optimized[1].data as MessageNodeData;
  const deliver = optimized[2].data as MessageNodeData;
  assert.equal(
    opener.text,
    "{Hey|Hi} {{first_name}}! Want the 10-min routine link?"
  );
  assert.equal(opener.buttons[0]?.type, "quick_reply");
  assert.equal(deliver.text, "Here it is, {{first_name}} — enjoy!");
  assert.equal(deliver.buttons[0]?.url, "https://apps.apple.com/app/id999");
});

test("formatPlaybookContext prioritizes signal-matched and higher-revenue wins", () => {
  const now = new Date().toISOString();
  const memories: PlaybookMemoryRecord[] = [
    {
      id: "m1",
      signal: "support_help",
      pattern: "Quick troubleshooting reply",
      winningReply: "Try restarting the app — that usually clears it!",
      revenueCents: 10000,
      conversions: 2,
      uses: 3,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "m2",
      signal: "pricing",
      pattern: "Annual discount framing",
      winningReply: "Annual works out to $2.99/mo with a 7-day free trial!",
      revenueCents: 4999,
      conversions: 1,
      uses: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "m3",
      signal: "pricing",
      pattern: "Free trial first",
      winningReply: "You can try everything free for 7 days first — zero risk.",
      revenueCents: 12000,
      conversions: 3,
      uses: 4,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const formatted = formatPlaybookContext(memories, ["pricing"]);
  const lines = formatted.split("\n");
  assert.ok(lines[0].includes("Playbook Memory"));
  // Highest-revenue matching signal ("pricing", $120) must be first
  assert.ok(lines[1].includes("Free trial first"));
  assert.ok(lines[2].includes("Annual discount framing"));
  assert.ok(lines[3].includes("Quick troubleshooting reply"));
});
