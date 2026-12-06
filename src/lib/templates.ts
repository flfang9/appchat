import type { ChannelType, FlowEdge, FlowNode } from "./types";

export interface FlowTemplate {
  id: string;
  name: string;
  tagline: string;
  description: string;
  channel: ChannelType;
  badge: string;
  preferredMode: "simple" | "canvas";
  accent: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "tpl-comment-app-link",
    name: "Comment → App Link",
    tagline: "2-step warm opener + Spintax + OS-aware app link",
    description:
      "ManyChat-style Comment-to-DM funnel. Replies publicly with rotating copy, sends a linkless warm opener first, and delivers your tracked iOS/Android link after they tap.",
    channel: "instagram",
    badge: "Simple Mode",
    preferredMode: "simple",
    accent: "from-zinc-900 to-zinc-700",
    nodes: [
      {
        id: "t1",
        type: "trigger",
        position: { x: 60, y: 120 },
        data: {
          label: "IG Comment: APP",
          triggerType: "ig_comment",
          keywords: ["APP", "LINK"],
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
        id: "m1",
        type: "message",
        position: { x: 420, y: 100 },
        data: {
          label: "Warm Opener (Linkless)",
          text: "{Hey|Hi|Yo} {{first_name}}! Saw your comment — want me to send over the app link?",
          buttons: [
            { id: "b-warm", label: "Yes, send it!", type: "quick_reply" },
          ],
        },
      },
      {
        id: "m2",
        type: "message",
        position: { x: 780, y: 100 },
        data: {
          label: "Deliver App Link",
          text: "{Awesome|Here you go} {{first_name}}! Tap below to grab the app (auto-routes iOS & Android):",
          buttons: [
            {
              id: "b-url",
              label: "Download App",
              type: "url",
              url: "https://apps.apple.com/app/id000000000",
            },
          ],
        },
      },
    ],
    edges: [
      { id: "e1", source: "t1", target: "m1", animated: true },
      {
        id: "e2",
        source: "m1",
        sourceHandle: "b-warm",
        target: "m2",
        animated: true,
        label: "Tapped",
      },
    ],
  },
  {
    id: "tpl-coaching-funnel",
    name: "High-Ticket Sales / Coaching Funnel",
    tagline: "Warm opener → Qualify intent → AI Q&A or Booking + CRM tag",
    description:
      "Multi-branch qualification flow built for Canvas Mode. Warms up commenters, qualifies buying intent, tags #qualified-lead for booking links, and routes questions to AI Smart Reply.",
    channel: "instagram",
    badge: "Canvas Mode",
    preferredMode: "canvas",
    accent: "from-zinc-950 to-emerald-700",
    nodes: [
      {
        id: "c-trig",
        type: "trigger",
        position: { x: 40, y: 180 },
        data: {
          label: "IG Comment: APPLY",
          triggerType: "ig_comment",
          keywords: ["APPLY", "COACH", "SCALE"],
          matchMode: "contains",
          fuzzyMatch: true,
          cooldownHours: 24,
          publicReplies: [
            "Sent you a quick DM! 🙌",
            "Check your inbox — just messaged you ✨",
            "Just reached out in DMs!",
          ],
          publicReply: "Sent you a quick DM! 🙌",
        },
      },
      {
        id: "c-warm",
        type: "message",
        position: { x: 380, y: 160 },
        data: {
          label: "Warm Opener",
          text: "{Hey|Hi} {{first_name}}! Appreciate the comment. Are you looking for 1:1 coaching right now or just exploring?",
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
        id: "c-delay",
        type: "delay",
        position: { x: 740, y: 190 },
        data: {
          label: "Humanized Pause",
          duration: 4,
          unit: "seconds",
        },
      },
      {
        id: "c-cond",
        type: "condition",
        position: { x: 1020, y: 160 },
        data: {
          label: "Qualify Intent",
          field: "last_message",
          operator: "contains",
          value: "ready",
        },
      },
      {
        id: "c-tag",
        type: "action",
        position: { x: 1360, y: 40 },
        data: {
          label: "Tag Qualified Lead",
          actionType: "add_tag",
          tag: "qualified-lead",
        },
      },
      {
        id: "c-book",
        type: "message",
        position: { x: 1680, y: 20 },
        data: {
          label: "Send Booking Link",
          text: "{Love it|Awesome}, {{first_name}}! Grab a 15-min strategy slot below and we'll map out your game plan:",
          buttons: [
            {
              id: "b-cal",
              label: "Book Strategy Call",
              type: "url",
              url: "https://example.com/book",
            },
          ],
        },
      },
      {
        id: "c-ai",
        type: "ai_reply",
        position: { x: 1360, y: 280 },
        data: {
          label: "AI Discovery Q&A",
          systemPrompt:
            "You are a concise, warm coaching advisor. Answer the prospect's question, ask one clarifying question about their main bottleneck, and invite them to book a call when ready.",
          fallbackText:
            "{No rush|Totally fair}, {{first_name}}! What's the biggest bottleneck you're working through right now? Happy to share a quick breakdown.",
          ctaLabel: "See Case Studies",
          ctaUrl: "https://example.com/results",
        },
      },
    ],
    edges: [
      { id: "ce1", source: "c-trig", target: "c-warm", animated: true },
      {
        id: "ce2",
        source: "c-warm",
        sourceHandle: "b-ready",
        target: "c-delay",
        animated: true,
        label: "Replied",
      },
      { id: "ce3", source: "c-delay", target: "c-cond", animated: true },
      {
        id: "ce4",
        source: "c-cond",
        sourceHandle: "true",
        target: "c-tag",
        animated: true,
        label: "Yes",
      },
      { id: "ce5", source: "c-tag", target: "c-book", animated: true },
      {
        id: "ce6",
        source: "c-cond",
        sourceHandle: "false",
        target: "c-ai",
        animated: true,
        label: "No",
      },
    ],
  },
  {
    id: "tpl-tt-viral-comment",
    name: "TikTok Viral Comment → DM Funnel",
    tagline: "TikTok Comment LINK → Public Reply + Auto-DM",
    description:
      "Capture high-intent TikTok commenters automatically with rotating public replies and instant DM link delivery.",
    channel: "tiktok",
    badge: "TikTok",
    preferredMode: "simple",
    accent: "from-zinc-800 to-zinc-600",
    nodes: [
      {
        id: "tt1",
        type: "trigger",
        position: { x: 60, y: 140 },
        data: {
          label: "TikTok Video Comment",
          triggerType: "tt_comment",
          keywords: ["LINK", "APP", "HOW"],
          matchMode: "contains",
          fuzzyMatch: true,
          cooldownHours: 24,
          publicReplies: [
            "Sent you the link in DMs! 🔥",
            "Check your inbox — just dropped it!",
          ],
          publicReply: "Sent you the link in DMs! 🔥",
        },
      },
      {
        id: "tt3",
        type: "message",
        position: { x: 420, y: 110 },
        data: {
          label: "Send TikTok DM",
          text: "{Hey|Hi} {{first_name}}! Thanks for commenting on the TikTok 🙌 Here's the exact link you asked for:",
          buttons: [
            {
              id: "b-tt-link",
              label: "Grab the Link",
              type: "url",
              url: "https://example.com/tiktok-link",
            },
          ],
        },
      },
    ],
    edges: [{ id: "te1", source: "tt1", target: "tt3", animated: true }],
  },
  {
    id: "tpl-ig-story-waitlist",
    name: "Story Reply → Waitlist Capture",
    tagline: "Story Reply 🔥 → Save Source + Confirm Spot",
    description:
      "Instantly respond to Instagram Story reactions, record the lead source in CRM, and confirm their early-access spot.",
    channel: "instagram",
    badge: "Story",
    preferredMode: "canvas",
    accent: "from-zinc-800 to-zinc-600",
    nodes: [
      {
        id: "s1",
        type: "trigger",
        position: { x: 40, y: 140 },
        data: {
          label: "Story Reply",
          triggerType: "story_reply",
          keywords: ["🔥", "IN", "WAITLIST"],
          matchMode: "contains",
        },
      },
      {
        id: "s2",
        type: "action",
        position: { x: 380, y: 140 },
        data: {
          label: "Set Source = Story",
          actionType: "set_field",
          fieldKey: "source",
          fieldValue: "ig_story",
        },
      },
      {
        id: "s3",
        type: "message",
        position: { x: 690, y: 120 },
        data: {
          label: "Waitlist Confirmation",
          text: "Appreciate you {{first_name}}! 🔥 You're officially on the early-access list. I'll DM you first when doors open!",
          buttons: [],
        },
      },
    ],
    edges: [
      { id: "se1", source: "s1", target: "s2", animated: true },
      { id: "se2", source: "s2", target: "s3", animated: true },
    ],
  },
];
