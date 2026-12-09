import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  evaluateCondition,
  interpolate,
  isOptOutMessage,
  levenshtein,
  matchesTrigger,
  pickPublicReply,
  resolveSpintax,
  verifyMetaHmac,
  verifyTikTokHmac,
} from "../src/lib/rules.ts";
import type { ContactRecord, TriggerNodeData } from "../src/lib/types.ts";

const sampleContact: ContactRecord = {
  id: "c-1",
  firstName: "Sarah",
  lastName: "Chen",
  username: "@sarah.creates",
  avatarColor: "from-zinc-800 to-zinc-900",
  channel: "instagram",
  tags: ["vip", "ig-commenter"],
  customFields: { plan: "pro", source: "reel_comment" },
  subscribed: true,
  lastActiveAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
};

test("interpolate replaces first_name, last_name, username, and custom fields", () => {
  const out = interpolate(
    "Hey {{first_name}} {{last_name}} ({{username}}) on {{custom.plan}}!",
    sampleContact
  );
  assert.equal(out, "Hey Sarah Chen (@sarah.creates) on pro!");
});

test("resolveSpintax randomizes single-brace variants while keeping {{variables}} intact", () => {
  const out = interpolate(
    "{Hey|Hi|Yo} {{first_name}}! {Sent it|Dropped the link}",
    sampleContact
  );
  assert.ok(/^(Hey|Hi|Yo) Sarah! (Sent it|Dropped the link)$/.test(out), out);
  assert.equal(resolveSpintax("No spintax {{first_name}}"), "No spintax {{first_name}}");
});

test("isOptOutMessage detects hard stop/unsubscribe phrases without false positives", () => {
  assert.equal(isOptOutMessage("STOP"), true);
  assert.equal(isOptOutMessage("unsubscribe!"), true);
  assert.equal(isOptOutMessage("Stop messaging me"), true);
  assert.equal(isOptOutMessage("don't dm me"), true);
  assert.equal(isOptOutMessage("Can you send me the link?"), false);
  assert.equal(isOptOutMessage("I can't stop using this app!"), false);
});

test("levenshtein computes single-character typos accurately", () => {
  assert.equal(levenshtein("guide", "gude"), 1);
  assert.equal(levenshtein("guide", "guid"), 1);
  assert.equal(levenshtein("link", "lnk"), 1);
  assert.ok(levenshtein("guide", "hello") >= 3);
});

test("matchesTrigger supports contains, exact, any, and typo-tolerant fuzzy matching", () => {
  const trigger: TriggerNodeData = {
    label: "IG Comment",
    triggerType: "ig_comment",
    keywords: ["GUIDE", "LINK"],
    matchMode: "contains",
    fuzzyMatch: true,
  };

  assert.deepEqual(matchesTrigger(trigger, "ig_comment", "send me the GUIDE!"), {
    matched: true,
  });
  assert.deepEqual(matchesTrigger(trigger, "ig_comment", "can i get the gude?"), {
    matched: true,
    viaFuzzy: true,
  });
  assert.deepEqual(matchesTrigger(trigger, "dm_keyword", "GUIDE"), {
    matched: false,
  });
  assert.deepEqual(matchesTrigger(trigger, "ig_comment", "awesome video!"), {
    matched: false,
  });

  const strictTrigger: TriggerNodeData = {
    ...trigger,
    fuzzyMatch: false,
  };
  assert.deepEqual(matchesTrigger(strictTrigger, "ig_comment", "gude"), {
    matched: false,
  });
});

test("pickPublicReply rotates among publicReplies and interpolates variables", () => {
  const trigger: TriggerNodeData = {
    label: "IG Comment",
    triggerType: "ig_comment",
    keywords: ["GUIDE"],
    matchMode: "contains",
    publicReplies: ["Sent {{first_name}}!", "Check DMs {{username}}!"],
  };
  const reply = pickPublicReply(trigger, sampleContact);
  assert.ok(
    reply === "Sent Sarah!" || reply === "Check DMs @sarah.creates!",
    `Unexpected reply: ${reply}`
  );
});

test("evaluateCondition checks tags, custom fields, and last message", () => {
  assert.equal(
    evaluateCondition(
      { label: "VIP", field: "tag", operator: "has", value: "vip" },
      sampleContact,
      ""
    ),
    true
  );
  assert.equal(
    evaluateCondition(
      { label: "Not VIP", field: "tag", operator: "not_has", value: "vip" },
      sampleContact,
      ""
    ),
    false
  );
  assert.equal(
    evaluateCondition(
      {
        label: "Pro Plan",
        field: "custom_field",
        key: "plan",
        operator: "equals",
        value: "pro",
      },
      sampleContact,
      ""
    ),
    true
  );
  assert.equal(
    evaluateCondition(
      {
        label: "Contains pricing",
        field: "last_message",
        operator: "contains",
        value: "pricing",
      },
      sampleContact,
      "What is your PRICING?"
    ),
    true
  );
});

test("verifyMetaHmac validates X-Hub-Signature-256 properly", () => {
  const body = JSON.stringify({ object: "instagram" });
  const secret = "test-app-secret";
  const sig =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

  assert.equal(verifyMetaHmac(body, sig, secret), true);
  assert.equal(verifyMetaHmac(body, "sha256=deadbeef", secret), false);
  assert.equal(verifyMetaHmac(body, null, secret), false);
  assert.equal(verifyMetaHmac(body, null, ""), true);
});

test("verifyTikTokHmac validates tiktok-signature properly", () => {
  const body = JSON.stringify({ event: "comment.create" });
  const secret = "tt-secret";
  const ts = "1733450000";
  const hash = crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${body}`, "utf8")
    .digest("hex");

  assert.equal(verifyTikTokHmac(body, `t=${ts},s=${hash}`, secret), true);
  assert.equal(verifyTikTokHmac(body, `t=${ts},s=badhash`, secret), false);
  assert.equal(verifyTikTokHmac(body, null, secret), false);
});

test("matchesTrigger enforces post-specific postId scoping and blocks upcoming posts", () => {
  const specificTrigger: TriggerNodeData = {
    label: "Specific Reel",
    triggerType: "ig_comment",
    keywords: ["START"],
    matchMode: "contains",
    postId: "reel_123",
  };

  assert.deepEqual(
    matchesTrigger(specificTrigger, "ig_comment", "START", "reel_123"),
    { matched: true, exactPostMatch: true }
  );
  assert.deepEqual(
    matchesTrigger(specificTrigger, "ig_comment", "START", "reel_999"),
    { matched: false }
  );
  assert.deepEqual(
    matchesTrigger(specificTrigger, "ig_comment", "START"),
    { matched: false }
  );

  const upcomingTrigger: TriggerNodeData = {
    label: "Upcoming Reel",
    triggerType: "ig_comment",
    keywords: ["START"],
    matchMode: "contains",
    postId: "any",
    postContext: { status: "upcoming", topic: "New Reel" },
  };

  // Upcoming post must not hijack live comments on an unrelated post
  assert.deepEqual(
    matchesTrigger(upcomingTrigger, "ig_comment", "START", "reel_live_1"),
    { matched: false }
  );

  // Exclude keywords block spam/negative comments even on matchMode: "any"
  const anyWithExclude: TriggerNodeData = {
    label: "Any Comment",
    triggerType: "ig_comment",
    keywords: [],
    excludeKeywords: ["scam", "spam"],
    matchMode: "any",
  };
  assert.deepEqual(matchesTrigger(anyWithExclude, "ig_comment", "love this!"), {
    matched: true,
  });
  assert.deepEqual(matchesTrigger(anyWithExclude, "ig_comment", "looks like a scam"), {
    matched: false,
  });

  // clicked_link condition for non-clicker follow-up nudges
  assert.equal(
    evaluateCondition(
      { label: "Clicked?", field: "clicked_link", operator: "not_has", value: "" },
      sampleContact,
      "",
      { clickedLink: false }
    ),
    true
  );
  assert.equal(
    evaluateCondition(
      { label: "Clicked?", field: "clicked_link", operator: "not_has", value: "" },
      sampleContact,
      "",
      { clickedLink: true }
    ),
    false
  );
});
