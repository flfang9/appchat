import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyMessageSignals,
  computeMetaWindow,
  summarizeInboxIntelligence,
} from "../src/lib/intelligence-rules.ts";

test("computeMetaWindow calculates open, urgent (<4h), and expired 24h windows", () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0);

  const fresh = computeMetaWindow(new Date(now - 2 * 3600000).toISOString(), now);
  assert.equal(fresh.windowOpen, true);
  assert.equal(fresh.hoursRemaining, 22);
  assert.equal(fresh.urgent, false);

  const urgent = computeMetaWindow(new Date(now - 21.5 * 3600000).toISOString(), now);
  assert.equal(urgent.windowOpen, true);
  assert.equal(urgent.hoursRemaining, 2.5);
  assert.equal(urgent.urgent, true);

  const expired = computeMetaWindow(new Date(now - 25 * 3600000).toISOString(), now);
  assert.equal(expired.windowOpen, false);
  assert.equal(expired.hoursRemaining, 0);
  assert.equal(expired.urgent, false);
});

test("classifyMessageSignals detects buying intent, pricing, Android, bugs, and churn", () => {
  assert.ok(
    classifyMessageSignals("Is there an Android version on Google Play?").includes(
      "android_request"
    )
  );
  assert.ok(
    classifyMessageSignals("How much does Pro cost? Any discount code?").includes(
      "pricing"
    )
  );
  assert.ok(
    classifyMessageSignals("App keeps crashing after login, help!").includes(
      "bug_report"
    )
  );
  assert.ok(
    classifyMessageSignals("Can I cancel and get a refund?").includes(
      "churn_or_cancel"
    )
  );
  assert.ok(
    classifyMessageSignals("Send me the App Store link, I want to subscribe!").includes(
      "buying_intent"
    )
  );
});

test("summarizeInboxIntelligence ranks signals, urgent windows, and high-LTV waiting threads", () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0);
  const report = summarizeInboxIntelligence([
    {
      contactId: "c1",
      name: "Alex",
      username: "@alex",
      channel: "instagram",
      tags: ["paid-subscriber"],
      ltvUsd: 49.99,
      needsReply: true,
      window: computeMetaWindow(new Date(now - 22 * 3600000).toISOString(), now),
      lastMessageText: "App is crashing when I sync",
      lastMessageAt: new Date(now - 22 * 3600000).toISOString(),
      userMessages: ["App is crashing when I sync"],
    },
    {
      contactId: "c2",
      name: "Sam",
      username: "@sam",
      channel: "instagram",
      tags: ["lead"],
      ltvUsd: 0,
      needsReply: false,
      window: computeMetaWindow(new Date(now - 3 * 3600000).toISOString(), now),
      lastMessageText: "Do you have Android?",
      lastMessageAt: new Date(now - 3 * 3600000).toISOString(),
      userMessages: ["Do you have Android?"],
    },
  ]);

  assert.equal(report.summary.totalConversations, 2);
  assert.equal(report.summary.needsReply, 1);
  assert.equal(report.summary.urgentWindows, 1);
  assert.equal(report.urgentThreads.length, 1);
  assert.equal(report.highValueWaiting.length, 1);
  assert.equal(report.highValueWaiting[0].ltvUsd, 49.99);
  assert.ok(report.topSignals.some((s) => s.signal === "bug_report"));
  assert.ok(report.topSignals.some((s) => s.signal === "android_request"));
});
