import crypto from "node:crypto";
import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import {
  attributionEvents,
  contacts,
  flows,
  smartLinks,
} from "@/db/schema";
import { formatCurrency } from "@/lib/attribution";
import { serializeContact } from "@/lib/serializers";

const MCP_TOOLS = [
  {
    name: "create_campaign",
    description:
      "Create and activate an Instagram or TikTok Comment-to-DM (or DM keyword) campaign with 3 anti-spam rotating public replies, typo-tolerant fuzzy matching, 24h cooldown, and a tracked smart app link.",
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
        dmText: {
          type: "string",
          description: "Optional custom DM copy (supports {{first_name}})",
        },
        activate: {
          type: "boolean",
          description: "Set flow status to active immediately (default true)",
        },
      },
      required: ["keyword", "url"],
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
        flowId: { type: "string", description: "Filter by FlowChat flow ID" },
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
      "Export CRM contacts with handles, tags, and attributed LTV (filterable by tag such as paid-subscriber, trial-started, or vip).",
    inputSchema: {
      type: "object",
      properties: {
        tag: { type: "string", description: "Optional tag filter" },
        channel: { type: "string", enum: ["instagram", "tiktok"] },
        limit: { type: "number", description: "Max contacts (default 50)" },
      },
    },
  },
];

function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  origin: string
): unknown {
  if (name === "create_campaign") {
    const kw = String(args.keyword || "APP").trim().toUpperCase();
    const iosUrl = String(args.iosUrl || args.url || "https://apps.apple.com").trim();
    const androidUrl = args.androidUrl ? String(args.androidUrl).trim() : "";
    const fallbackUrl = String(args.url || iosUrl).trim();
    const channel = args.channel === "tiktok" ? "tiktok" : "instagram";
    const postId = args.postId ? String(args.postId) : null;
    const activate = args.activate !== false;
    const now = new Date().toISOString();

    const flowId = `flow-${crypto.randomUUID().slice(0, 8)}`;
    const linkCode = `fc_${crypto.randomUUID().slice(0, 6)}`;
    const trackedUrl = `${origin}/l/${linkCode}`;
    const flowName =
      (args.name ? String(args.name) : "") ||
      `${channel === "tiktok" ? "TikTok" : "IG"} "${kw}" → App Funnel`;

    db.insert(smartLinks)
      .values({
        code: linkCode,
        flowId,
        postId,
        contactId: null,
        label: flowName,
        iosUrl,
        androidUrl,
        fallbackUrl,
        clicks: 0,
        createdAt: now,
      })
      .run();

    const dmText =
      (args.dmText ? String(args.dmText) : "") ||
      `Hey {{first_name}}! 👋 Saw your "${kw}" comment — here's your direct link:`;

    const nodes = [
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
            "Just sent it to your DMs! Check your inbox ✨",
            "Dropped the link in your DMs 🙌",
            "Sent! Let me know what you think 🚀",
          ],
          publicReply: "Just sent it to your DMs! Check your inbox ✨",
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

    const edges = [
      { id: "me1", source: "mcp-trig", target: "mcp-tag", animated: true },
      { id: "me2", source: "mcp-tag", target: "mcp-msg", animated: true },
    ];

    db.insert(flows)
      .values({
        id: flowId,
        name: flowName,
        description: `Created via MCP · Comment ${kw} → Tracked link ${trackedUrl}`,
        channel,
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
      smartLinkCode: linkCode,
      smartLinkUrl: trackedUrl,
      editorUrl: `${origin}/flows/${flowId}`,
    };
  }

  if (name === "get_revenue") {
    const postId = args.postId ? String(args.postId) : null;
    const flowId = args.flowId ? String(args.flowId) : null;
    const days = typeof args.days === "number" ? args.days : 30;
    const cutoff = Date.now() - days * 86400 * 1000;

    const events = db
      .select()
      .from(attributionEvents)
      .all()
      .filter((e) => {
        if (new Date(e.createdAt).getTime() < cutoff) return false;
        if (postId && e.postId !== postId) return false;
        if (flowId && e.flowId !== flowId) return false;
        return true;
      });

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
      revenueCents,
      revenueFormatted: formatCurrency(revenueCents),
    };
  }

  if (name === "top_posts") {
    const limit = typeof args.limit === "number" ? args.limit : 10;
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
      .map((r) => ({ ...r, revenueFormatted: formatCurrency(r.revenueCents) }));

    return { posts: ranked };
  }

  if (name === "export_contacts") {
    const tag = args.tag ? String(args.tag).toLowerCase() : null;
    const channel = args.channel ? String(args.channel) : null;
    const limit = typeof args.limit === "number" ? args.limit : 50;

    const rows = db
      .select()
      .from(contacts)
      .orderBy(desc(contacts.lastActiveAt))
      .all()
      .map(serializeContact)
      .filter((c) => {
        if (tag && !c.tags.some((t) => t.toLowerCase() === tag)) return false;
        if (channel && c.channel !== channel) return false;
        return true;
      })
      .slice(0, limit);

    return { count: rows.length, contacts: rows };
  }

  throw new Error(`Unknown MCP tool: ${name}`);
}

export async function GET() {
  return NextResponse.json({
    name: "flowchat-mcp",
    version: "1.0.0",
    protocol: "MCP JSON-RPC 2.0 (Streamable HTTP)",
    tools: MCP_TOOLS.map((t) => t.name),
  });
}

export async function POST(request: Request) {
  let rpc: {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  try {
    rpc = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 }
    );
  }

  const id = rpc.id ?? null;
  const method = rpc.method || "";

  if (method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "flowchat-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const params = rpc.params || {};
    const toolName = String(params.name || "");
    const toolArgs = (params.arguments || {}) as Record<string, unknown>;
    const origin = new URL(request.url).origin;

    try {
      const output = handleToolCall(toolName, toolArgs, origin);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
        },
      });
    } catch (err) {
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        error: {
          code: -32602,
          message: err instanceof Error ? err.message : "Tool execution failed",
        },
      });
    }
  }

  return NextResponse.json({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}
