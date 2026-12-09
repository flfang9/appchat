import type { ChannelType, FlowEdge, FlowNode } from "./types";

export type PostAutomationStatus = "upcoming" | "live";
export type PostAutomationGoal =
  | "app_download"
  | "waitlist"
  | "coaching_qualify"
  | "lead_magnet";
export type PostAutomationTone = "casual" | "founder" | "direct";

export interface PostContext {
  status: PostAutomationStatus;
  postId?: string;
  postUrl?: string;
  topic?: string;
  hook?: string;
  caption?: string;
  transcript?: string;
  goal?: PostAutomationGoal;
  appName?: string;
}

export interface PostAutomationInput {
  postStatus?: PostAutomationStatus;
  postId?: string;
  postUrl?: string;
  postTitle?: string;
  topic?: string;
  caption?: string;
  transcript?: string;
  hook?: string;
  keyword?: string;
  keywords?: string[];
  excludeKeywords?: string[];
  appName?: string;
  channel?: ChannelType;
  goal?: PostAutomationGoal;
  iosUrl?: string;
  androidUrl?: string;
  url?: string;
  trackedUrl?: string;
  tone?: PostAutomationTone;
  warmOpener?: boolean;
  winningOpenerHint?: string;
  publicReplies?: string[];
  openerText?: string;
  deliverText?: string;
  buttonLabel?: string;
}

export interface PostAutomationGraph {
  name: string;
  description: string;
  channel: ChannelType;
  postStatus: PostAutomationStatus;
  postId: string | null;
  keyword: string;
  keywords: string[];
  topic: string;
  goal: PostAutomationGoal;
  preferredMode: "simple" | "canvas";
  postContext: PostContext;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

const KEYWORD_STOP_WORDS = new Set([
  "BELOW",
  "DOWN",
  "HERE",
  "NOW",
  "ME",
  "US",
  "THE",
  "THIS",
  "THAT",
  "FOR",
  "WITH",
  "YOUR",
  "AND",
  "YOU",
  "IT",
  "TO",
  "IF",
  "IN",
  "ON",
  "OF",
  "OR",
  "SO",
  "MY",
  "WE",
  "WORD",
  "BELOW!",
  "COMMENT",
  "COMMENTS",
]);

/**
 * Extracts a likely trigger keyword from a video caption, script, or transcript
 * (e.g. `comment "START"`, `drop MAP below`, `type GUIDE`, `reply with APP`).
 */
export function extractKeywordFromPostContext(text: string): string {
  if (!text || !text.trim()) return "LINK";

  // 1. Quoted CTA word right after a trigger verb has highest precision
  const quotedPatterns = [
    /\b(?:comment|drop|type|reply(?:\s+with)?|dm(?:\s+me)?|send(?:\s+me)?)\s+(?:the\s+word\s+)?["'“”]([a-zA-Z0-9_-]{2,20})["'“”]/i,
  ];
  for (const re of quotedPatterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const candidate = m[1].trim().toUpperCase();
      if (!KEYWORD_STOP_WORDS.has(candidate)) return candidate;
    }
  }

  // 2. Unquoted CTA word after verb: `comment START`, `drop MAP below`, `type LINK`
  const unquotedPatterns = [
    /\b(?:comment|drop|type|reply\s+with|dm\s+me)\s+(?:the\s+word\s+)?([a-zA-Z0-9_-]{2,20})\b/gi,
  ];
  for (const re of unquotedPatterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const candidate = (match[1] || "").trim().toUpperCase();
      if (candidate.length >= 2 && !KEYWORD_STOP_WORDS.has(candidate)) {
        return candidate;
      }
    }
  }

  return "LINK";
}

export function truncateAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(maxLen * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:\-–—\s]+$/, "")}…`;
}

function inferTopic(input: PostAutomationInput): string {
  const explicit = (input.topic || input.postTitle || "").trim();
  if (explicit) return truncateAtWordBoundary(explicit, 70);

  const rawSource = (input.hook || input.caption || input.transcript || "").trim();
  if (rawSource) {
    const firstLine = rawSource
      .split(/[\n.!?]+/)
      .map((s) => s.replace(/#\S+/g, "").trim())
      .find((s) => s.length >= 6);
    if (firstLine) {
      return truncateAtWordBoundary(firstLine, 60);
    }
  }

  if (input.appName?.trim()) return input.appName.trim();
  return "this video";
}

function openerGreeting(tone: PostAutomationTone): string {
  if (tone === "direct") return "{Hey|Hi} {{first_name}} —";
  if (tone === "founder") return "{Hey|Hi} {{first_name}}! Appreciate you watching —";
  return "{Hey|Hi|Yo} {{first_name}}!";
}

function ctaLabelForGoal(goal: PostAutomationGoal, appName?: string): string {
  if (goal === "coaching_qualify") return "Book Strategy Call";
  if (goal === "waitlist") return appName ? `Join ${appName} Waitlist` : "Join the Waitlist";
  if (goal === "lead_magnet") return "Open Resource";
  return appName ? `Try ${appName}` : "Download App";
}

export function buildPostAutomationGraph(
  input: PostAutomationInput
): PostAutomationGraph {
  const channel: ChannelType = input.channel === "tiktok" ? "tiktok" : "instagram";
  const isTT = channel === "tiktok";
  const cleanedPostId = input.postId?.trim() || "";
  const postStatus: PostAutomationStatus =
    input.postStatus ?? (cleanedPostId ? "live" : "upcoming");
  const goal: PostAutomationGoal = input.goal ?? "app_download";
  const tone: PostAutomationTone = input.tone ?? "casual";
  const warmOpener = input.warmOpener !== false;

  const combinedText = [input.caption, input.transcript, input.hook]
    .filter(Boolean)
    .join("\n");

  const normalizedKeywords = Array.from(
    new Set(
      [
        ...(Array.isArray(input.keywords) ? input.keywords : []),
        ...(input.keyword?.trim() ? [input.keyword] : []),
      ]
        .map((k) => String(k || "").trim().toUpperCase())
        .filter(Boolean)
    )
  );
  const keywords =
    normalizedKeywords.length > 0
      ? normalizedKeywords
      : [extractKeywordFromPostContext(combinedText).toUpperCase()];
  const keyword = keywords[0];

  const excludeKeywords = Array.isArray(input.excludeKeywords)
    ? input.excludeKeywords.map((k) => String(k || "").trim()).filter(Boolean)
    : [];

  const topic = inferTopic(input);
  const appName = input.appName?.trim() || undefined;
  const targetUrl =
    input.trackedUrl?.trim() ||
    input.iosUrl?.trim() ||
    input.url?.trim() ||
    "https://apps.apple.com";
  const androidUrl = input.androidUrl?.trim() || undefined;

  const postContext: PostContext = {
    status: postStatus,
    ...(cleanedPostId ? { postId: cleanedPostId } : {}),
    ...(input.postUrl?.trim() ? { postUrl: input.postUrl.trim() } : {}),
    topic,
    ...(input.hook?.trim() ? { hook: input.hook.trim() } : {}),
    ...(input.caption?.trim() ? { caption: input.caption.trim() } : {}),
    ...(input.transcript?.trim()
      ? { transcript: input.transcript.trim() }
      : {}),
    goal,
    ...(appName ? { appName } : {}),
  };

  const shortTopic = truncateAtWordBoundary(topic, 40);
  const statusTag = postStatus === "upcoming" ? "[Upcoming] " : "";
  const name = `${statusTag}${isTT ? "TikTok" : "IG"} "${keyword}" — ${shortTopic}`;
  const description =
    postStatus === "upcoming"
      ? `Pre-built for upcoming post (${topic}). Ready to bind postId when published.`
      : `Context-aware automation for post ${cleanedPostId} (${topic}).`;

  const customPublicReplies = Array.isArray(input.publicReplies)
    ? input.publicReplies.map((r) => String(r || "").trim()).filter(Boolean)
    : [];
  const publicReplies =
    customPublicReplies.length > 0
      ? customPublicReplies
      : [
          `{Just sent|Dropped} you the details on ${shortTopic} in DMs! ✨`,
          `Check your inbox — sent over what I mentioned in the video {🙌|🚀}`,
          `{Sent!|Just DM'd you!} Let me know what you think about ${shortTopic}`,
        ];

  const triggerNode: FlowNode = {
    id: "post-trig",
    type: "trigger",
    position: { x: 40, y: 150 },
    data: {
      label: `${isTT ? "TikTok" : "IG"} Comment: ${keywords.join(" / ")}`,
      triggerType: isTT ? "tt_comment" : "ig_comment",
      keywords,
      ...(excludeKeywords.length > 0 ? { excludeKeywords } : {}),
      matchMode: "contains",
      fuzzyMatch: true,
      cooldownHours: 24,
      postId: postStatus === "live" && cleanedPostId ? cleanedPostId : "any",
      postCaption: input.caption?.trim() || topic,
      publicReplies,
      publicReply: publicReplies[0],
      postContext,
    },
  };

  const greeting = openerGreeting(tone);
  const openerHint = input.winningOpenerHint?.trim();

  if (goal === "coaching_qualify") {
    const aiContextBlock = [
      `Video topic: ${topic}`,
      input.hook?.trim() ? `Video hook: ${input.hook.trim()}` : "",
      input.caption?.trim() ? `Caption: ${input.caption.trim().slice(0, 400)}` : "",
      input.transcript?.trim()
        ? `Transcript excerpt: ${input.transcript.trim().slice(0, 500)}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const nodes: FlowNode[] = [
      triggerNode,
      {
        id: "post-warm",
        type: "message",
        position: { x: 380, y: 140 },
        data: {
          label: "Warm Opener (Linkless)",
          text: `${greeting} Saw your "${keyword}" comment on ${shortTopic}. Are you looking to get started right away or just exploring?`,
          buttons: [
            {
              id: "b-ready",
              label: "Ready to apply",
              type: "quick_reply",
            },
          ],
        },
      },
      {
        id: "post-delay",
        type: "delay",
        position: { x: 740, y: 170 },
        data: {
          label: "Humanized Pause",
          duration: 4,
          unit: "seconds",
        },
      },
      {
        id: "post-cond",
        type: "condition",
        position: { x: 1020, y: 140 },
        data: {
          label: "Qualify Intent",
          field: "last_message",
          operator: "contains",
          value: "ready",
        },
      },
      {
        id: "post-tag",
        type: "action",
        position: { x: 1360, y: 30 },
        data: {
          label: "Tag #qualified-lead",
          actionType: "add_tag",
          tag: "qualified-lead",
        },
      },
      {
        id: "post-book",
        type: "message",
        position: { x: 1680, y: 20 },
        data: {
          label: "Send Booking Link",
          text: `{Love it|Awesome}, {{first_name}}! Grab a slot below and we'll walk through ${shortTopic} together:`,
          buttons: [
            {
              id: "b-book",
              label: ctaLabelForGoal(goal, appName),
              type: "url",
              url: targetUrl,
            },
          ],
        },
      },
      {
        id: "post-ai",
        type: "ai_reply",
        position: { x: 1360, y: 270 },
        data: {
          label: "AI Discovery Q&A",
          systemPrompt: `You are replying 1:1 to a viewer who commented "${keyword}" on a video.\n${aiContextBlock}\nKeep your reply under 2 short sentences, warm, and ask one clarifying question.`,
          fallbackText: `{No rush|Totally fair}, {{first_name}}! What part of ${shortTopic} are you most curious about right now?`,
          ctaLabel: ctaLabelForGoal(goal, appName),
          ctaUrl: targetUrl,
        },
      },
    ];

    const edges: FlowEdge[] = [
      { id: "pe1", source: "post-trig", target: "post-warm", animated: true },
      {
        id: "pe2",
        source: "post-warm",
        sourceHandle: "b-ready",
        target: "post-delay",
        animated: true,
        label: "Replied",
      },
      { id: "pe3", source: "post-delay", target: "post-cond", animated: true },
      {
        id: "pe4",
        source: "post-cond",
        sourceHandle: "true",
        target: "post-tag",
        animated: true,
        label: "Yes",
      },
      { id: "pe5", source: "post-tag", target: "post-book", animated: true },
      {
        id: "pe6",
        source: "post-cond",
        sourceHandle: "false",
        target: "post-ai",
        animated: true,
        label: "No",
      },
    ];

    return {
      name,
      description,
      channel,
      postStatus,
      postId: cleanedPostId || null,
      keyword,
      keywords,
      topic,
      goal,
      preferredMode: "canvas",
      postContext,
      nodes,
      edges,
    };
  }

  const ctaLabel =
    input.buttonLabel?.trim() || ctaLabelForGoal(goal, appName);
  const deliveryCopy =
    input.deliverText?.trim() ||
    (goal === "waitlist"
      ? `{Awesome|Here you go} {{first_name}}! Tap below to lock in early access${appName ? ` to ${appName}` : ""}:`
      : goal === "lead_magnet"
        ? `{Awesome|Here you go} {{first_name}}! Here is the ${shortTopic} resource from the video:`
        : `{Awesome|Here you go} {{first_name}}! Tap below to grab ${appName || "the app"} (auto-routes iOS & Android):`);

  if (warmOpener) {
    const nodes: FlowNode[] = [
      triggerNode,
      {
        id: "post-warm",
        type: "message",
        position: { x: 400, y: 130 },
        data: {
          label: "Warm Opener (Linkless)",
          text:
            input.openerText?.trim() ||
            openerHint ||
            `${greeting} Saw your "${keyword}" comment on ${shortTopic} — want me to send over the link?`,
          buttons: [
            {
              id: "b-warm",
              label: "Yes, send it!",
              type: "quick_reply",
            },
          ],
        },
      },
      {
        id: "post-deliver",
        type: "message",
        position: { x: 760, y: 130 },
        data: {
          label: "Deliver Tracked Link",
          text: deliveryCopy,
          ...(androidUrl ? { androidUrl } : {}),
          buttons: [
            {
              id: "b-url",
              label: ctaLabel,
              type: "url",
              url: targetUrl,
            },
          ],
        },
      },
    ];

    const edges: FlowEdge[] = [
      { id: "pe1", source: "post-trig", target: "post-warm", animated: true },
      {
        id: "pe2",
        source: "post-warm",
        sourceHandle: "b-warm",
        target: "post-deliver",
        animated: true,
        label: "Tapped",
      },
    ];

    return {
      name,
      description,
      channel,
      postStatus,
      postId: cleanedPostId || null,
      keyword,
      keywords,
      topic,
      goal,
      preferredMode: "simple",
      postContext,
      nodes,
      edges,
    };
  }

  const nodes: FlowNode[] = [
    triggerNode,
    {
      id: "post-deliver",
      type: "message",
      position: { x: 420, y: 130 },
      data: {
        label: "Direct DM Delivery",
        text:
          input.deliverText?.trim() ||
          `${greeting} Saw your "${keyword}" comment on ${shortTopic} — ${deliveryCopy}`,
        ...(androidUrl ? { androidUrl } : {}),
        buttons: [
          {
            id: "b-url",
            label: ctaLabel,
            type: "url",
            url: targetUrl,
          },
        ],
      },
    },
  ];

  const edges: FlowEdge[] = [
    { id: "pe1", source: "post-trig", target: "post-deliver", animated: true },
  ];

  return {
    name,
    description,
    channel,
    postStatus,
    postId: cleanedPostId || null,
    keyword,
    keywords,
    topic,
    goal,
    preferredMode: "simple",
    postContext,
    nodes,
    edges,
  };
}
