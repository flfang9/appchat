import type { ChannelType, FlowEdge, FlowNode } from "./types";

export interface FlowTemplate {
  id: string;
  name: string;
  tagline: string;
  description: string;
  channel: ChannelType;
  badge: string;
  accent: string;
  preferredMode?: "simple" | "canvas";
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "tpl-ig-app-subscription",
    name: "Reel Comment → Mobile App Subscription Funnel",
    tagline: "Comment APP → 2-Step Warm Opener → iOS/Android Smart Link → MRR",
    description:
      "Built for subscription mobile apps (Adapty, RevenueCat, Superwall). Uses anti-ban rotating replies, a linkless warm opener, and auto-minted per-commenter deep links.",
    channel: "instagram",
    badge: "App Revenue",
    accent: "from-emerald-500 to-teal-600",
    preferredMode: "simple",
    nodes: [
      {
        id: "app-t1",
        type: "trigger",
        position: { x: 40, y: 140 },
        data: {
          label: "IG Reel Comment: APP",
          triggerType: "ig_comment",
          keywords: ["APP", "START", "LINK"],
          matchMode: "contains",
          fuzzyMatch: true,
          cooldownHours: 24,
          postId: "any",
          publicReplies: [
            "{Just sent|Dropped} you a quick DM! Check your inbox ✨",
            "Sent it over to your DMs {🙌|🚀}",
            "{Check your DMs|Just DM'd you} — let me know what you think!",
          ],
          publicReply: "Just sent you a quick DM! Check your inbox ✨",
        },
      },
      {
        id: "app-a1",
        type: "action",
        position: { x: 360, y: 140 },
        data: {
          label: "Tag App Lead",
          actionType: "add_tag",
          tag: "app-funnel",
        },
      },
      {
        id: "app-m1",
        type: "message",
        position: { x: 660, y: 100 },
        data: {
          label: "Warm Opener (Linkless)",
          text: "{Hey|Hi|Yo} {{first_name}}! Saw your comment on the Reel — want me to send over the app link?",
          buttons: [
            { id: "b-app-yes", label: "Yes, send it! 🚀", type: "quick_reply" },
          ],
        },
      },
      {
        id: "app-m2",
        type: "message",
        position: { x: 1040, y: 100 },
        data: {
          label: "Send Tracked App Link",
          text: "{Awesome|Here you go} {{first_name}}! Tap below to download (auto-routes iOS & Android and attributes trials/MRR):",
          androidUrl: "https://play.google.com/store/apps/details?id=com.yourapp",
          buttons: [
            {
              id: "b-app-url",
              label: "Download App",
              type: "url",
              url: "https://apps.apple.com/app/id000000000",
            },
          ],
        },
      },
    ],
    edges: [
      { id: "ae1", source: "app-t1", target: "app-a1", animated: true },
      { id: "ae2", source: "app-a1", target: "app-m1", animated: true },
      { id: "ae3", source: "app-m1", sourceHandle: "b-app-yes", target: "app-m2", animated: true },
    ],
  },
  {
    id: "tpl-ig-creator-distribute",
    name: "Creator Distribution → Link / Guide / Resource",
    tagline: "Comment GUIDE → Warm Opener → Tracked Link + Click CTR",
    description:
      "Built for creator accounts distributing playbooks, Notion docs, GitHub repos, tools, or waitlists — no paywall required. Tracks per-post clicks and CTR automatically.",
    channel: "instagram",
    badge: "Creator Distribution",
    accent: "from-pink-500 to-rose-500",
    preferredMode: "simple",
    nodes: [
      {
        id: "t1",
        type: "trigger",
        position: { x: 40, y: 140 },
        data: {
          label: "IG Reel Comment",
          triggerType: "ig_comment",
          keywords: ["GUIDE", "LINK", "PLAYBOOK"],
          matchMode: "contains",
          fuzzyMatch: true,
          cooldownHours: 24,
          postId: "any",
          publicReplies: [
            "{Just sent|Dropped} it to your DMs! Check your inbox ✨",
            "Sent over the resource — check your requests {🙌|🔥}",
            "{Check your DMs|Just DM'd you!} Let me know what you think",
          ],
          publicReply: "Just sent it to your DMs! Check your inbox ✨",
        },
      },
      {
        id: "a1",
        type: "action",
        position: { x: 380, y: 140 },
        data: {
          label: "Tag Commenter",
          actionType: "add_tag",
          tag: "resource-lead",
        },
      },
      {
        id: "m1",
        type: "message",
        position: { x: 680, y: 100 },
        data: {
          label: "Warm Opener (Linkless)",
          text: "{Hey|Hi|Yo} {{first_name}}! 👋 Saw your comment — tap below and I'll send the link right over:",
          buttons: [
            { id: "b-send", label: "Send me the link 🚀", type: "quick_reply" },
          ],
        },
      },
      {
        id: "m2",
        type: "message",
        position: { x: 1050, y: 100 },
        data: {
          label: "Deliver Resource",
          text: "{Here you go|Got you}, {{first_name}}! Tap below for instant access — reply here if you have any questions 🙌",
          buttons: [
            {
              id: "b-url",
              label: "Open Resource",
              type: "url",
              url: "https://example.com/resource",
            },
          ],
        },
      },
    ],
    edges: [
      { id: "e1", source: "t1", target: "a1", animated: true },
      { id: "e2", source: "a1", target: "m1", animated: true },
      { id: "e3", source: "m1", sourceHandle: "b-send", target: "m2", animated: true },
    ],
  },
  {
    id: "tpl-tt-viral-comment",
    name: "TikTok Viral Comment → DM Funnel",
    tagline: "TikTok Comment LINK → Public Reply + Auto-DM",
    description:
      "Capture high-intent TikTok commenters automatically with a public reply and instant DM link delivery.",
    channel: "tiktok",
    badge: "TikTok",
    accent: "from-slate-800 to-cyan-600",
    nodes: [
      {
        id: "tt1",
        type: "trigger",
        position: { x: 40, y: 140 },
        data: {
          label: "TikTok Video Comment",
          triggerType: "tt_comment",
          keywords: ["LINK", "APP", "HOW"],
          matchMode: "contains",
          publicReply: "Sent you the link in DMs! 🔥",
        },
      },
      {
        id: "tt2",
        type: "action",
        position: { x: 380, y: 140 },
        data: {
          label: "Tag TikTok Lead",
          actionType: "add_tag",
          tag: "tiktok-lead",
        },
      },
      {
        id: "tt3",
        type: "message",
        position: { x: 680, y: 110 },
        data: {
          label: "Send TikTok DM",
          text: "Hey {{first_name}}! Thanks for commenting on the TikTok 🙌 Here's the exact link you asked for:",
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
    edges: [
      { id: "te1", source: "tt1", target: "tt2", animated: true },
      { id: "te2", source: "tt2", target: "tt3", animated: true },
    ],
  },
  {
    id: "tpl-ig-vip-qualifier",
    name: "DM Keyword → VIP Qualifier",
    tagline: "DM PRICE → Smart Tag Branching + Offer",
    description:
      "Automatically detect VIP contacts and route them to a custom discount while guiding new leads into a free trial.",
    channel: "instagram",
    badge: "High Converting",
    accent: "from-violet-600 to-indigo-600",
    nodes: [
      {
        id: "v1",
        type: "trigger",
        position: { x: 40, y: 160 },
        data: {
          label: "DM Keyword: PRICE",
          triggerType: "dm_keyword",
          keywords: ["PRICE", "COST", "DEMO"],
          matchMode: "contains",
        },
      },
      {
        id: "v2",
        type: "condition",
        position: { x: 380, y: 160 },
        data: {
          label: "Check #vip Tag",
          field: "tag",
          operator: "has",
          value: "vip",
        },
      },
      {
        id: "v3",
        type: "message",
        position: { x: 720, y: 40 },
        data: {
          label: "VIP Discount DM",
          text: "Hey {{first_name}}! 🌟 As a VIP, you get 30% off right here:",
          buttons: [
            {
              id: "b-vip",
              label: "Claim 30% Off",
              type: "url",
              url: "https://example.com/vip",
            },
          ],
        },
      },
      {
        id: "v4",
        type: "message",
        position: { x: 720, y: 260 },
        data: {
          label: "Standard Offer DM",
          text: "Hey {{first_name}}! You can try everything free for 14 days — no credit card required:",
          buttons: [
            {
              id: "b-std",
              label: "Start Free Trial",
              type: "url",
              url: "https://example.com/trial",
            },
          ],
        },
      },
    ],
    edges: [
      { id: "ve1", source: "v1", target: "v2", animated: true },
      { id: "ve2", source: "v2", sourceHandle: "true", target: "v3", animated: true, label: "Yes" },
      { id: "ve3", source: "v2", sourceHandle: "false", target: "v4", animated: true, label: "No" },
    ],
  },
  {
    id: "tpl-ig-story-waitlist",
    name: "Story Reply → Waitlist Capture",
    tagline: "Story Reply 🔥 → Save Source + Confirm Spot",
    description:
      "Instantly respond to Instagram Story reactions, record the lead source in CRM, and confirm their early-access spot.",
    channel: "instagram",
    badge: "Quick Win",
    accent: "from-amber-500 to-orange-500",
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
