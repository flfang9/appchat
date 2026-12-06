import type { FlowNode, FlowEdge } from "@/lib/types";

export interface SeedFlow {
  id: string;
  name: string;
  description: string;
  channel: "instagram" | "whatsapp" | "messenger";
  status: "active" | "draft";
  nodes: FlowNode[];
  edges: FlowEdge[];
  triggerCount: number;
  completedCount: number;
}

export const STARTER_FLOWS: SeedFlow[] = [
  {
    id: "flow-reel-comment-dm",
    name: "Reel Comment → Free Guide DM",
    description:
      'Auto-DM anyone who comments "GUIDE" or "LINK" on your latest Reel, tag them as a lead, and deliver the resource.',
    channel: "instagram",
    status: "active",
    triggerCount: 418,
    completedCount: 389,
    nodes: [
      {
        id: "n-trigger-1",
        type: "trigger",
        position: { x: 60, y: 140 },
        data: {
          label: "IG Reel Comment",
          triggerType: "ig_comment",
          keywords: ["GUIDE", "LINK", "SEND"],
          matchMode: "contains",
          postCaption:
            "How I automated 10k Instagram DMs in 30 days — comment GUIDE below!",
          publicReply: "Just sent the link to your DMs! Check your inbox ✨",
        },
      },
      {
        id: "n-action-1",
        type: "action",
        position: { x: 400, y: 140 },
        data: {
          label: "Tag Lead",
          actionType: "add_tag",
          tag: "ig-commenter",
        },
      },
      {
        id: "n-msg-1",
        type: "message",
        position: { x: 700, y: 110 },
        data: {
          label: "Send Opening DM",
          text: "Hey {{first_name}}! 👋 Saw your comment on the Reel. Want me to send over the 2026 DM Automation Playbook?",
          buttons: [
            { id: "btn-yes-guide", label: "Yes, send it! 🚀", type: "quick_reply" },
            { id: "btn-pro-demo", label: "Book a 1:1 walkthrough", type: "quick_reply" },
          ],
        },
      },
      {
        id: "n-msg-2",
        type: "message",
        position: { x: 1080, y: 20 },
        data: {
          label: "Deliver Playbook Link",
          text: "Awesome, here's your instant access link, {{first_name}}! Let me know what you build with it 🙌",
          buttons: [
            {
              id: "btn-open-pdf",
              label: "Open Playbook PDF",
              type: "url",
              url: "https://example.com/dm-playbook",
            },
          ],
        },
      },
      {
        id: "n-action-2",
        type: "action",
        position: { x: 1440, y: 40 },
        data: {
          label: "Mark Guide Sent",
          actionType: "add_tag",
          tag: "guide-sent",
        },
      },
      {
        id: "n-msg-3",
        type: "message",
        position: { x: 1080, y: 270 },
        data: {
          label: "VIP Demo Invite",
          text: "Love that! I tagged you as a VIP lead. Pick a 15-min slot below and we'll map out your funnel live:",
          buttons: [
            {
              id: "btn-book-call",
              label: "Pick a Time Slot",
              type: "url",
              url: "https://cal.com/flowchat/demo",
            },
          ],
        },
      },
      {
        id: "n-action-3",
        type: "action",
        position: { x: 1440, y: 290 },
        data: {
          label: "Tag VIP Lead",
          actionType: "add_tag",
          tag: "vip",
        },
      },
    ],
    edges: [
      { id: "e1", source: "n-trigger-1", target: "n-action-1", animated: true },
      { id: "e2", source: "n-action-1", target: "n-msg-1", animated: true },
      {
        id: "e3",
        source: "n-msg-1",
        sourceHandle: "btn-yes-guide",
        target: "n-msg-2",
        animated: true,
      },
      {
        id: "e4",
        source: "n-msg-1",
        sourceHandle: "btn-pro-demo",
        target: "n-msg-3",
        animated: true,
      },
      { id: "e5", source: "n-msg-2", target: "n-action-2", animated: true },
      { id: "e6", source: "n-msg-3", target: "n-action-3", animated: true },
    ],
  },
  {
    id: "flow-pricing-keyword",
    name: "DM Keyword → Pricing & VIP Check",
    description:
      'Responds when a follower DMs "PRICE", "COST", or "PLAN". Checks if they already have the VIP tag for a custom discount.',
    channel: "instagram",
    status: "active",
    triggerCount: 215,
    completedCount: 198,
    nodes: [
      {
        id: "p-trigger",
        type: "trigger",
        position: { x: 60, y: 160 },
        data: {
          label: "DM Keyword: PRICE",
          triggerType: "dm_keyword",
          keywords: ["PRICE", "PRICING", "COST", "PLAN"],
          matchMode: "contains",
        },
      },
      {
        id: "p-cond",
        type: "condition",
        position: { x: 390, y: 160 },
        data: {
          label: "Is VIP Contact?",
          field: "tag",
          operator: "has",
          value: "vip",
        },
      },
      {
        id: "p-msg-vip",
        type: "message",
        position: { x: 750, y: 40 },
        data: {
          label: "VIP Discount Offer",
          text: "Hey {{first_name}}! 🌟 Since you're on our VIP list, you get 30% off Pro ($29/mo instead of $42/mo). Ready to activate?",
          buttons: [
            {
              id: "btn-vip-claim",
              label: "Claim 30% VIP Off",
              type: "url",
              url: "https://example.com/vip-checkout",
            },
          ],
        },
      },
      {
        id: "p-msg-std",
        type: "message",
        position: { x: 750, y: 270 },
        data: {
          label: "Standard Pricing",
          text: "Hey {{first_name}}! Our plans start at Free (up to 1,000 contacts) and Pro is $42/mo with unlimited Instagram automations.",
          buttons: [
            { id: "btn-want-trial", label: "Start 14-day free trial", type: "quick_reply" },
          ],
        },
      },
      {
        id: "p-delay",
        type: "delay",
        position: { x: 1120, y: 290 },
        data: {
          label: "Wait 2 seconds",
          duration: 2,
          unit: "seconds",
        },
      },
      {
        id: "p-msg-trial",
        type: "message",
        position: { x: 1410, y: 270 },
        data: {
          label: "Send Trial Link",
          text: "Boom! Your 14-day Pro trial is unlocked for {{username}}. No credit card needed 🎉",
          buttons: [
            {
              id: "btn-trial-go",
              label: "Launch Workspace",
              type: "url",
              url: "https://example.com/trial",
            },
          ],
        },
      },
    ],
    edges: [
      { id: "pe1", source: "p-trigger", target: "p-cond", animated: true },
      {
        id: "pe2",
        source: "p-cond",
        sourceHandle: "true",
        target: "p-msg-vip",
        animated: true,
        label: "Yes",
      },
      {
        id: "pe3",
        source: "p-cond",
        sourceHandle: "false",
        target: "p-msg-std",
        animated: true,
        label: "No",
      },
      {
        id: "pe4",
        source: "p-msg-std",
        sourceHandle: "btn-want-trial",
        target: "p-delay",
        animated: true,
      },
      { id: "pe5", source: "p-delay", target: "p-msg-trial", animated: true },
    ],
  },
  {
    id: "flow-story-reply",
    name: "Story Reply → Waitlist Capture",
    description:
      "Automatically greets anyone who replies to your Instagram Story with a fire emoji or waitlist keyword.",
    channel: "instagram",
    status: "draft",
    triggerCount: 64,
    completedCount: 59,
    nodes: [
      {
        id: "s-trigger",
        type: "trigger",
        position: { x: 80, y: 150 },
        data: {
          label: "Story Reply",
          triggerType: "story_reply",
          keywords: ["🔥", "WAITLIST", "IN"],
          matchMode: "contains",
        },
      },
      {
        id: "s-action",
        type: "action",
        position: { x: 420, y: 150 },
        data: {
          label: "Set Source = Story",
          actionType: "set_field",
          fieldKey: "source",
          fieldValue: "ig_story",
        },
      },
      {
        id: "s-msg",
        type: "message",
        position: { x: 750, y: 130 },
        data: {
          label: "Confirm Waitlist Spot",
          text: "Appreciate the love {{first_name}}! 🔥 You're officially on the early access waitlist. We'll DM you first when doors open!",
          buttons: [],
        },
      },
    ],
    edges: [
      { id: "se1", source: "s-trigger", target: "s-action", animated: true },
      { id: "se2", source: "s-action", target: "s-msg", animated: true },
    ],
  },
];

export const STARTER_CONTACTS = [
  {
    id: "contact-sarah",
    firstName: "Sarah",
    lastName: "Chen",
    username: "@sarah.creates",
    avatarColor: "from-pink-500 to-rose-500",
    channel: "instagram",
    tags: ["ig-commenter", "guide-sent", "vip"],
    customFields: { source: "reel_comment", plan_interest: "pro" },
    subscribed: 1,
    minutesAgo: 6,
  },
  {
    id: "contact-marcus",
    firstName: "Marcus",
    lastName: "Rivera",
    username: "@marcus.fit",
    avatarColor: "from-blue-500 to-indigo-600",
    channel: "instagram",
    tags: ["ig-commenter", "lead"],
    customFields: { source: "reel_comment", niche: "fitness" },
    subscribed: 1,
    minutesAgo: 28,
  },
  {
    id: "contact-elena",
    firstName: "Elena",
    lastName: "Vance",
    username: "@elenastudio",
    avatarColor: "from-violet-500 to-purple-600",
    channel: "instagram",
    tags: ["vip", "customer"],
    customFields: { source: "dm_keyword", company: "Vance Design" },
    subscribed: 1,
    minutesAgo: 95,
  },
  {
    id: "contact-devon",
    firstName: "Devon",
    lastName: "Brooks",
    username: "@devonbuilds",
    avatarColor: "from-emerald-500 to-teal-600",
    channel: "instagram",
    tags: ["lead"],
    customFields: { source: "ig_story" },
    subscribed: 1,
    minutesAgo: 210,
  },
  {
    id: "contact-priya",
    firstName: "Priya",
    lastName: "Nair",
    username: "@priya.ecom",
    avatarColor: "from-amber-500 to-orange-500",
    channel: "instagram",
    tags: ["guide-sent", "lead"],
    customFields: { source: "reel_comment", store: "Shopify" },
    subscribed: 1,
    minutesAgo: 420,
  },
];

export const STARTER_MESSAGES = [
  {
    id: "msg-seed-1",
    contactId: "contact-sarah",
    flowId: "flow-reel-comment-dm",
    sender: "user",
    channel: "instagram",
    eventType: "comment",
    content: "GUIDE please! This looks insane",
    buttons: [],
    minutesAgo: 9,
  },
  {
    id: "msg-seed-2",
    contactId: "contact-sarah",
    flowId: "flow-reel-comment-dm",
    sender: "bot",
    channel: "instagram",
    eventType: "dm",
    content:
      "Hey Sarah! 👋 Saw your comment on the Reel. Want me to send over the 2026 DM Automation Playbook?",
    buttons: [
      { id: "btn-yes-guide", label: "Yes, send it! 🚀", type: "quick_reply" },
      { id: "btn-pro-demo", label: "Book a 1:1 walkthrough", type: "quick_reply" },
    ],
    minutesAgo: 8,
  },
  {
    id: "msg-seed-3",
    contactId: "contact-sarah",
    flowId: "flow-reel-comment-dm",
    sender: "user",
    channel: "instagram",
    eventType: "button_click",
    content: "Yes, send it! 🚀",
    buttons: [],
    minutesAgo: 7,
  },
  {
    id: "msg-seed-4",
    contactId: "contact-sarah",
    flowId: "flow-reel-comment-dm",
    sender: "bot",
    channel: "instagram",
    eventType: "dm",
    content:
      "Awesome, here's your instant access link, Sarah! Let me know what you build with it 🙌",
    buttons: [
      {
        id: "btn-open-pdf",
        label: "Open Playbook PDF",
        type: "url",
        url: "https://example.com/dm-playbook",
      },
    ],
    minutesAgo: 6,
  },
  {
    id: "msg-seed-5",
    contactId: "contact-marcus",
    flowId: "flow-pricing-keyword",
    sender: "user",
    channel: "instagram",
    eventType: "dm",
    content: "Hey what is the pricing for Pro?",
    buttons: [],
    minutesAgo: 29,
  },
  {
    id: "msg-seed-6",
    contactId: "contact-marcus",
    flowId: "flow-pricing-keyword",
    sender: "bot",
    channel: "instagram",
    eventType: "dm",
    content:
      "Hey Marcus! Our plans start at Free (up to 1,000 contacts) and Pro is $42/mo with unlimited Instagram automations.",
    buttons: [
      { id: "btn-want-trial", label: "Start 14-day free trial", type: "quick_reply" },
    ],
    minutesAgo: 28,
  },
  {
    id: "msg-seed-7",
    contactId: "contact-elena",
    flowId: null,
    sender: "user",
    channel: "instagram",
    eventType: "dm",
    content: "Just upgraded to Pro! Quick question about webhook setup.",
    buttons: [],
    minutesAgo: 96,
  },
  {
    id: "msg-seed-8",
    contactId: "contact-elena",
    flowId: null,
    sender: "agent",
    channel: "instagram",
    eventType: "dm",
    content:
      "Welcome aboard Elena! 🎉 Drop your IG handle and I'll walk you through connecting Meta webhooks.",
    buttons: [],
    minutesAgo: 95,
  },
];
