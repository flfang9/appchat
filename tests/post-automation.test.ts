import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPostAutomationGraph,
  extractKeywordFromPostContext,
} from "../src/lib/post-automation.ts";
import type {
  AiReplyNodeData,
  MessageNodeData,
  TriggerNodeData,
} from "../src/lib/types.ts";

test("extractKeywordFromPostContext parses quoted and unquoted CTAs and falls back to LINK", () => {
  assert.equal(
    extractKeywordFromPostContext(
      'I built a 5-min routine — comment "START" and I will DM it to you!'
    ),
    "START"
  );
  assert.equal(
    extractKeywordFromPostContext(
      "Want the exact roadmap? Drop MAP below and check your inbox."
    ),
    "MAP"
  );
  assert.equal(
    extractKeywordFromPostContext("Type GUIDE below to grab the checklist."),
    "GUIDE"
  );
  assert.equal(
    extractKeywordFromPostContext("Just sharing a quick behind-the-scenes update!"),
    "LINK"
  );
});

test("buildPostAutomationGraph defaults to upcoming when postId is omitted and binds live when provided", () => {
  const upcoming = buildPostAutomationGraph({
    caption: 'New Reel dropping tomorrow! Comment "BETA" to try our app.',
    hook: "Stop paying $45/mo for basic DM flows",
    appName: "FocusFlow",
    iosUrl: "https://apps.apple.com/app/id123456",
  });

  assert.equal(upcoming.postStatus, "upcoming");
  assert.equal(upcoming.postId, null);
  assert.equal(upcoming.keyword, "BETA");
  assert.equal(upcoming.preferredMode, "simple");
  assert.ok(upcoming.name.startsWith("[Upcoming] "));

  const upcomingTrigger = upcoming.nodes.find((n) => n.type === "trigger");
  assert.ok(upcomingTrigger);
  const trigData = upcomingTrigger.data as TriggerNodeData & {
    postId?: string;
    postContext?: { status: string; hook?: string; appName?: string };
  };
  assert.equal(trigData.postId, "any");
  assert.equal(trigData.postContext?.status, "upcoming");
  assert.equal(trigData.postContext?.hook, "Stop paying $45/mo for basic DM flows");
  assert.equal(trigData.postContext?.appName, "FocusFlow");

  const live = buildPostAutomationGraph({
    postId: "180123456789",
    postUrl: "https://instagram.com/reel/abc123",
    caption: "Drop LAUNCH below for early access!",
    iosUrl: "https://apps.apple.com/app/id123456",
  });

  assert.equal(live.postStatus, "live");
  assert.equal(live.postId, "180123456789");
  assert.equal(live.keyword, "LAUNCH");
  assert.ok(!live.name.startsWith("[Upcoming]"));

  const liveTrigger = live.nodes.find((n) => n.type === "trigger");
  const liveTrigData = liveTrigger?.data as TriggerNodeData & {
    postId?: string;
    postContext?: { status: string; postId?: string; postUrl?: string };
  };
  assert.equal(liveTrigData.postId, "180123456789");
  assert.equal(liveTrigData.postContext?.status, "live");
  assert.equal(liveTrigData.postContext?.postUrl, "https://instagram.com/reel/abc123");
});

test("buildPostAutomationGraph builds 2-step warm opener for app_download and multi-branch canvas for coaching_qualify", () => {
  const appFlow = buildPostAutomationGraph({
    topic: "5-minute daily habit tracker",
    keyword: "APP",
    goal: "app_download",
    iosUrl: "https://apps.apple.com/app/id123456",
    androidUrl: "https://play.google.com/store/apps/details?id=com.example",
    warmOpener: true,
  });

  assert.equal(appFlow.preferredMode, "simple");
  assert.equal(appFlow.nodes.length, 3);
  const opener = appFlow.nodes[1].data as MessageNodeData;
  const deliver = appFlow.nodes[2].data as MessageNodeData & { androidUrl?: string };
  assert.equal(opener.buttons[0]?.type, "quick_reply");
  assert.equal(deliver.buttons[0]?.type, "url");
  assert.equal(
    deliver.androidUrl,
    "https://play.google.com/store/apps/details?id=com.example"
  );

  const coachingFlow = buildPostAutomationGraph({
    topic: "90-day executive strength coaching",
    hook: "How busy founders drop 15 lbs without living in the gym",
    transcript: "If you want to apply for Q2 coaching, comment COACH below.",
    goal: "coaching_qualify",
    url: "https://example.com/book",
  });

  assert.equal(coachingFlow.preferredMode, "canvas");
  assert.equal(coachingFlow.keyword, "COACH");
  assert.ok(coachingFlow.nodes.some((n) => n.type === "condition"));
  assert.ok(coachingFlow.nodes.some((n) => n.type === "action"));
  const aiNode = coachingFlow.nodes.find((n) => n.type === "ai_reply");
  assert.ok(aiNode);
  const aiData = aiNode.data as AiReplyNodeData;
  assert.ok(aiData.systemPrompt.includes("90-day executive strength coaching"));
  assert.ok(aiData.systemPrompt.includes("How busy founders drop 15 lbs"));
});

test("buildPostAutomationGraph supports multi-keyword, custom copy, and word-boundary truncation", () => {
  const flow = buildPostAutomationGraph({
    topic: "Best marketing playbook advice from founders building mobile apps",
    keywords: ["MARKET", "MARKETING"],
    excludeKeywords: ["spam", "scam"],
    publicReplies: ["Sent the marketing playbook to your DMs!", "Check your inbox!"],
    openerText: "Hey {{first_name}} — want the marketing carousel notes?",
    deliverText: "Here are the full notes, {{first_name}}!",
    buttonLabel: "Open Playbook",
    url: "https://example.com/playbook",
    goal: "lead_magnet",
  });

  const trig = flow.nodes[0].data as TriggerNodeData;
  assert.deepEqual(trig.keywords, ["MARKET", "MARKETING"]);
  assert.deepEqual(trig.excludeKeywords, ["spam", "scam"]);
  assert.deepEqual(trig.publicReplies, [
    "Sent the marketing playbook to your DMs!",
    "Check your inbox!",
  ]);
  // Word-boundary truncation must never slice mid-word like "found…"
  assert.ok(!flow.name.includes("found…"), `Unexpected mid-word truncation: ${flow.name}`);

  const opener = flow.nodes[1].data as MessageNodeData;
  const deliver = flow.nodes[2].data as MessageNodeData;
  assert.equal(opener.text, "Hey {{first_name}} — want the marketing carousel notes?");
  assert.equal(deliver.text, "Here are the full notes, {{first_name}}!");
  assert.equal(deliver.buttons[0]?.label, "Open Playbook");
  assert.equal(deliver.buttons[0]?.url, "https://example.com/playbook");
});
