export type MessageSignal =
  | "buying_intent"
  | "pricing"
  | "android_request"
  | "bug_report"
  | "feature_request"
  | "churn_or_cancel"
  | "support_help"
  | "positive_feedback";

export interface MetaWindowStatus {
  windowOpen: boolean;
  hoursRemaining: number;
  expiresAt: string | null;
  urgent: boolean;
}

const SIGNAL_PATTERNS: Record<MessageSignal, RegExp> = {
  buying_intent:
    /\b(link|download|app store|install|try|trial|upgrade|pro|subscribe|sign up|where can i get|send it|want it)\b/i,
  pricing:
    /\b(price|pricing|cost|how much|expensive|cheap|discount|promo|code|free|paid|monthly|annual|lifetime)\b/i,
  android_request: /\b(android|google play|play store|samsung|pixel|apk)\b/i,
  bug_report:
    /\b(bug|crash|crashing|broken|doesn'?t work|not working|error|glitch|stuck|freeze|freezing|issue)\b/i,
  feature_request:
    /\b(feature|add|wish|would love|please add|can you make|suggestion|roadmap|support for)\b/i,
  churn_or_cancel:
    /\b(cancel|refund|unsubscribe|delete account|stop charging|charged me)\b/i,
  support_help:
    /\b(help|how do i|how to|can'?t log|login|restore purchase|sync)\b/i,
  positive_feedback:
    /\b(love|awesome|insane|amazing|fire|best app|thank you|thanks|goat|obsessed)\b|🔥|❤️|🙌/i,
};

export function computeMetaWindow(
  lastUserMessageAt: string | null,
  nowMs: number = Date.now()
): MetaWindowStatus {
  if (!lastUserMessageAt) {
    return {
      windowOpen: false,
      hoursRemaining: 0,
      expiresAt: null,
      urgent: false,
    };
  }
  const lastMs = new Date(lastUserMessageAt).getTime();
  if (!Number.isFinite(lastMs)) {
    return {
      windowOpen: false,
      hoursRemaining: 0,
      expiresAt: null,
      urgent: false,
    };
  }
  const expiresMs = lastMs + 24 * 3600 * 1000;
  const remainingMs = expiresMs - nowMs;
  const windowOpen = remainingMs > 0;
  const hoursRemaining = windowOpen
    ? Math.round((remainingMs / 3600000) * 10) / 10
    : 0;

  return {
    windowOpen,
    hoursRemaining,
    expiresAt: new Date(expiresMs).toISOString(),
    urgent: windowOpen && hoursRemaining <= 4,
  };
}

export function classifyMessageSignals(text: string): MessageSignal[] {
  const clean = text.trim();
  if (!clean) return [];
  const hits: MessageSignal[] = [];
  for (const [signal, regex] of Object.entries(SIGNAL_PATTERNS) as [
    MessageSignal,
    RegExp,
  ][]) {
    if (regex.test(clean)) {
      hits.push(signal);
    }
  }
  return hits;
}

export interface ThreadSummaryInput {
  contactId: string;
  name: string;
  username: string;
  channel: string;
  tags: string[];
  ltvUsd: number;
  needsReply: boolean;
  window: MetaWindowStatus;
  lastMessageText: string;
  lastMessageAt: string;
  userMessages: string[];
}

export function summarizeInboxIntelligence(threads: ThreadSummaryInput[]) {
  const signalCounts: Record<
    MessageSignal,
    {
      count: number;
      samples: { contactId: string; username: string; text: string }[];
    }
  > = {
    buying_intent: { count: 0, samples: [] },
    pricing: { count: 0, samples: [] },
    android_request: { count: 0, samples: [] },
    bug_report: { count: 0, samples: [] },
    feature_request: { count: 0, samples: [] },
    churn_or_cancel: { count: 0, samples: [] },
    support_help: { count: 0, samples: [] },
    positive_feedback: { count: 0, samples: [] },
  };

  for (const t of threads) {
    const seenForThread = new Set<MessageSignal>();
    for (const msg of t.userMessages) {
      const signals = classifyMessageSignals(msg);
      for (const sig of signals) {
        if (!seenForThread.has(sig)) {
          seenForThread.add(sig);
          signalCounts[sig].count += 1;
          if (signalCounts[sig].samples.length < 3) {
            signalCounts[sig].samples.push({
              contactId: t.contactId,
              username: t.username,
              text: msg.slice(0, 140),
            });
          }
        }
      }
    }
  }

  const topSignals = (
    Object.entries(signalCounts) as [
      MessageSignal,
      {
        count: number;
        samples: { contactId: string; username: string; text: string }[];
      },
    ][]
  )
    .filter(([, v]) => v.count > 0)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([signal, data]) => ({
      signal,
      contactsCount: data.count,
      samples: data.samples,
    }));

  const urgentThreads = threads
    .filter((t) => t.needsReply && t.window.urgent)
    .sort((a, b) => a.window.hoursRemaining - b.window.hoursRemaining)
    .slice(0, 10)
    .map((t) => ({
      contactId: t.contactId,
      name: t.name,
      username: t.username,
      hoursRemaining: t.window.hoursRemaining,
      ltvUsd: t.ltvUsd,
      lastMessage: t.lastMessageText,
    }));

  const highValueWaiting = threads
    .filter(
      (t) =>
        t.needsReply &&
        (t.ltvUsd > 0 ||
          t.tags.includes("vip") ||
          t.tags.includes("paid-subscriber") ||
          t.tags.includes("trial-started"))
    )
    .sort((a, b) => b.ltvUsd - a.ltvUsd)
    .slice(0, 10)
    .map((t) => ({
      contactId: t.contactId,
      name: t.name,
      username: t.username,
      ltvUsd: t.ltvUsd,
      tags: t.tags,
      windowOpen: t.window.windowOpen,
      hoursRemaining: t.window.hoursRemaining,
      lastMessage: t.lastMessageText,
    }));

  return {
    summary: {
      totalConversations: threads.length,
      needsReply: threads.filter((t) => t.needsReply).length,
      openWindows: threads.filter((t) => t.window.windowOpen).length,
      urgentWindows: urgentThreads.length,
    },
    topSignals,
    urgentThreads,
    highValueWaiting,
  };
}
