import crypto from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  attributionEvents,
  contacts,
  executionLogs,
  flows,
  messages,
  playbookMemories,
  smartLinks,
} from "@/db/schema";
import { serializeContact, serializeFlow, serializeMessage } from "@/lib/serializers";
import {
  buildAllThreadSummaries,
  classifyMessageSignals,
  computeMetaWindow,
  getInboxIntelligenceReport,
} from "@/lib/intelligence";
import { resolvePublicBaseUrl } from "@/lib/attribution";
import {
  listInstagramRecentMedia,
  resolveInstagramCredentials,
  resolveInstagramMediaIdFromUrl,
  sendInstagramDM,
} from "@/lib/instagram";
import { getTikTokConfig, sendTikTokDM } from "@/lib/tiktok";
import { runSimulation } from "@/lib/engine";
import {
  getSafetyPolicy,
  getSafetyStatus,
  pauseContactAutomation,
  resumeContactAutomation,
  setSafetyPolicy,
} from "@/lib/safety";
import { generateDynamicAiReply } from "@/lib/ai-reply";
import {
  buildPostAutomationGraph,
  type PostAutomationGoal,
  type PostAutomationStatus,
  type PostAutomationTone,
  type PostContext,
} from "@/lib/post-automation";
import {
  applyFlowOptimization,
  computeFlowLearningMetrics,
  formatPlaybookContext,
} from "@/lib/learning";
import {
  applyLearningRun,
  dismissLearningRun,
  rollbackLearningRun,
  runAutonomousLearningCycle,
} from "@/lib/learning-server";
import { interpolate } from "@/lib/rules";

const MCP_TOOLS = [
  // ── 1:1 Messaging Intelligence Tools ─────────────────────────────────────
  {
    name: "list_conversations",
    description:
      "List 1:1 DM conversations with unread/needs-reply status, Meta 24-hour window countdown, detected buyer/support signals, LTV, tags, and last message preview.",
    inputSchema: {
      type: "object",
      properties: {
        needsReply: {
          type: "boolean",
          description: "If true, only return conversations where the last message was from the user",
        },
        windowOpenOnly: {
          type: "boolean",
          description: "If true, only return contacts inside an active 24h Meta reply window",
        },
        tag: { type: "string", description: "Optional tag filter (e.g. paid-subscriber, vip)" },
        channel: { type: "string", enum: ["instagram", "tiktok"] },
        limit: { type: "number", description: "Max conversations to return (default 25)" },
      },
    },
  },
  {
    name: "get_thread",
    description:
      "Get the complete 1:1 conversation history, CRM profile, custom memory fields, detected signals, Meta 24h window status, and attributed mobile app revenue/events for a single contact.",
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string", description: "Contact ID" },
        username: {
          type: "string",
          description: 'Contact handle (e.g. "@alex" or "alex") if contactId is unknown',
        },
      },
    },
  },
  {
    name: "search_messages",
    description:
      'Full-text search across all 1:1 DMs and comments (e.g. find everyone asking about "android", "price", "bug", or "cancel").',
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term or phrase" },
        sender: {
          type: "string",
          enum: ["user", "bot", "agent"],
          description: "Optional sender filter",
        },
        channel: { type: "string", enum: ["instagram", "tiktok"] },
        limit: { type: "number", description: "Max matching messages (default 30)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_conversation_insights",
    description:
      "Analyze all 1:1 DM conversations to surface top recurring topics/objections (pricing, bugs, Android requests, feature requests, churn risk, buying intent), expiring 24h Meta windows, and high-LTV leads waiting for a reply.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "send_dm",
    description:
      "Send a 1:1 DM to a contact. Optionally attach a tracked URL button (auto-minted into a per-contact /l/[code] attribution link). Delivers live via Instagram API if connected and persists to SQLite.",
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string", description: "Target contact ID" },
        username: {
          type: "string",
          description: "Target @username (alternative to contactId)",
        },
        text: { type: "string", description: "1:1 message text to send" },
        buttonLabel: {
          type: "string",
          description: "Optional CTA button label (e.g. Download on App Store)",
        },
        buttonUrl: {
          type: "string",
          description: "Optional URL for the CTA button (auto-wrapped in a tracked /l/[code] link)",
        },
        force: {
          type: "boolean",
          description: "Send even if the 24h Meta window appears closed (default false)",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "update_contact",
    description:
      "Update 1:1 agent memory on a contact: add/remove tags (e.g. high-intent, bug-report, android-waitlist) and merge structured custom fields (e.g. intent, objection, summary, draft_reply, next_step).",
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string", description: "Contact ID" },
        username: { type: "string", description: "Alternative @username lookup" },
        addTags: {
          type: "array",
          items: { type: "string" },
          description: "Tags to add to the contact",
        },
        removeTags: {
          type: "array",
          items: { type: "string" },
          description: "Tags to remove from the contact",
        },
        customFields: {
          type: "object",
          description: "Key-value memory fields to merge onto the contact",
        },
      },
    },
  },

  {
    name: "draft_reply",
    description:
      "Generate a context-aware dynamic 1:1 reply for a contact based on their recent DM history, CRM tags, and memory (uses BYOK OpenAI/Anthropic if configured, or Spintax fallback). Optionally saves the draft onto the contact.",
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string" },
        username: { type: "string" },
        systemPrompt: { type: "string", description: "Optional custom persona/instructions" },
        tone: { type: "string", description: 'Optional tone, e.g. "casual founder", "concise support"' },
        saveDraft: { type: "boolean", description: "Save draft to contact customFields.draft_reply" },
      },
    },
  },
  {
    name: "get_safety_status",
    description:
      "Inspect anti-ban account safety health: hourly & daily DM velocity vs caps, throttled state, opted-out contacts, paused 1:1 takeover threads, and humanized jitter settings.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "set_safety_policy",
    description:
      "Update anti-ban safety guardrails (maxDmsPerHour, maxDmsPerDay, jitterMinSec, jitterMaxSec, autoPauseOnHumanReplyHours, requireWarmOpener).",
    inputSchema: {
      type: "object",
      properties: {
        maxDmsPerHour: { type: "number" },
        maxDmsPerDay: { type: "number" },
        jitterMinSec: { type: "number" },
        jitterMaxSec: { type: "number" },
        autoPauseOnHumanReplyHours: { type: "number" },
        requireWarmOpener: { type: "boolean" },
      },
    },
  },
  {
    name: "pause_contact_automation",
    description:
      "Pause or resume static keyword flows for a specific contact so an agent or human can handle the 1:1 thread cleanly without bot interruptions.",
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string" },
        username: { type: "string" },
        paused: { type: "boolean", description: "true to pause bots, false to resume" },
        hours: { type: "number", description: "Optional pause duration in hours" },
        permanent: { type: "boolean", description: "Pause indefinitely until resumed" },
        reason: { type: "string", description: "Reason for takeover/pause" },
      },
      required: ["paused"],
    },
  },

  // ── Campaign, Automation & Mobile Revenue Attribution Tools ──────────────
  {
    name: "list_flows",
    description:
      "List all Instagram & TikTok automation flows with status, trigger keywords, and execution counts.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["active", "draft"] },
      },
    },
  },
  {
    name: "create_campaign",
    description:
      "Create and activate an Instagram or TikTok Comment-to-DM campaign with 3 anti-spam rotating public replies, typo-tolerant fuzzy matching, 24h cooldown, and a tracked OS-aware smart app link.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: {
          type: "string",
          description: 'Trigger keyword, e.g. "MAP", "GUIDE", or "APP"',
        },
        url: {
          type: "string",
          description: "App Store, Play Store, or Web-to-App funnel URL",
        },
        iosUrl: {
          type: "string",
          description: "Optional iOS App Store URL (defaults to url)",
        },
        androidUrl: {
          type: "string",
          description: "Optional Google Play Store URL for Android users",
        },
        name: { type: "string", description: "Optional campaign name" },
        channel: {
          type: "string",
          enum: ["instagram", "tiktok"],
          description: "Target channel (defaults to instagram)",
        },
        postId: {
          type: "string",
          description: "Optional Instagram media_id or TikTok video_id",
        },
        postContext: {
          type: "object",
          description:
            "Optional post context ({ status, postId, postUrl, topic, hook, caption, transcript, goal, appName }) stored on the trigger node for AI replies",
        },
        dmText: {
          type: "string",
          description: "Optional custom DM copy (supports {{first_name}} and {Spintax|Variants})",
        },
        warmOpener: {
          type: "boolean",
          description:
            "Anti-spam 2-step funnel: send a linkless quick-reply opener first, then drop the tracked URL only after they tap (defaults to safety policy)",
        },
        activate: {
          type: "boolean",
          description: "Set flow status to active immediately (default true)",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "build_post_automation",
    description:
      'Build a complete, context-aware DM automation from an upcoming ("coming up next") or live video/post. Auto-extracts the trigger keyword from caption/transcript if omitted, tailors rotating public replies and warm opener copy to the video hook/topic, stores postContext for 1:1 AI replies, and mints a tracked /l/[code] link.',
    inputSchema: {
      type: "object",
      properties: {
        postStatus: {
          type: "string",
          enum: ["upcoming", "live"],
          description:
            'Defaults to "upcoming" when postId is omitted, or "live" when postId is provided',
        },
        postId: {
          type: "string",
          description:
            "Optional IG media_id or TikTok video_id (omit for upcoming videos, bind later with bind_post_to_flow)",
        },
        postUrl: { type: "string", description: "Optional public URL of the post/Reel/TikTok" },
        postTitle: { type: "string", description: "Short title of the video/post" },
        topic: { type: "string", description: "Topic or angle of the video" },
        hook: { type: "string", description: "Opening hook line of the video" },
        caption: { type: "string", description: "Full or draft post caption" },
        transcript: {
          type: "string",
          description: "Video script or transcript for keyword extraction and 1:1 AI Q&A context",
        },
        keyword: {
          type: "string",
          description:
            'Optional trigger keyword; auto-extracted from caption/transcript CTA (e.g. comment "START") if omitted',
        },
        keywords: {
          type: "array",
          items: { type: "string" },
          description:
            'Optional list of trigger keywords (e.g. ["MARKET", "MARKETING"]). Combined with `keyword` if both provided.',
        },
        excludeKeywords: {
          type: "array",
          items: { type: "string" },
          description: "Optional keywords to exclude from matching (e.g. spam/negative terms)",
        },
        publicReplies: {
          type: "array",
          items: { type: "string" },
          description: "Optional custom rotating public comment replies",
        },
        openerText: {
          type: "string",
          description: "Optional custom text for the 2-step linkless warm opener DM",
        },
        deliverText: {
          type: "string",
          description: "Optional custom text for the link/resource delivery DM",
        },
        buttonLabel: {
          type: "string",
          description: "Optional custom CTA button label (max 20 chars on Instagram)",
        },
        trackLink: {
          type: "boolean",
          description:
            "Wrap CTA URL in a tracked /l/fc_xxx smart link. Defaults to true when a public APP_PUBLIC_URL/origin is available, and automatically falls back to the raw destination URL on localhost so IG commenters never get dead localhost links.",
        },
        accountId: {
          type: "string",
          description: "Optional Instagram Business Account ID to scope this flow to",
        },
        projectId: {
          type: "string",
          description: "Optional Project/Campaign ID to assign this flow to",
        },
        appName: { type: "string", description: "Optional app or product name" },
        channel: {
          type: "string",
          enum: ["instagram", "tiktok"],
          description: "Target channel (default instagram)",
        },
        goal: {
          type: "string",
          enum: ["app_download", "waitlist", "coaching_qualify", "lead_magnet"],
          description:
            'Funnel goal (default "app_download"; "coaching_qualify" builds a multi-branch Canvas qualification + AI Q&A funnel)',
        },
        iosUrl: { type: "string", description: "iOS App Store or primary CTA URL" },
        androidUrl: { type: "string", description: "Optional Android Play Store URL" },
        url: { type: "string", description: "Fallback or primary CTA URL" },
        tone: {
          type: "string",
          enum: ["casual", "founder", "direct"],
          description: "DM copy tone (default casual)",
        },
        warmOpener: {
          type: "boolean",
          description: "Use anti-ban 2-step linkless warm opener (default true)",
        },
        winningOpenerHint: {
          type: "string",
          description:
            "Optional proven opener phrasing from Playbook Memory to reuse for this post",
        },
        publishNow: {
          type: "boolean",
          description:
            'Activate immediately (defaults to true for "live" posts, false/draft for "upcoming" posts)',
        },
      },
    },
  },
  {
    name: "bind_post_to_flow",
    description:
      'Bind a published Instagram/TikTok post to an automation flow and activate it. Accepts either numeric `postId` OR an Instagram permalink `postUrl` (e.g. https://www.instagram.com/p/SHORTCODE/), auto-resolving the numeric media_id via Graph API.',
    inputSchema: {
      type: "object",
      properties: {
        flowId: { type: "string", description: "Target flow ID" },
        postId: {
          type: "string",
          description: "Published Instagram media_id or TikTok video_id (optional if postUrl is provided)",
        },
        postUrl: {
          type: "string",
          description: "Public Instagram permalink (/p/... or /reel/...) — auto-resolved to numeric media_id if postId is omitted",
        },
        accountId: {
          type: "string",
          description: "Optional IG Account ID to query /media when resolving postUrl",
        },
        activate: {
          type: "boolean",
          description: "Set flow status to active (default true)",
        },
      },
      required: ["flowId"],
    },
  },
  {
    name: "list_recent_posts",
    description:
      "List recent Instagram posts and Reels from the connected account (returns numeric media_id, permalink, caption, media_type, timestamp) so you can bind flows without manually hunting for media IDs.",
    inputSchema: {
      type: "object",
      properties: {
        accountId: {
          type: "string",
          description: "Optional connected Instagram Business Account ID",
        },
        limit: {
          type: "number",
          description: "Max posts to return (default 20, max 50)",
        },
      },
    },
  },
  {
    name: "update_flow",
    description:
      "Update an existing flow's name, status, accountId, projectId, trigger keywords/excludeKeywords/postId, rotating publicReplies, openerText, deliverText, buttonLabel, or buttonUrl without raw JSON PATCHes.",
    inputSchema: {
      type: "object",
      properties: {
        flowId: { type: "string", description: "Target flow ID" },
        name: { type: "string" },
        status: { type: "string", enum: ["active", "draft"] },
        accountId: { type: "string" },
        projectId: { type: "string" },
        postId: { type: "string" },
        keywords: { type: "array", items: { type: "string" } },
        excludeKeywords: { type: "array", items: { type: "string" } },
        publicReplies: { type: "array", items: { type: "string" } },
        openerText: { type: "string" },
        deliverText: { type: "string" },
        buttonLabel: { type: "string" },
        buttonUrl: { type: "string" },
      },
      required: ["flowId"],
    },
  },
  {
    name: "get_revenue",
    description:
      "Get attributed mobile app revenue, clicks, installs, free trials, and paid subscriptions filtered by postId, flowId, or lookback days.",
    inputSchema: {
      type: "object",
      properties: {
        postId: { type: "string", description: "Filter by post/Reel ID" },
        flowId: { type: "string", description: "Filter by flow ID" },
        days: {
          type: "number",
          description: "Lookback window in days (default 30)",
        },
      },
    },
  },
  {
    name: "top_posts",
    description:
      "Rank Instagram Reels / TikTok posts by attributed mobile subscription revenue, installs, and trials.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max posts to return (default 10)" },
      },
    },
  },
  {
    name: "export_contacts",
    description:
      "Export CRM contacts with handles, tags, custom fields, and attributed LTV.",
    inputSchema: {
      type: "object",
      properties: {
        tag: { type: "string", description: "Optional tag filter" },
        channel: { type: "string", enum: ["instagram", "tiktok"] },
        limit: { type: "number", description: "Max contacts (default 50)" },
      },
    },
  },
  {
    name: "simulate_inbound",
    description:
      "Simulate an inbound Instagram/TikTok comment or DM locally to test flows and see the exact bot replies and execution trace.",
    inputSchema: {
      type: "object",
      properties: {
        contactId: { type: "string", description: "Contact ID" },
        eventType: {
          type: "string",
          enum: ["comment", "dm", "story_reply", "tt_comment", "tt_dm"],
        },
        text: { type: "string", description: "Inbound comment or DM text" },
        flowId: { type: "string", description: "Optional specific flow ID to test" },
      },
      required: ["contactId", "eventType", "text"],
    },
  },
  {
    name: "get_learning_report",
    description:
      "Compute the recursive self-improvement report: ranks flows and postContext topics by $/DM, CTR, conversions, and opt-out rate, surfaces playbook memories, and emits concrete copy & anti-ban calibration recommendations.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "save_playbook_win",
    description:
      "Persist a proven, high-converting 1:1 DM reply or warm opener into Playbook Memory so future AI drafts and new post automations reuse what actually converts.",
    inputSchema: {
      type: "object",
      properties: {
        signal: {
          type: "string",
          description:
            'Intent signal or category, e.g. "buying_intent", "pricing", "android_request", "opener"',
        },
        pattern: {
          type: "string",
          description: "Short label describing why this reply worked",
        },
        winningReply: {
          type: "string",
          description: "Exact proven reply or Spintax template text",
        },
        revenueCents: {
          type: "number",
          description: "Optional attributed revenue in cents (default 0)",
        },
        conversions: {
          type: "number",
          description: "Optional conversion count (default 1)",
        },
        sourceFlowId: { type: "string", description: "Optional originating flow ID" },
        sourceContactId: { type: "string", description: "Optional originating contact ID" },
      },
      required: ["signal", "pattern", "winningReply"],
    },
  },
  {
    name: "optimize_flow",
    description:
      "Apply empirical copy/Spintax/public-reply mutations to an existing flow while preserving edges, tracked buttons, and postContext. Optionally widens anti-ban jitter and trims hourly cap when autoCalibrateSafety is true.",
    inputSchema: {
      type: "object",
      properties: {
        flowId: { type: "string", description: "Target flow ID to optimize" },
        openerMessage: {
          type: "string",
          description: "New warm opener DM copy (supports Spintax & {{first_name}})",
        },
        deliveryMessage: {
          type: "string",
          description: "New follow-up delivery DM copy",
        },
        publicReplies: {
          type: "array",
          items: { type: "string" },
          description: "Updated rotating public comment reply variations",
        },
        autoCalibrateSafety: {
          type: "boolean",
          description:
            "If true, automatically widens humanized jitter (+2s/+4s) and trims maxDmsPerHour by 20% to reduce opt-outs",
        },
      },
      required: ["flowId"],
    },
  },
  {
    name: "run_learning_cycle",
    description:
      "Run the recursive self-improvement cycle. Defaults to 'suggest' mode (creates reviewable proposals in learning_runs for 1-click approval with rollback snapshots). Pass mode='auto' to apply immediately.",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["suggest", "auto"],
          description: "Defaults to 'suggest'",
        },
      },
    },
  },
  {
    name: "manage_learning_run",
    description:
      "Approve & apply a proposed learning run, dismiss it, or roll back an applied learning run to its saved before-snapshot.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["apply", "rollback", "dismiss"],
        },
        runId: {
          type: "string",
          description: "The learning_runs ID (e.g. lrun-xxxxxxxx)",
        },
      },
      required: ["action", "runId"],
    },
  },
];

function isLocalOrigin(url: string): boolean {
  const lower = (url || "").toLowerCase();
  return (
    lower.includes("localhost") ||
    lower.includes("127.0.0.1") ||
    lower.includes("[::1]") ||
    lower.includes("0.0.0.0")
  );
}

function findContactRow(args: Record<string, unknown>) {
  if (args.contactId) {
    return db
      .select()
      .from(contacts)
      .where(eq(contacts.id, String(args.contactId)))
      .get();
  }
  if (args.username) {
    const raw = String(args.username).trim().toLowerCase();
    const withAt = raw.startsWith("@") ? raw : `@${raw}`;
    const all = db.select().from(contacts).all();
    return all.find(
      (c) =>
        c.username.toLowerCase() === withAt ||
        c.username.toLowerCase().replace(/^@/, "") === raw.replace(/^@/, "")
    );
  }
  return undefined;
}

async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  origin: string
): Promise<unknown> {
  if (name === "list_conversations") {
    const needsReply = args.needsReply === true;
    const windowOpenOnly = args.windowOpenOnly === true;
    const tag = args.tag ? String(args.tag).toLowerCase() : null;
    const channel = args.channel ? String(args.channel) : null;
    const limit = Number(args.limit) || 25;

    let list = buildAllThreadSummaries().map((t) => ({
      contactId: t.contactId,
      name: t.name,
      username: t.username,
      channel: t.channel,
      tags: t.tags,
      ltvUsd: t.ltvUsd,
      needsReply: t.needsReply,
      windowOpen: t.window.windowOpen,
      hoursRemaining: t.window.hoursRemaining,
      urgent: t.window.urgent,
      signals: Array.from(
        new Set(t.userMessages.flatMap((m) => classifyMessageSignals(m)))
      ),
      lastMessage: t.lastMessageText,
      lastMessageAt: t.lastMessageAt,
    }));

    if (needsReply) list = list.filter((c) => c.needsReply);
    if (windowOpenOnly) list = list.filter((c) => c.windowOpen);
    if (tag) list = list.filter((c) => c.tags.some((x) => x.toLowerCase() === tag));
    if (channel) list = list.filter((c) => c.channel === channel);

    return {
      count: Math.min(list.length, limit),
      totalMatching: list.length,
      conversations: list.slice(0, limit),
    };
  }

  if (name === "get_thread") {
    const row = findContactRow(args);
    if (!row) {
      return { error: "Contact not found. Provide a valid contactId or username." };
    }
    const contact = serializeContact(row);
    const thread = db
      .select()
      .from(messages)
      .where(eq(messages.contactId, contact.id))
      .orderBy(asc(messages.createdAt))
      .all()
      .map(serializeMessage);

    const userMsgs = thread.filter((m) => m.sender === "user");
    const lastUserMsg = userMsgs[userMsgs.length - 1];
    const window = computeMetaWindow(lastUserMsg?.createdAt ?? null);
    const signals = Array.from(
      new Set(userMsgs.flatMap((m) => classifyMessageSignals(m.content)))
    );

    const events = db
      .select()
      .from(attributionEvents)
      .where(eq(attributionEvents.contactId, contact.id))
      .orderBy(desc(attributionEvents.createdAt))
      .all();

    const totalRevenueCents = events.reduce((s, e) => s + e.revenueCents, 0);

    return {
      contact: {
        id: contact.id,
        name: `${contact.firstName} ${contact.lastName}`.trim(),
        username: contact.username,
        channel: contact.channel,
        tags: contact.tags,
        customFields: contact.customFields,
        subscribed: contact.subscribed,
        lastActiveAt: contact.lastActiveAt,
      },
      window,
      needsReply: thread[thread.length - 1]?.sender === "user",
      signals,
      attribution: {
        revenueUsd: Number((totalRevenueCents / 100).toFixed(2)),
        events: events.map((e) => ({
          eventType: e.eventType,
          provider: e.provider,
          platform: e.platform,
          revenueUsd: Number((e.revenueCents / 100).toFixed(2)),
          productId: e.productId,
          createdAt: e.createdAt,
        })),
      },
      messages: thread.map((m) => ({
        id: m.id,
        sender: m.sender,
        eventType: m.eventType,
        content: m.content,
        buttons: m.buttons,
        createdAt: m.createdAt,
      })),
    };
  }

  if (name === "search_messages") {
    const query = String(args.query || "").trim().toLowerCase();
    if (!query) return { error: "query is required" };
    const sender = args.sender ? String(args.sender) : null;
    const channel = args.channel ? String(args.channel) : null;
    const limit = Number(args.limit) || 30;

    const contactMap = new Map(
      db
        .select()
        .from(contacts)
        .all()
        .map((c) => [c.id, serializeContact(c)])
    );

    const matches = db
      .select()
      .from(messages)
      .orderBy(desc(messages.createdAt))
      .all()
      .filter((m) => m.content.toLowerCase().includes(query))
      .filter((m) => (!sender ? true : m.sender === sender))
      .filter((m) => (!channel ? true : m.channel === channel))
      .slice(0, limit)
      .map((m) => {
        const c = contactMap.get(m.contactId);
        return {
          messageId: m.id,
          contactId: m.contactId,
          username: c?.username ?? "unknown",
          name: c ? `${c.firstName} ${c.lastName}`.trim() : "Unknown",
          sender: m.sender,
          channel: m.channel,
          eventType: m.eventType,
          content: m.content,
          signals: classifyMessageSignals(m.content),
          createdAt: m.createdAt,
        };
      });

    return {
      query,
      count: matches.length,
      matches,
    };
  }

  if (name === "get_conversation_insights") {
    return getInboxIntelligenceReport();
  }

  if (name === "send_dm") {
    const row = findContactRow(args);
    if (!row) {
      return { error: "Contact not found. Provide a valid contactId or username." };
    }
    const rawText = String(args.text || "").trim();
    if (!rawText) return { error: "text is required" };
    const text = interpolate(rawText, serializeContact(row));

    const thread = db
      .select()
      .from(messages)
      .where(eq(messages.contactId, row.id))
      .orderBy(asc(messages.createdAt))
      .all();
    const lastUser = [...thread].reverse().find((m) => m.sender === "user");
    const window = computeMetaWindow(lastUser?.createdAt ?? null);

    if (!window.windowOpen && args.force !== true && lastUser) {
      return {
        ok: false,
        error:
          "Meta 24-hour messaging window is closed for this contact. Pass force: true to override locally.",
        window,
      };
    }

    const now = new Date().toISOString();
    const buttons: { id: string; label: string; type: "url"; url: string }[] = [];

    if (args.buttonUrl) {
      const rawUrl = String(args.buttonUrl).trim();
      const code = `fc_${crypto.randomUUID().slice(0, 7)}`;
      db.insert(smartLinks)
        .values({
          code,
          flowId: null,
          postId: null,
          contactId: row.id,
          label: String(args.buttonLabel || "Open Link"),
          iosUrl: rawUrl,
          androidUrl: "",
          fallbackUrl: rawUrl,
          clicks: 0,
          createdAt: now,
        })
        .run();
      buttons.push({
        id: `btn-${crypto.randomUUID().slice(0, 6)}`,
        label: String(args.buttonLabel || "Open Link"),
        type: "url",
        url: `${origin}/l/${code}`,
      });
    }

    let igDelivery: { delivered: boolean; error?: string } | undefined;
    if (row.externalId) {
      if (row.channel === "tiktok") {
        const ttCfg = getTikTokConfig();
        if (ttCfg.accessToken && ttCfg.businessId) {
          const sent = await sendTikTokDM({
            recipientOpenId: row.externalId,
            text,
            buttons,
          });
          igDelivery = { delivered: sent.ok, error: sent.error };
        }
      } else {
        const contactFields = JSON.parse(row.customFieldsJson || "{}") as Record<
          string,
          string
        >;
        const creds = resolveInstagramCredentials(contactFields.ig_account_id);
        if (creds.accessToken) {
          const sent = await sendInstagramDM({
            recipientId: row.externalId,
            text,
            buttons,
            accountId: creds.accountId,
            accessToken: creds.accessToken,
          });
          igDelivery = { delivered: sent.ok, error: sent.error };
        }
      }
    }

    const msgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    db.insert(messages)
      .values({
        id: msgId,
        contactId: row.id,
        flowId: null,
        sender: "agent",
        channel: row.channel,
        eventType: "dm",
        content: text,
        buttonsJson: JSON.stringify(buttons),
        createdAt: now,
      })
      .run();

    db.update(contacts)
      .set({ lastActiveAt: now })
      .where(eq(contacts.id, row.id))
      .run();

    // Auto-pause static keyword flows so bots don't talk over the agent's 1:1 thread
    pauseContactAutomation(row.id, { reason: "Agent sent 1:1 DM via MCP" });

    return {
      ok: true,
      messageId: msgId,
      contactId: row.id,
      username: row.username,
      buttons,
      igDelivery: igDelivery ?? { delivered: false, note: "Saved locally (no live IG account linked)" },
    };
  }

  if (name === "update_contact") {
    const row = findContactRow(args);
    if (!row) {
      return { error: "Contact not found. Provide a valid contactId or username." };
    }
    const existing = serializeContact(row);
    const nextTags = new Set(existing.tags);
    if (Array.isArray(args.addTags)) {
      for (const t of args.addTags) {
        const clean = String(t).trim().toLowerCase().replace(/^#/, "");
        if (clean) nextTags.add(clean);
      }
    }
    if (Array.isArray(args.removeTags)) {
      for (const t of args.removeTags) {
        nextTags.delete(String(t).trim().toLowerCase().replace(/^#/, ""));
      }
    }

    const nextFields: Record<string, string> = { ...existing.customFields };
    if (args.customFields && typeof args.customFields === "object") {
      for (const [k, v] of Object.entries(args.customFields as Record<string, unknown>)) {
        if (v === null || v === undefined) {
          delete nextFields[k];
        } else {
          nextFields[k] = String(v);
        }
      }
    }

    db.update(contacts)
      .set({
        tagsJson: JSON.stringify(Array.from(nextTags)),
        customFieldsJson: JSON.stringify(nextFields),
      })
      .where(eq(contacts.id, row.id))
      .run();

    return {
      ok: true,
      contactId: row.id,
      username: row.username,
      tags: Array.from(nextTags),
      customFields: nextFields,
    };
  }

  if (name === "draft_reply") {
    const row = findContactRow(args);
    if (!row) {
      return { error: "Contact not found. Provide a valid contactId or username." };
    }
    const contact = serializeContact(row);
    const thread = db
      .select()
      .from(messages)
      .where(eq(messages.contactId, contact.id))
      .orderBy(asc(messages.createdAt))
      .all()
      .map(serializeMessage);

    // Resolve postContext from the contact's most recent flow (if any)
    let postContext: PostContext | null = null;
    const recentFlowId = [...thread].reverse().find((m) => m.flowId)?.flowId;
    if (recentFlowId) {
      const flowRow = db
        .select()
        .from(flows)
        .where(eq(flows.id, recentFlowId))
        .get();
      if (flowRow) {
        const parsedFlow = serializeFlow(flowRow);
        const trig = parsedFlow.nodes.find((n) => n.type === "trigger");
        const ctx = trig?.data?.postContext as PostContext | undefined;
        if (ctx && typeof ctx === "object") {
          postContext = ctx;
        }
      }
    }

    // Auto-load matching Playbook Memories based on inbound message signals
    const inboundSignals = thread
      .filter((m) => m.sender === "user")
      .flatMap((m) => classifyMessageSignals(m.content));
    const allMemories = db
      .select()
      .from(playbookMemories)
      .orderBy(desc(playbookMemories.revenueCents))
      .all();
    const playbookContext = formatPlaybookContext(allMemories, inboundSignals);

    const draft = await generateDynamicAiReply({
      contact,
      recentMessages: thread,
      systemPrompt: args.systemPrompt ? String(args.systemPrompt) : undefined,
      tone: args.tone ? String(args.tone) : undefined,
      postContext,
      playbookContext: playbookContext || undefined,
    });

    if (args.saveDraft === true) {
      const nextFields = { ...contact.customFields, draft_reply: draft.text };
      db.update(contacts)
        .set({ customFieldsJson: JSON.stringify(nextFields) })
        .where(eq(contacts.id, contact.id))
        .run();
    }

    return {
      ok: true,
      contactId: contact.id,
      username: contact.username,
      draft: draft.text,
      provider: draft.provider,
      savedToContact: args.saveDraft === true,
    };
  }

  if (name === "get_safety_status") {
    return getSafetyStatus();
  }

  if (name === "set_safety_policy") {
    const updated = setSafetyPolicy({
      ...(typeof args.maxDmsPerHour === "number" ? { maxDmsPerHour: args.maxDmsPerHour } : {}),
      ...(typeof args.maxDmsPerDay === "number" ? { maxDmsPerDay: args.maxDmsPerDay } : {}),
      ...(typeof args.jitterMinSec === "number" ? { jitterMinSec: args.jitterMinSec } : {}),
      ...(typeof args.jitterMaxSec === "number" ? { jitterMaxSec: args.jitterMaxSec } : {}),
      ...(typeof args.autoPauseOnHumanReplyHours === "number"
        ? { autoPauseOnHumanReplyHours: args.autoPauseOnHumanReplyHours }
        : {}),
      ...(typeof args.requireWarmOpener === "boolean"
        ? { requireWarmOpener: args.requireWarmOpener }
        : {}),
    });
    return { ok: true, policy: updated };
  }

  if (name === "pause_contact_automation") {
    const row = findContactRow(args);
    if (!row) {
      return { error: "Contact not found. Provide a valid contactId or username." };
    }
    if (args.paused === false) {
      resumeContactAutomation(row.id);
      return { ok: true, contactId: row.id, username: row.username, paused: false };
    }
    const res = pauseContactAutomation(row.id, {
      hours: typeof args.hours === "number" ? args.hours : undefined,
      permanent: args.permanent === true,
      reason: args.reason ? String(args.reason) : "Paused by agent via MCP",
    });
    return {
      ok: res.ok,
      contactId: row.id,
      username: row.username,
      paused: true,
      pausedUntil: res.pausedUntil ?? "indefinite",
    };
  }

  if (name === "list_flows") {
    const statusFilter = args.status ? String(args.status) : null;
    const list = db
      .select()
      .from(flows)
      .orderBy(desc(flows.updatedAt))
      .all()
      .map(serializeFlow)
      .filter((f) => (!statusFilter ? true : f.status === statusFilter))
      .map((f) => {
        const trigger = f.nodes.find((n) => n.type === "trigger");
        return {
          id: f.id,
          name: f.name,
          channel: f.channel,
          accountId: f.accountId ?? null,
          status: f.status,
          keywords:
            trigger && "keywords" in trigger.data ? trigger.data.keywords : [],
          triggerCount: f.triggerCount,
          completedCount: f.completedCount,
          updatedAt: f.updatedAt,
        };
      });
    return { count: list.length, flows: list };
  }

  if (name === "create_campaign") {
    const kw = String(args.keyword || "APP").trim().toUpperCase();
    const iosUrl = String(args.iosUrl || args.url || "https://apps.apple.com").trim();
    const androidUrl = args.androidUrl ? String(args.androidUrl).trim() : "";
    const fallbackUrl = String(args.url || iosUrl).trim();
    const channel = args.channel === "tiktok" ? "tiktok" : "instagram";
    const accountId = args.accountId ? String(args.accountId).trim() || null : null;
    const postId = args.postId ? String(args.postId) : null;
    const rawPostContext =
      args.postContext && typeof args.postContext === "object"
        ? (args.postContext as Record<string, unknown>)
        : null;
    const activate = args.activate !== false;
    const now = new Date().toISOString();

    const flowId = `flow-${crypto.randomUUID().slice(0, 8)}`;
    const linkCode = `fc_${crypto.randomUUID().slice(0, 6)}`;
    const canTrack = args.trackLink !== false && !isLocalOrigin(origin);
    const trackedUrl = canTrack ? `${origin}/l/${linkCode}` : iosUrl || fallbackUrl;
    const flowName =
      (args.name ? String(args.name) : "") ||
      `${channel === "tiktok" ? "TikTok" : "IG"} "${kw}" → App Funnel`;

    if (canTrack) {
      db.insert(smartLinks)
        .values({
          code: linkCode,
          flowId,
          postId,
          contactId: null,
          channel,
          label: flowName,
          iosUrl,
          androidUrl,
          fallbackUrl,
          clicks: 0,
          createdAt: now,
        })
        .run();
    }

    const dmText =
      (args.dmText ? String(args.dmText) : "") ||
      `{Hey|Hi|Yo} {{first_name}}! 👋 {Saw your "${kw}" comment|Just saw you comment "${kw}"} — here's your direct link:`;

    const useWarmOpener =
      typeof args.warmOpener === "boolean"
        ? args.warmOpener
        : getSafetyPolicy().requireWarmOpener;

    const nodes = useWarmOpener
      ? [
          {
            id: "mcp-trig",
            type: "trigger",
            position: { x: 60, y: 120 },
            data: {
              label: `${channel === "tiktok" ? "TikTok" : "IG"} Comment: ${kw}`,
              triggerType: channel === "tiktok" ? "tt_comment" : "ig_comment",
              keywords: [kw],
              matchMode: "contains",
              fuzzyMatch: true,
              cooldownHours: 24,
              publicReplies: [
                "{Just sent|Dropped} a quick DM! Check your inbox ✨",
                "Sent it over to your DMs {🙌|🚀}",
                "{Check your DMs|Just DM'd you} — let me know what you think!",
              ],
              publicReply: "Just sent a quick DM! Check your inbox ✨",
              ...(postId ? { postId } : {}),
              ...(rawPostContext ? { postContext: rawPostContext } : {}),
            },
          },
          {
            id: "mcp-tag",
            type: "action",
            position: { x: 380, y: 120 },
            data: {
              label: `Tag #${kw.toLowerCase()}`,
              actionType: "add_tag",
              tag: `${kw.toLowerCase()}-lead`,
            },
          },
          {
            id: "mcp-warm",
            type: "message",
            position: { x: 700, y: 90 },
            data: {
              label: "Warm Linkless Opener (Anti-Spam)",
              text: `{Hey|Hi|Yo} {{first_name}}! {Saw your "${kw}" comment|Just saw you dropped "${kw}"} — want me to send over the link? 👇`,
              buttons: [
                {
                  id: "mcp-btn-yes",
                  label: "Yes, send it! 🚀",
                  type: "quick_reply",
                },
              ],
            },
          },
          {
            id: "mcp-msg",
            type: "message",
            position: { x: 1060, y: 90 },
            data: {
              label: "Send Tracked App Link",
              text: dmText,
              buttons: [
                {
                  id: "mcp-btn-url",
                  label: "Open App Link",
                  type: "url",
                  url: trackedUrl,
                },
              ],
            },
          },
        ]
      : [
          {
            id: "mcp-trig",
            type: "trigger",
            position: { x: 60, y: 120 },
            data: {
              label: `${channel === "tiktok" ? "TikTok" : "IG"} Comment: ${kw}`,
              triggerType: channel === "tiktok" ? "tt_comment" : "ig_comment",
              keywords: [kw],
              matchMode: "contains",
              fuzzyMatch: true,
              cooldownHours: 24,
              publicReplies: [
                "{Just sent|Dropped} it to your DMs! Check your inbox ✨",
                "Dropped the link in your DMs {🙌|🚀}",
                "{Sent|Just sent it}! Let me know what you think 🚀",
              ],
              publicReply: "Just sent it to your DMs! Check your inbox ✨",
              ...(postId ? { postId } : {}),
              ...(rawPostContext ? { postContext: rawPostContext } : {}),
            },
          },
          {
            id: "mcp-tag",
            type: "action",
            position: { x: 420, y: 120 },
            data: {
              label: `Tag #${kw.toLowerCase()}`,
              actionType: "add_tag",
              tag: `${kw.toLowerCase()}-lead`,
            },
          },
          {
            id: "mcp-msg",
            type: "message",
            position: { x: 740, y: 90 },
            data: {
              label: "Send Tracked App Link",
              text: dmText,
              buttons: [
                {
                  id: "mcp-btn-url",
                  label: "Open App Link",
                  type: "url",
                  url: trackedUrl,
                },
              ],
            },
          },
        ];

    const edges = useWarmOpener
      ? [
          { id: "e-mcp-1", source: "mcp-trig", target: "mcp-tag", animated: true },
          { id: "e-mcp-2", source: "mcp-tag", target: "mcp-warm", animated: true },
          {
            id: "e-mcp-3",
            source: "mcp-warm",
            sourceHandle: "mcp-btn-yes",
            target: "mcp-msg",
            animated: true,
          },
        ]
      : [
          { id: "e-mcp-1", source: "mcp-trig", target: "mcp-tag", animated: true },
          { id: "e-mcp-2", source: "mcp-tag", target: "mcp-msg", animated: true },
        ];

    db.insert(flows)
      .values({
        id: flowId,
        name: flowName,
        description: `Created via MCP · keyword "${kw}" → ${iosUrl}`,
        channel,
        accountId,
        status: activate ? "active" : "draft",
        nodesJson: JSON.stringify(nodes),
        edgesJson: JSON.stringify(edges),
        triggerCount: 0,
        completedCount: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return {
      ok: true,
      flowId,
      name: flowName,
      status: activate ? "active" : "draft",
      keyword: kw,
      channel,
      accountId,
      postId,
      trackedUrl,
      editorUrl: `${origin}/flows/${flowId}`,
    };
  }

  if (name === "build_post_automation") {
    const now = new Date().toISOString();
    const flowId = `flow-${crypto.randomUUID().slice(0, 8)}`;
    const linkCode = `fc_${crypto.randomUUID().slice(0, 6)}`;

    const iosUrl = String(
      args.iosUrl || args.url || "https://apps.apple.com"
    ).trim();
    const androidUrl = args.androidUrl ? String(args.androidUrl).trim() : "";
    const fallbackUrl = String(args.url || iosUrl).trim();

    const canTrack = args.trackLink !== false && !isLocalOrigin(origin);
    const buttonDestinationUrl = canTrack
      ? `${origin}/l/${linkCode}`
      : iosUrl || fallbackUrl;
    const warning =
      !canTrack && args.trackLink !== false
        ? `Skipped /l/${linkCode} link wrapper because server origin (${origin}) is local and APP_PUBLIC_URL is unset — used raw destination URL (${buttonDestinationUrl}) so live IG commenters never receive a dead localhost link.`
        : undefined;

    const built = buildPostAutomationGraph({
      postStatus:
        args.postStatus === "upcoming" || args.postStatus === "live"
          ? (args.postStatus as PostAutomationStatus)
          : undefined,
      postId: args.postId ? String(args.postId) : undefined,
      postUrl: args.postUrl ? String(args.postUrl) : undefined,
      postTitle: args.postTitle ? String(args.postTitle) : undefined,
      topic: args.topic ? String(args.topic) : undefined,
      hook: args.hook ? String(args.hook) : undefined,
      caption: args.caption ? String(args.caption) : undefined,
      transcript: args.transcript ? String(args.transcript) : undefined,
      keyword: args.keyword ? String(args.keyword) : undefined,
      keywords: Array.isArray(args.keywords)
        ? args.keywords.map(String)
        : undefined,
      excludeKeywords: Array.isArray(args.excludeKeywords)
        ? args.excludeKeywords.map(String)
        : undefined,
      publicReplies: Array.isArray(args.publicReplies)
        ? args.publicReplies.map(String)
        : undefined,
      openerText: args.openerText ? String(args.openerText) : undefined,
      deliverText: args.deliverText ? String(args.deliverText) : undefined,
      buttonLabel: args.buttonLabel ? String(args.buttonLabel) : undefined,
      appName: args.appName ? String(args.appName) : undefined,
      channel: args.channel === "tiktok" ? "tiktok" : "instagram",
      goal:
        args.goal === "app_download" ||
        args.goal === "waitlist" ||
        args.goal === "coaching_qualify" ||
        args.goal === "lead_magnet"
          ? (args.goal as PostAutomationGoal)
          : undefined,
      iosUrl,
      androidUrl: androidUrl || undefined,
      url: fallbackUrl,
      trackedUrl: buttonDestinationUrl,
      tone:
        args.tone === "casual" ||
        args.tone === "founder" ||
        args.tone === "direct"
          ? (args.tone as PostAutomationTone)
          : undefined,
      warmOpener:
        typeof args.warmOpener === "boolean" ? args.warmOpener : true,
      winningOpenerHint: args.winningOpenerHint
        ? String(args.winningOpenerHint)
        : undefined,
    });

    const flowStatus: "active" | "draft" =
      typeof args.publishNow === "boolean"
        ? args.publishNow
          ? "active"
          : "draft"
        : built.postStatus === "live"
          ? "active"
          : "draft";
    const projectId = args.projectId ? String(args.projectId).trim() || null : null;

    if (canTrack) {
      db.insert(smartLinks)
        .values({
          code: linkCode,
          flowId,
          postId: built.postId,
          contactId: null,
          projectId,
          channel: built.channel,
          label: built.name,
          iosUrl,
          androidUrl,
          fallbackUrl,
          clicks: 0,
          createdAt: now,
        })
        .run();
    }

    db.insert(flows)
      .values({
        id: flowId,
        name: built.name,
        description: built.description,
        channel: built.channel,
        accountId: args.accountId ? String(args.accountId).trim() || null : null,
        projectId,
        status: flowStatus,
        nodesJson: JSON.stringify(built.nodes),
        edgesJson: JSON.stringify(built.edges),
        triggerCount: 0,
        completedCount: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return {
      ok: true,
      flowId,
      name: built.name,
      status: flowStatus,
      postStatus: built.postStatus,
      postId: built.postId,
      keyword: built.keyword,
      keywords: built.keywords,
      topic: built.topic,
      goal: built.goal,
      linkTracked: canTrack,
      buttonUrl: buttonDestinationUrl,
      shortUrl: canTrack ? buttonDestinationUrl : null,
      ...(warning ? { warning } : {}),
      nodesCount: built.nodes.length,
      editorUrl: `${origin}/flows/${flowId}?mode=${built.preferredMode}`,
    };
  }

  if (name === "list_recent_posts") {
    const accountId = args.accountId ? String(args.accountId).trim() : undefined;
    const limit = typeof args.limit === "number" ? args.limit : 20;
    return await listInstagramRecentMedia({ accountId, limit });
  }

  if (name === "update_flow") {
    const flowId = String(args.flowId || "").trim();
    if (!flowId) return { error: "flowId is required." };
    const row = db.select().from(flows).where(eq(flows.id, flowId)).get();
    if (!row) return { error: `Flow not found: ${flowId}` };

    const parsed = serializeFlow(row);
    let nextNodes = parsed.nodes;

    // 1. Apply opener/delivery/publicReplies optimization if provided
    if (args.openerText || args.deliverText || Array.isArray(args.publicReplies)) {
      const opt = applyFlowOptimization(nextNodes, {
        openerMessage: args.openerText ? String(args.openerText) : undefined,
        deliveryMessage: args.deliverText ? String(args.deliverText) : undefined,
        publicReplies: Array.isArray(args.publicReplies)
          ? args.publicReplies.map(String)
          : undefined,
      });
      nextNodes = opt.nodes;
    }

    // 2. Apply trigger keywords/excludeKeywords/postId and delivery buttonLabel/buttonUrl
    nextNodes = nextNodes.map((n) => {
      if (n.type === "trigger") {
        const nextData = { ...n.data };
        if (Array.isArray(args.keywords)) {
          const cleaned = Array.from(
            new Set(args.keywords.map((k) => String(k).trim().toUpperCase()).filter(Boolean))
          );
          if (cleaned.length > 0) nextData.keywords = cleaned;
        }
        if (Array.isArray(args.excludeKeywords)) {
          nextData.excludeKeywords = args.excludeKeywords
            .map((k) => String(k).trim())
            .filter(Boolean);
        }
        if (typeof args.postId === "string" && args.postId.trim()) {
          nextData.postId = args.postId.trim();
        }
        return { ...n, data: nextData };
      }
      if (n.type === "message" && (args.buttonLabel || args.buttonUrl)) {
        const msgData = n.data as {
          label: string;
          text: string;
          buttons: Array<{ id: string; label: string; type: "quick_reply" | "url"; url?: string }>;
          [key: string]: unknown;
        };
        const buttons = Array.isArray(msgData.buttons) ? msgData.buttons : [];
        const hasUrlBtn = buttons.some((b) => b.type === "url");
        if (hasUrlBtn) {
          return {
            ...n,
            data: {
              ...msgData,
              buttons: buttons.map((b) =>
                b.type === "url"
                  ? {
                      ...b,
                      ...(args.buttonLabel ? { label: String(args.buttonLabel).trim() } : {}),
                      ...(args.buttonUrl ? { url: String(args.buttonUrl).trim() } : {}),
                    }
                  : b
              ),
            },
          };
        }
      }
      return n;
    });

    const now = new Date().toISOString();
    db.update(flows)
      .set({
        name: args.name ? String(args.name).trim() : row.name,
        status:
          args.status === "active" || args.status === "draft"
            ? args.status
            : row.status,
        accountId:
          args.accountId !== undefined
            ? args.accountId
              ? String(args.accountId).trim() || null
              : null
            : row.accountId,
        projectId:
          args.projectId !== undefined
            ? args.projectId
              ? String(args.projectId).trim() || null
              : null
            : row.projectId,
        nodesJson: JSON.stringify(nextNodes),
        updatedAt: now,
      })
      .where(eq(flows.id, flowId))
      .run();

    const refreshed = db.select().from(flows).where(eq(flows.id, flowId)).get()!;
    return {
      ok: true,
      flow: {
        id: refreshed.id,
        name: refreshed.name,
        status: refreshed.status,
        accountId: refreshed.accountId,
        projectId: refreshed.projectId,
        updatedAt: refreshed.updatedAt,
      },
    };
  }

  if (name === "bind_post_to_flow") {
    const flowId = String(args.flowId || "").trim();
    let postId = String(args.postId || "").trim();
    const postUrl = args.postUrl ? String(args.postUrl).trim() : undefined;
    const activate = args.activate !== false;

    if (!flowId || (!postId && !postUrl)) {
      return { error: "flowId and either postId or postUrl are required." };
    }

    const row = db.select().from(flows).where(eq(flows.id, flowId)).get();
    if (!row) {
      return { error: `Flow not found: ${flowId}` };
    }

    let resolvedFromPermalink = false;
    if (!postId && postUrl) {
      const resolved = await resolveInstagramMediaIdFromUrl(
        postUrl,
        (args.accountId ? String(args.accountId).trim() : undefined) ||
          row.accountId ||
          undefined
      );
      if (!resolved.ok || !resolved.mediaId) {
        return {
          error:
            resolved.error ||
            "Could not auto-resolve postUrl to a numeric IG media_id.",
        };
      }
      postId = resolved.mediaId;
      resolvedFromPermalink = true;
    }

    const parsed = serializeFlow(row);
    const now = new Date().toISOString();
    const nextNodes = parsed.nodes.map((n) => {
      if (n.type !== "trigger") return n;
      const existingCtx = (n.data.postContext as PostContext | undefined) || {
        status: "live" as const,
      };
      return {
        ...n,
        data: {
          ...n.data,
          postId,
          postContext: {
            ...existingCtx,
            status: "live" as const,
            postId,
            ...(postUrl ? { postUrl } : {}),
          },
        },
      };
    });

    const nextName = row.name.replace(/^\[Upcoming\]\s*/i, "");
    const nextStatus = activate ? "active" : row.status;

    db.update(flows)
      .set({
        name: nextName,
        status: nextStatus,
        nodesJson: JSON.stringify(nextNodes),
        updatedAt: now,
      })
      .where(eq(flows.id, flowId))
      .run();

    db.update(smartLinks)
      .set({ postId })
      .where(eq(smartLinks.flowId, flowId))
      .run();

    return {
      ok: true,
      flowId,
      name: nextName,
      status: nextStatus,
      postStatus: "live",
      postId,
      postUrl: postUrl || null,
      resolvedFromPermalink,
      editorUrl: `${origin}/flows/${flowId}`,
    };
  }

  if (name === "get_learning_report") {
    const allFlows = db.select().from(flows).all().map(serializeFlow);
    const allRuns = db.select().from(executionLogs).all();
    const allLinks = db.select().from(smartLinks).all();
    const allContacts = db.select().from(contacts).all().map(serializeContact);
    const allEvents = db.select().from(attributionEvents).all();
    const allMemories = db
      .select()
      .from(playbookMemories)
      .orderBy(desc(playbookMemories.revenueCents))
      .all();

    return computeFlowLearningMetrics({
      flows: allFlows,
      runs: allRuns,
      smartLinks: allLinks,
      contacts: allContacts,
      events: allEvents,
      memories: allMemories,
    });
  }

  if (name === "save_playbook_win") {
    const signal = String(args.signal || "").trim();
    const pattern = String(args.pattern || "").trim();
    const winningReply = String(args.winningReply || "").trim();
    if (!signal || !pattern || !winningReply) {
      return { error: "signal, pattern, and winningReply are all required." };
    }
    const now = new Date().toISOString();
    const id = `mem-${crypto.randomUUID().slice(0, 8)}`;
    const revenueCents =
      typeof args.revenueCents === "number" && Number.isFinite(args.revenueCents)
        ? Math.max(0, Math.round(args.revenueCents))
        : 0;
    const conversions =
      typeof args.conversions === "number" && Number.isFinite(args.conversions)
        ? Math.max(1, Math.round(args.conversions))
        : 1;

    db.insert(playbookMemories)
      .values({
        id,
        signal,
        pattern,
        winningReply,
        sourceFlowId: args.sourceFlowId ? String(args.sourceFlowId) : null,
        sourceContactId: args.sourceContactId
          ? String(args.sourceContactId)
          : null,
        revenueCents,
        conversions,
        uses: 0,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    return {
      ok: true,
      id,
      signal,
      pattern,
      winningReply,
      revenueCents,
      conversions,
    };
  }

  if (name === "optimize_flow") {
    const flowId = String(args.flowId || "").trim();
    if (!flowId) {
      return { error: "flowId is required." };
    }
    const row = db.select().from(flows).where(eq(flows.id, flowId)).get();
    if (!row) {
      return { error: `Flow not found: ${flowId}` };
    }

    const parsed = serializeFlow(row);
    const { nodes: nextNodes, changes } = applyFlowOptimization(parsed.nodes, {
      openerMessage: args.openerMessage ? String(args.openerMessage) : undefined,
      deliveryMessage: args.deliveryMessage
        ? String(args.deliveryMessage)
        : undefined,
      publicReplies: Array.isArray(args.publicReplies)
        ? args.publicReplies.map(String)
        : undefined,
    });

    if (changes.length > 0) {
      db.update(flows)
        .set({
          nodesJson: JSON.stringify(nextNodes),
          updatedAt: new Date().toISOString(),
        })
        .where(eq(flows.id, flowId))
        .run();
    }

    let safetyCalibrated = false;
    let updatedPolicy = null;
    if (args.autoCalibrateSafety === true) {
      const current = getSafetyPolicy();
      updatedPolicy = setSafetyPolicy({
        maxDmsPerHour: Math.max(20, Math.round(current.maxDmsPerHour * 0.8)),
        jitterMinSec: Math.min(30, current.jitterMinSec + 2),
        jitterMaxSec: Math.min(60, current.jitterMaxSec + 4),
        requireWarmOpener: true,
      });
      safetyCalibrated = true;
    }

    return {
      ok: true,
      flowId,
      changes,
      safetyCalibrated,
      ...(updatedPolicy ? { policy: updatedPolicy } : {}),
    };
  }

  if (name === "run_learning_cycle") {
    const mode = args.mode === "auto" ? "auto" : "suggest";
    return runAutonomousLearningCycle({ mode });
  }

  if (name === "manage_learning_run") {
    const action = String(args.action || "");
    const runId = String(args.runId || "").trim();
    if (!runId) return { error: "runId is required." };
    if (action === "apply") return applyLearningRun(runId);
    if (action === "rollback") return rollbackLearningRun(runId);
    if (action === "dismiss") return dismissLearningRun(runId);
    return { error: `Unknown action: ${action}` };
  }

  if (name === "get_revenue") {
    const days = Number(args.days) || 30;
    const cutoff = Date.now() - days * 86400000;
    const postId = args.postId ? String(args.postId) : null;
    const flowId = args.flowId ? String(args.flowId) : null;

    const events = db
      .select()
      .from(attributionEvents)
      .orderBy(desc(attributionEvents.createdAt))
      .all()
      .filter((e) => new Date(e.createdAt).getTime() >= cutoff)
      .filter((e) => (!postId ? true : e.postId === postId))
      .filter((e) => (!flowId ? true : e.flowId === flowId));

    const clicks = events.filter((e) => e.eventType === "click").length;
    const installs = events.filter((e) => e.eventType === "install").length;
    const trials = events.filter((e) => e.eventType === "trial_started").length;
    const purchases = events.filter((e) => e.eventType === "purchase").length;
    const revenueCents = events.reduce((s, e) => s + e.revenueCents, 0);

    return {
      windowDays: days,
      filter: { postId, flowId },
      clicks,
      installs,
      trials,
      purchases,
      revenueUsd: Number((revenueCents / 100).toFixed(2)),
      trialToPaidRatePct:
        trials > 0 ? Math.min(100, Math.round((purchases / trials) * 100)) : 0,
    };
  }

  if (name === "top_posts") {
    const limit = Number(args.limit) || 10;
    const allFlows = db.select().from(flows).all();
    const flowMap = new Map(allFlows.map((f) => [f.id, f.name]));
    const events = db.select().from(attributionEvents).all();

    const groups = new Map<
      string,
      {
        postId: string;
        flowName: string;
        clicks: number;
        installs: number;
        trials: number;
        purchases: number;
        revenueCents: number;
      }
    >();

    for (const ev of events) {
      const key = ev.postId || ev.flowId || "direct";
      const curr = groups.get(key) ?? {
        postId: key,
        flowName: ev.flowId ? flowMap.get(ev.flowId) ?? "Unlinked" : "Direct",
        clicks: 0,
        installs: 0,
        trials: 0,
        purchases: 0,
        revenueCents: 0,
      };
      if (ev.eventType === "click") curr.clicks += 1;
      if (ev.eventType === "install") curr.installs += 1;
      if (ev.eventType === "trial_started") curr.trials += 1;
      if (ev.eventType === "purchase") curr.purchases += 1;
      curr.revenueCents += ev.revenueCents;
      groups.set(key, curr);
    }

    const ranked = Array.from(groups.values())
      .sort((a, b) => b.revenueCents - a.revenueCents)
      .slice(0, limit)
      .map((p) => ({
        postId: p.postId,
        flowName: p.flowName,
        clicks: p.clicks,
        installs: p.installs,
        trials: p.trials,
        purchases: p.purchases,
        revenueUsd: Number((p.revenueCents / 100).toFixed(2)),
      }));

    return { count: ranked.length, posts: ranked };
  }

  if (name === "export_contacts") {
    const tag = args.tag ? String(args.tag).toLowerCase() : null;
    const channel = args.channel ? String(args.channel) : null;
    const limit = Number(args.limit) || 50;

    const list = db
      .select()
      .from(contacts)
      .orderBy(desc(contacts.lastActiveAt))
      .all()
      .map(serializeContact)
      .filter((c) => (!channel ? true : c.channel === channel))
      .filter((c) => (!tag ? true : c.tags.some((t) => t.toLowerCase() === tag)))
      .slice(0, limit)
      .map((c) => ({
        id: c.id,
        name: `${c.firstName} ${c.lastName}`.trim(),
        username: c.username,
        channel: c.channel,
        tags: c.tags,
        ltvUsd: Number(c.customFields.ltv_usd || 0),
        customFields: c.customFields,
        lastActiveAt: c.lastActiveAt,
      }));

    return { count: list.length, contacts: list };
  }

  if (name === "simulate_inbound") {
    const contactId = String(args.contactId || "");
    const eventType = String(args.eventType || "dm") as
      | "comment"
      | "dm"
      | "story_reply"
      | "tt_comment"
      | "tt_dm";
    const text = String(args.text || "");
    const flowId = args.flowId ? String(args.flowId) : undefined;
    return runSimulation({
      contactId,
      eventType,
      text,
      flowId,
      publicBaseUrl: origin,
    });
  }

  throw new Error(`Unknown MCP tool: ${name}`);
}

export async function GET(request: Request) {
  const origin =
    resolvePublicBaseUrl(request, process.env.APP_PUBLIC_URL) ||
    new URL(request.url).origin;
  return NextResponse.json({
    name: "appchat-mcp",
    version: "2.0.0",
    protocol: "JSON-RPC 2.0 (Streamable HTTP MCP)",
    endpoint: `${origin}/api/mcp`,
    toolCount: MCP_TOOLS.length,
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}

export async function POST(request: Request) {
  const origin =
    resolvePublicBaseUrl(request, process.env.APP_PUBLIC_URL) ||
    new URL(request.url).origin;
  let body: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 }
    );
  }

  const id = body.id ?? null;

  try {
    if (body.method === "initialize") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "appchat-mcp", version: "2.0.0" },
        },
      });
    }

    if (body.method === "tools/list") {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { tools: MCP_TOOLS },
      });
    }

    if (body.method === "tools/call") {
      const toolName = String(body.params?.name || "");
      const toolArgs = (body.params?.arguments || {}) as Record<string, unknown>;
      const output = await handleToolCall(toolName, toolArgs, origin);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
        },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${body.method}` },
    });
  } catch (err) {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : "Tool execution failed",
      },
    });
  }
}
