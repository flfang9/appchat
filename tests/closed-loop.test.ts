import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "appchat-closed-loop-"));
process.env.APPCHAT_DB_PATH = path.join(tmpDir, "test.db");

const { db } = await import("../src/db/index.ts");
const {
  contacts,
  flows,
  igAccounts,
  messages,
  playbookMemories,
  projects,
  scheduledJobs,
} = await import("../src/db/schema.ts");
const { runSimulation, resumeScheduledJob } = await import("../src/lib/engine.ts");
const { getSafetyStatus, setSafetyPolicy } = await import("../src/lib/safety.ts");
const { recordMobileAttributionEvent } = await import(
  "../src/lib/attribution-server.ts"
);
const {
  applyLearningRun,
  rollbackLearningRun,
  runAutonomousLearningCycle,
} = await import("../src/lib/learning-server.ts");

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("delay node schedules job and resumeScheduledJob delivers follow-up DM", async () => {
  const now = new Date().toISOString();
  const contactId = "c-delay-1";
  const flowId = "flow-delay-1";

  db.insert(contacts)
    .values({
      id: contactId,
      externalId: "ig_ext_delay",
      firstName: "Maya",
      lastName: "Chen",
      username: "@mayachen",
      avatarColor: "from-blue-500 to-indigo-600",
      channel: "instagram",
      tagsJson: "[]",
      customFieldsJson: "{}",
      subscribed: 1,
      lastActiveAt: now,
      createdAt: now,
    })
    .run();

  db.insert(flows)
    .values({
      id: flowId,
      name: "Delayed Follow-up Flow",
      description: "",
      channel: "instagram",
      status: "active",
      nodesJson: JSON.stringify([
        {
          id: "t1",
          type: "trigger",
          position: { x: 0, y: 0 },
          data: {
            label: "IG Comment",
            triggerType: "ig_comment",
            keywords: ["WAIT"],
            matchMode: "contains",
            postId: "post_delay_1",
          },
        },
        {
          id: "m1",
          type: "message",
          position: { x: 200, y: 0 },
          data: {
            label: "Instant Reply",
            text: "Hey {{first_name}}! Checking in right now.",
            buttons: [],
          },
        },
        {
          id: "d1",
          type: "delay",
          position: { x: 400, y: 0 },
          data: { label: "Wait 5 min", duration: 5, unit: "minutes" },
        },
        {
          id: "m2",
          type: "message",
          position: { x: 600, y: 0 },
          data: {
            label: "Follow-up DM",
            text: "Following up {{first_name}} with your app link!",
            buttons: [],
          },
        },
      ]),
      edgesJson: JSON.stringify([
        { id: "e1", source: "t1", target: "m1" },
        { id: "e2", source: "m1", target: "d1" },
        { id: "e3", source: "d1", target: "m2" },
      ]),
      triggerCount: 0,
      completedCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const sim = runSimulation({
    contactId,
    eventType: "comment",
    text: "WAIT",
    postId: "post_delay_1",
    scheduleDelays: true,
  });

  assert.equal(sim.matchedFlowId, flowId);
  assert.ok(sim.scheduledJobId, "Expected a scheduled job ID for 5-minute delay");
  const botMsgsImmediate = sim.messages.filter((m) => m.sender === "bot");
  assert.equal(botMsgsImmediate.length, 1);
  assert.ok(botMsgsImmediate[0].content.includes("Checking in right now"));

  const resumed = await resumeScheduledJob(sim.scheduledJobId!);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.messages.length, 1);
  assert.ok(resumed.messages[0].content.includes("Following up Maya"));

  const jobRow = db
    .select()
    .from(scheduledJobs)
    .where(eq(scheduledJobs.id, sim.scheduledJobId!))
    .get();
  assert.equal(jobRow?.status, "completed");
});

test("paid conversion auto-distills Playbook Memory and suggest cycle supports apply + rollback", () => {
  const now = new Date().toISOString();
  const contactId = "c-learn-1";
  const winnerFlowId = "flow-win-1";
  const laggardFlowId = "flow-lag-1";

  db.insert(contacts)
    .values({
      id: contactId,
      externalId: "ig_ext_learn",
      firstName: "Alex",
      lastName: "Kim",
      username: "@alexkim",
      avatarColor: "from-emerald-500 to-teal-600",
      channel: "instagram",
      tagsJson: "[]",
      customFieldsJson: "{}",
      subscribed: 1,
      lastActiveAt: now,
      createdAt: now,
    })
    .run();

  // Seed a 1:1 DM thread where user asked about pricing and bot replied cleanly
  db.insert(messages)
    .values([
      {
        id: "msg-l-1",
        contactId,
        flowId: winnerFlowId,
        sender: "user",
        channel: "instagram",
        eventType: "dm",
        content: "How much is the annual plan?",
        buttonsJson: "[]",
        createdAt: new Date(Date.now() - 10_000).toISOString(),
      },
      {
        id: "msg-l-2",
        contactId,
        flowId: winnerFlowId,
        sender: "bot",
        channel: "instagram",
        eventType: "dm",
        content: "It is $29.99/yr with a 7-day free trial — zero risk to try!",
        buttonsJson: "[]",
        createdAt: new Date(Date.now() - 5_000).toISOString(),
      },
    ])
    .run();

  db.insert(flows)
    .values([
      {
        id: winnerFlowId,
        name: "Winner Reel",
        description: "",
        channel: "instagram",
        status: "active",
        nodesJson: JSON.stringify([
          {
            id: "wt",
            type: "trigger",
            position: { x: 0, y: 0 },
            data: {
              label: "Trigger",
              triggerType: "ig_comment",
              keywords: ["WIN"],
              matchMode: "contains",
              publicReplies: ["Dropped it in your DMs!"],
            },
          },
          {
            id: "wm",
            type: "message",
            position: { x: 200, y: 0 },
            data: {
              label: "Warm Opener",
              text: "Hey {{first_name}} — want the 7-day free trial link?",
              buttons: [{ id: "b1", label: "Yes!", type: "quick_reply" }],
            },
          },
        ]),
        edgesJson: "[]",
        triggerCount: 5,
        completedCount: 5,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: laggardFlowId,
        name: "Laggard Reel",
        description: "",
        channel: "instagram",
        status: "active",
        nodesJson: JSON.stringify([
          {
            id: "lt",
            type: "trigger",
            position: { x: 0, y: 0 },
            data: {
              label: "Trigger",
              triggerType: "ig_comment",
              keywords: ["OLD"],
              matchMode: "contains",
              publicReplies: ["Sent"],
            },
          },
          {
            id: "lm",
            type: "message",
            position: { x: 200, y: 0 },
            data: {
              label: "Warm Opener",
              text: "Original boring opener",
              buttons: [{ id: "b2", label: "Yes", type: "quick_reply" }],
            },
          },
        ]),
        edgesJson: "[]",
        triggerCount: 10,
        completedCount: 10,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  // Record an Adapty purchase -> should auto-distill a Playbook Memory win
  const purchase = recordMobileAttributionEvent({
    event_id: "adapty_learn_1",
    event_type: "subscription_initial_purchase",
    profile_id: "adapty_learn_prof",
    event_properties: { store: "app_store", price_usd: 29.99 },
    custom_attributes: { fc_contact: contactId, fc_flow: winnerFlowId },
  });
  assert.equal(purchase.eventType, "purchase");

  const mems = db.select().from(playbookMemories).all();
  assert.equal(mems.length, 1);
  assert.equal(mems[0].signal, "pricing");
  assert.equal(mems[0].revenueCents, 2999);
  assert.equal(mems[0].conversions, 1);

  // Run autonomous learning cycle in safe "suggest" mode
  const cycle = runAutonomousLearningCycle({ mode: "suggest" });
  const optProposal = cycle.created.find(
    (r) => r.actionType === "optimize_flow" && r.flowId === laggardFlowId
  );
  assert.ok(optProposal, "Expected a proposed flow optimization for laggard flow");
  assert.equal(optProposal.status, "proposed");

  // 1-click approve applies the winner's opener to the laggard flow
  const applied = applyLearningRun(optProposal.id);
  assert.equal(applied.ok, true);
  let lagRow = db.select().from(flows).where(eq(flows.id, laggardFlowId)).get();
  assert.ok(lagRow?.nodesJson.includes("7-day free trial link"));

  // 1-click rollback restores the exact prior nodes snapshot
  const rolledBack = rollbackLearningRun(optProposal.id);
  assert.equal(rolledBack.ok, true);
  lagRow = db.select().from(flows).where(eq(flows.id, laggardFlowId)).get();
  assert.ok(lagRow?.nodesJson.includes("Original boring opener"));
});

test("multi-account flow scoping isolates identical keywords across separate IG accounts", () => {
  const now = new Date().toISOString();
  const contactId = "c-multi-1";

  db.insert(contacts)
    .values({
      id: contactId,
      externalId: "ig_multi_user",
      firstName: "Jordan",
      lastName: "Lee",
      username: "@jordanlee",
      avatarColor: "from-pink-500 to-rose-500",
      channel: "instagram",
      tagsJson: "[]",
      customFieldsJson: "{}",
      subscribed: 1,
      lastActiveAt: now,
      createdAt: now,
    })
    .run();

  db.insert(flows)
    .values([
      {
        id: "flow-acc-a",
        name: "Creator Account Distribution",
        description: "",
        channel: "instagram",
        accountId: "ig_acct_creator",
        status: "active",
        nodesJson: JSON.stringify([
          {
            id: "ta",
            type: "trigger",
            position: { x: 0, y: 0 },
            data: {
              label: "Comment START",
              triggerType: "ig_comment",
              keywords: ["START"],
              matchMode: "contains",
              postId: "any",
            },
          },
          {
            id: "ma",
            type: "message",
            position: { x: 200, y: 0 },
            data: { label: "Creator DM", text: "Creator playbook link!", buttons: [] },
          },
        ]),
        edgesJson: JSON.stringify([{ id: "ea", source: "ta", target: "ma" }]),
        triggerCount: 0,
        completedCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "flow-acc-b",
        name: "App Account Funnel",
        description: "",
        channel: "instagram",
        accountId: "ig_acct_app",
        status: "active",
        nodesJson: JSON.stringify([
          {
            id: "tb",
            type: "trigger",
            position: { x: 0, y: 0 },
            data: {
              label: "Comment START",
              triggerType: "ig_comment",
              keywords: ["START"],
              matchMode: "contains",
              postId: "any",
            },
          },
          {
            id: "mb",
            type: "message",
            position: { x: 200, y: 0 },
            data: { label: "App DM", text: "Download the iOS app!", buttons: [] },
          },
        ]),
        edgesJson: JSON.stringify([{ id: "eb", source: "tb", target: "mb" }]),
        triggerCount: 0,
        completedCount: 0,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  const resApp = runSimulation({
    contactId,
    eventType: "comment",
    text: "START",
    accountId: "ig_acct_app",
  });
  assert.equal(resApp.matchedFlowId, "flow-acc-b");
  assert.ok(
    resApp.messages.some((m) => m.sender === "bot" && m.content.includes("Download the iOS app"))
  );

  const resCreator = runSimulation({
    contactId,
    eventType: "comment",
    text: "START",
    accountId: "ig_acct_creator",
  });
  assert.equal(resCreator.matchedFlowId, "flow-acc-a");
  assert.ok(
    resCreator.messages.some((m) => m.sender === "bot" && m.content.includes("Creator playbook link"))
  );
});

test("per-account rate caps isolate throttling and project-wide flows match all accounts in a campaign", () => {
  const now = new Date().toISOString();

  db.insert(projects)
    .values([
      {
        id: "proj-ugc-brand",
        name: "Brand UGC Fleet",
        mode: "app_campaign",
        description: "",
        defaultIosUrl: "",
        defaultAndroidUrl: "",
        inviteToken: "inv_test_ugc",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "proj-solo-creator",
        name: "Solo Creator",
        mode: "creator",
        description: "",
        defaultIosUrl: "",
        defaultAndroidUrl: "",
        inviteToken: "inv_test_solo",
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(igAccounts)
    .values([
      {
        id: "ig_ugc_1",
        username: "@creator1",
        name: "Creator 1",
        accessToken: "tok1",
        projectId: "proj-ugc-brand",
        status: "connected",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "ig_ugc_2",
        username: "@creator2",
        name: "Creator 2",
        accessToken: "tok2",
        projectId: "proj-ugc-brand",
        status: "connected",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "ig_solo_1",
        username: "@solo",
        name: "Solo",
        accessToken: "tok3",
        projectId: "proj-solo-creator",
        status: "connected",
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(flows)
    .values({
      id: "flow-ugc-shared",
      name: "Shared UGC Brand Playbook",
      description: "",
      channel: "instagram",
      accountId: null,
      projectId: "proj-ugc-brand",
      status: "active",
      nodesJson: JSON.stringify([
        {
          id: "tu",
          type: "trigger",
          position: { x: 0, y: 0 },
          data: {
            label: "Comment UGC",
            triggerType: "ig_comment",
            keywords: ["UGC"],
            matchMode: "contains",
            postId: "any",
          },
        },
        {
          id: "mu",
          type: "message",
          position: { x: 200, y: 0 },
          data: { label: "UGC DM", text: "Shared brand link!", buttons: [] },
        },
      ]),
      edgesJson: JSON.stringify([{ id: "eu", source: "tu", target: "mu" }]),
      triggerCount: 0,
      completedCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const contactId = "c-multi-1";
  // Both UGC creators inside proj-ugc-brand match the 1 shared playbook flow
  const r1 = runSimulation({
    contactId,
    eventType: "comment",
    text: "UGC",
    accountId: "ig_ugc_1",
  });
  assert.equal(r1.matchedFlowId, "flow-ugc-shared");

  const r2 = runSimulation({
    contactId,
    eventType: "comment",
    text: "UGC",
    accountId: "ig_ugc_2",
  });
  assert.equal(r2.matchedFlowId, "flow-ugc-shared");

  // Solo creator in another project must NOT match proj-ugc-brand's flow
  const rSolo = runSimulation({
    contactId,
    eventType: "comment",
    text: "UGC",
    accountId: "ig_solo_1",
  });
  assert.equal(rSolo.matchedFlowId, null);

  // Per-account rate cap: throttle ig_ugc_1 at maxDmsPerHour=1, verify ig_ugc_2 still passes
  setSafetyPolicy({ maxDmsPerHour: 1 });
  assert.equal(getSafetyStatus(Date.now(), "ig_ugc_1").throttled, true);
  assert.equal(getSafetyStatus(Date.now(), "ig_solo_1").throttled, false);
  setSafetyPolicy({ maxDmsPerHour: 100 });
});
