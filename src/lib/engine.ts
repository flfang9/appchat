import crypto from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  attributionEvents,
  contacts,
  executionLogs,
  flows,
  igAccounts,
  messages,
  playbookMemories,
  scheduledJobs,
  smartLinks,
} from "../db/schema.ts";
import { serializeContact, serializeFlow, serializeMessage } from "./serializers.ts";
import {
  evaluateCondition,
  interpolate,
  isOptOutMessage,
  matchesTrigger,
  pickPublicReply,
} from "./rules.ts";
import { generateDynamicAiReply } from "./ai-reply.ts";
import { classifyMessageSignals, dispatchAgentWebhook } from "./intelligence.ts";
import { formatPlaybookContext } from "./learning.ts";
import type { PostContext } from "./post-automation.ts";
import { getSafetyStatus, isContactAutomationPaused } from "./safety.ts";
import type {
  AbSplitNodeData,
  ActionNodeData,
  AiReplyNodeData,
  ConditionNodeData,
  ContactRecord,
  DelayNodeData,
  ExecutionStepTrace,
  FlowEdge,
  FlowNode,
  FlowRecord,
  MessageButton,
  MessageNodeData,
  MessageRecord,
  SimulationResult,
  TriggerNodeData,
  TriggerType,
} from "./types";

function isSafeOutboundUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host === "169.254.169.254" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function fireWebhookAsync(
  url: string,
  payload: Record<string, unknown>
): void {
  if (!isSafeOutboundUrl(url)) return;
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function delayToMs(duration: number, unit: DelayNodeData["unit"]): number {
  const safe = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  if (unit === "hours") return safe * 3600 * 1000;
  if (unit === "minutes") return safe * 60 * 1000;
  return safe * 1000;
}

function buildSmartAiReply(
  data: AiReplyNodeData,
  contact: ContactRecord,
  userText: string
): string {
  const fallback = interpolate(
    data.fallbackText ||
      "Hey {{first_name}}! Thanks for reaching out — here's the best next step for you:",
    contact
  );
  const lower = userText.toLowerCase();
  if (lower.includes("price") || lower.includes("cost") || lower.includes("how much")) {
    return `Hey ${contact.firstName}! Great question on pricing — ${fallback}`;
  }
  if (lower.includes("help") || lower.includes("how")) {
    return `Happy to help, ${contact.firstName}! ${fallback}`;
  }
  return fallback;
}

export interface SimulateInput {
  contactId: string;
  eventType:
    | "dm"
    | "comment"
    | "story_reply"
    | "button_click"
    | "tt_comment"
    | "tt_dm";
  text: string;
  flowId?: string;
  postId?: string;
  buttonId?: string;
  publicBaseUrl?: string;
  accountId?: string;
  scheduleDelays?: boolean;
}

function wrapTrackedButtons(
  buttons: MessageButton[],
  opts: {
    flowId: string;
    postId?: string;
    contactId: string;
    projectId?: string | null;
    channel?: string;
    variant?: "A" | "B";
    androidUrl?: string;
    publicBaseUrl?: string;
  }
): MessageButton[] {
  const now = new Date().toISOString();
  const channel = opts.channel || "instagram";
  return buttons.map((btn) => {
    if (btn.type !== "url" || !btn.url) return btn;

    // If the button already points to a campaign-level /l/fc_... link (contactId === null),
    // clone it into a unique per-commenter link so revenue webhooks auto-attribute to this contact.
    const existingMatch = btn.url.match(/\/l\/(fc_[a-zA-Z0-9_-]+)/);
    if (existingMatch) {
      const templateCode = existingMatch[1];
      const template = db
        .select()
        .from(smartLinks)
        .where(eq(smartLinks.code, templateCode))
        .get();
      if (template && !template.contactId) {
        const personalCode = `fc_${crypto.randomUUID().slice(0, 7)}`;
        db.insert(smartLinks)
          .values({
            code: personalCode,
            flowId: opts.flowId,
            postId: opts.postId ?? template.postId ?? null,
            contactId: opts.contactId,
            projectId: opts.projectId ?? template.projectId ?? null,
            channel: template.channel || channel,
            variant: opts.variant ?? null,
            label: template.label || btn.label,
            iosUrl: template.iosUrl,
            androidUrl: template.androidUrl || opts.androidUrl || "",
            fallbackUrl: template.fallbackUrl,
            clicks: 0,
            createdAt: now,
          })
          .run();
        return {
          ...btn,
          url: btn.url.replace(`/l/${templateCode}`, `/l/${personalCode}`),
        };
      }
      return btn;
    }

    const baseUrl = opts.publicBaseUrl;
    if (!baseUrl) return btn;

    const code = `fc_${crypto.randomUUID().slice(0, 7)}`;
    db.insert(smartLinks)
      .values({
        code,
        flowId: opts.flowId,
        postId: opts.postId ?? null,
        contactId: opts.contactId,
        projectId: opts.projectId ?? null,
        channel,
        variant: opts.variant ?? null,
        label: btn.label,
        iosUrl: btn.url,
        androidUrl: opts.androidUrl || "",
        fallbackUrl: btn.url,
        clicks: 0,
        createdAt: now,
      })
      .run();
    return {
      ...btn,
      url: `${baseUrl.replace(/\/$/, "")}/l/${code}`,
    };
  });
}

export function runSimulation(input: SimulateInput): SimulationResult {
  const contactRow = db
    .select()
    .from(contacts)
    .where(eq(contacts.id, input.contactId))
    .get();

  if (!contactRow) {
    throw new Error("Contact not found");
  }

  const contact = serializeContact(contactRow);
  const now = new Date().toISOString();

  // 1. Save incoming user message
  const userMsgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
  const userMsg: MessageRecord = {
    id: userMsgId,
    contactId: contact.id,
    flowId: input.flowId ?? null,
    sender: "user",
    channel: contact.channel,
    eventType: input.eventType,
    content: input.text,
    buttons: [],
    createdAt: now,
  };

  db.insert(messages)
    .values({
      id: userMsg.id,
      contactId: userMsg.contactId,
      flowId: userMsg.flowId,
      sender: userMsg.sender,
      channel: userMsg.channel,
      eventType: userMsg.eventType,
      content: userMsg.content,
      buttonsJson: "[]",
      createdAt: userMsg.createdAt,
    })
    .run();

  const generatedMessages: MessageRecord[] = [userMsg];
  const trace: ExecutionStepTrace[] = [];

  // 1b. Hard Opt-Out Guard (zero-tolerance anti-spam protection)
  if (isOptOutMessage(input.text)) {
    const nextTags = contact.tags.includes("opted-out")
      ? contact.tags
      : [...contact.tags, "opted-out"];
    contact.tags = nextTags;
    contact.subscribed = false;

    const confirmId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    const confirmMsg: MessageRecord = {
      id: confirmId,
      contactId: contact.id,
      flowId: null,
      sender: "bot",
      channel: contact.channel,
      eventType: "dm",
      content:
        "Got it — you're unsubscribed and won't receive automated DMs from us.",
      buttons: [],
      createdAt: now,
    };
    db.insert(messages)
      .values({
        id: confirmMsg.id,
        contactId: confirmMsg.contactId,
        flowId: null,
        sender: "bot",
        channel: confirmMsg.channel,
        eventType: "dm",
        content: confirmMsg.content,
        buttonsJson: "[]",
        createdAt: now,
      })
      .run();
    generatedMessages.push(confirmMsg);

    db.update(contacts)
      .set({
        subscribed: 0,
        tagsJson: JSON.stringify(nextTags),
        lastActiveAt: now,
      })
      .where(eq(contacts.id, contact.id))
      .run();

    dispatchAgentWebhook({
      event: "inbound.opt_out",
      channel: contact.channel,
      contact: { id: contact.id, username: contact.username },
      message: userMsg,
    });

    return {
      matchedFlowId: null,
      matchedFlowName: null,
      messages: generatedMessages,
      trace: [
        {
          nodeId: "safety-optout",
          nodeType: "action",
          label: "Hard Opt-Out Honored",
          detail: "Contact unsubscribed & tagged #opted-out. All future automations blocked.",
        },
      ],
      updatedContact: { ...contact, lastActiveAt: now },
    };
  }

  // 1c. Human/Agent Takeover & Opt-Out Pause Guard
  const pauseState = isContactAutomationPaused(contact);
  if (pauseState.paused && input.eventType !== "button_click") {
    db.update(contacts)
      .set({ lastActiveAt: now })
      .where(eq(contacts.id, contact.id))
      .run();

    dispatchAgentWebhook({
      event: "inbound.human_takeover_message",
      channel: contact.channel,
      eventType: input.eventType,
      signals: classifyMessageSignals(input.text),
      pauseReason: pauseState.reason,
      contact: {
        id: contact.id,
        name: `${contact.firstName} ${contact.lastName}`.trim(),
        username: contact.username,
        tags: contact.tags,
        customFields: contact.customFields,
      },
      message: userMsg,
    });

    return {
      matchedFlowId: null,
      matchedFlowName: null,
      messages: generatedMessages,
      trace: [
        {
          nodeId: "safety-paused",
          nodeType: "trigger",
          label: "Automation Paused (1:1 Takeover)",
          detail: `${pauseState.reason || "Paused"} — static flows skipped so human/agent can reply cleanly.`,
        },
      ],
      updatedContact: { ...contact, lastActiveAt: now },
    };
  }

  // 1d. Anti-Ban Hourly/Daily Velocity Guard (enforced per Instagram account when accountId is known)
  const effectiveAccountId =
    input.accountId ?? contact.customFields.ig_account_id ?? undefined;
  const safety = getSafetyStatus(Date.now(), effectiveAccountId);
  if (safety.throttled && input.eventType !== "button_click") {
    db.update(contacts)
      .set({ lastActiveAt: now })
      .where(eq(contacts.id, contact.id))
      .run();

    dispatchAgentWebhook({
      event: "safety.throttled",
      channel: contact.channel,
      velocity: safety.velocity,
      contact: { id: contact.id, username: contact.username },
      message: userMsg,
    });

    return {
      matchedFlowId: null,
      matchedFlowName: null,
      messages: generatedMessages,
      trace: [
        {
          nodeId: "safety-throttle",
          nodeType: "trigger",
          label: "Anti-Ban Rate Cap Active",
          detail: `Paused auto-DM (${safety.velocity.dmsLastHour}/${safety.policy.maxDmsPerHour} this hour) to protect account health.`,
        },
      ],
      updatedContact: { ...contact, lastActiveAt: now },
    };
  }

  // 2. Load candidate flows
  const allFlowRows = db.select().from(flows).all().map(serializeFlow);
  let targetFlow: FlowRecord | undefined;
  let startNode: FlowNode | undefined;
  let publicReply: string | undefined;
  let matchedViaFuzzy = false;

  if (input.eventType === "button_click" && input.buttonId) {
    const candidates = input.flowId
      ? allFlowRows.filter((f) => f.id === input.flowId)
      : allFlowRows;

    for (const flow of candidates) {
      const btnEdge = flow.edges.find((e) => e.sourceHandle === input.buttonId);
      if (btnEdge) {
        targetFlow = flow;
        startNode = flow.nodes.find((n) => n.id === btnEdge.target);
        trace.push({
          nodeId: btnEdge.source,
          nodeType: "message",
          label: "Quick Reply Clicked",
          detail: `User clicked "${input.text}"`,
        });
        break;
      }
    }
  } else {
    const triggerMap: Record<string, TriggerType> = {
      comment: "ig_comment",
      dm: "dm_keyword",
      story_reply: "story_reply",
      tt_comment: "tt_comment",
      tt_dm: "tt_dm_keyword",
    };
    const triggerType = triggerMap[input.eventType] ?? "dm_keyword";

    // Resolve the incoming IG account's projectId (if assigned to a Project/Campaign)
    const incomingAccountProjectId = effectiveAccountId
      ? db
          .select({ projectId: igAccounts.projectId })
          .from(igAccounts)
          .where(eq(igAccounts.id, effectiveAccountId))
          .get()?.projectId ?? null
      : null;

    const candidates = input.flowId
      ? allFlowRows.filter((f) => f.id === input.flowId)
      : allFlowRows.filter((f) => {
          if (f.status !== "active") return false;
          // 1. Account-specific flow only matches that exact account
          if (f.accountId) {
            if (!effectiveAccountId || f.accountId !== effectiveAccountId) {
              return false;
            }
          } else if (f.projectId) {
            // 2. Project-wide playbook flow matches all accounts inside that project (e.g. 20 UGC creators),
            //    and never fires on accounts outside that project.
            if (!incomingAccountProjectId || f.projectId !== incomingAccountProjectId) {
              return false;
            }
          }
          return true;
        });

    let bestMatch:
      | { flow: FlowRecord; node: FlowNode; viaFuzzy: boolean; score: number }
      | undefined;

    for (const flow of candidates) {
      const exactAccountMatch = Boolean(
        flow.accountId && effectiveAccountId && flow.accountId === effectiveAccountId
      );
      const exactProjectMatch = Boolean(
        !flow.accountId &&
          flow.projectId &&
          incomingAccountProjectId &&
          flow.projectId === incomingAccountProjectId
      );
      for (const n of flow.nodes) {
        if (n.type !== "trigger") continue;
        const m = matchesTrigger(
          n.data as TriggerNodeData,
          triggerType,
          input.text,
          input.postId
        );
        if (m.matched) {
          const score =
            (exactAccountMatch ? 4 : 0) +
            (exactProjectMatch ? 2 : 0) +
            (m.exactPostMatch ? 1 : 0);
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = {
              flow,
              node: n,
              viaFuzzy: Boolean(m.viaFuzzy),
              score,
            };
          }
          if (score >= 5) break;
        }
      }
      if (bestMatch && bestMatch.score >= 5) break;
    }

    if (bestMatch) {
      targetFlow = bestMatch.flow;
      startNode = bestMatch.node;
      matchedViaFuzzy = bestMatch.viaFuzzy;
    }
  }

  if (!targetFlow || !startNode) {
    db.update(contacts)
      .set({ lastActiveAt: now })
      .where(eq(contacts.id, contact.id))
      .run();

    dispatchAgentWebhook({
      event: "inbound.unmatched_message",
      channel: contact.channel,
      eventType: input.eventType,
      signals: classifyMessageSignals(input.text),
      contact: {
        id: contact.id,
        name: `${contact.firstName} ${contact.lastName}`.trim(),
        username: contact.username,
        tags: contact.tags,
        customFields: contact.customFields,
      },
      message: userMsg,
      matchedFlowId: null,
    });

    return {
      matchedFlowId: null,
      matchedFlowName: null,
      messages: generatedMessages,
      trace: [
        {
          nodeId: "none",
          nodeType: "trigger",
          label: "No Trigger Matched",
          detail: `No active flow matched "${input.text}" (${input.eventType}).`,
        },
      ],
      updatedContact: { ...contact, lastActiveAt: now },
    };
  }

  // Anti-spam per-contact cooldown check (skip only on fresh triggers, not simulator forced flowId)
  if (startNode.type === "trigger" && !input.flowId) {
    const trigData = startNode.data as TriggerNodeData;
    const cooldownHrs = trigData.cooldownHours ?? 0;
    if (cooldownHrs > 0) {
      const lastLog = db
        .select()
        .from(executionLogs)
        .where(
          and(
            eq(executionLogs.flowId, targetFlow.id),
            eq(executionLogs.contactId, contact.id)
          )
        )
        .orderBy(desc(executionLogs.createdAt))
        .get();

      if (lastLog) {
        const elapsedMs = Date.now() - new Date(lastLog.createdAt).getTime();
        if (elapsedMs < cooldownHrs * 3600 * 1000) {
          return {
            matchedFlowId: targetFlow.id,
            matchedFlowName: targetFlow.name,
            messages: generatedMessages,
            skippedByCooldown: true,
            trace: [
              {
                nodeId: startNode.id,
                nodeType: "trigger",
                label: "Anti-Spam Cooldown Active",
                detail: `Skipped duplicate send (${cooldownHrs}h cooldown for ${contact.username}).`,
              },
            ],
            updatedContact: { ...contact, lastActiveAt: now },
          };
        }
      }
    }
  }

  // 3. Traverse the graph
  let currentNode: FlowNode | undefined = startNode;
  const visited = new Set<string>();
  let steps = 0;
  let waitingForInput = false;
  let scheduledJobId: string | undefined;
  let abVariant: "A" | "B" | undefined =
    contact.customFields.ab_variant === "A" || contact.customFields.ab_variant === "B"
      ? (contact.customFields.ab_variant as "A" | "B")
      : undefined;

  while (currentNode && steps < 25) {
    steps++;
    if (visited.has(currentNode.id)) break;
    visited.add(currentNode.id);

    const node: FlowNode = currentNode;
    let nextEdge: FlowEdge | undefined = targetFlow.edges.find(
      (e) => e.source === node.id && !e.sourceHandle
    );

    if (node.type === "trigger") {
      const data = node.data as TriggerNodeData;
      if (
        data.triggerType === "ig_comment" ||
        data.triggerType === "tt_comment"
      ) {
        publicReply = pickPublicReply(data, contact);
      }
      trace.push({
        nodeId: node.id,
        nodeType: "trigger",
        label: data.label || "Trigger",
        detail: `${matchedViaFuzzy ? "Fuzzy-matched" : "Matched"} ${
          data.triggerType
        } ("${input.text}")${publicReply ? " + rotated public reply" : ""}`,
      });
    } else if (node.type === "action") {
      const data = node.data as ActionNodeData;
      if (data.actionType === "add_tag" && data.tag) {
        if (!contact.tags.includes(data.tag)) {
          contact.tags = [...contact.tags, data.tag];
        }
        trace.push({
          nodeId: node.id,
          nodeType: "action",
          label: data.label || "Add Tag",
          detail: `Added tag #${data.tag}`,
        });
      } else if (data.actionType === "remove_tag" && data.tag) {
        contact.tags = contact.tags.filter((t) => t !== data.tag);
        trace.push({
          nodeId: node.id,
          nodeType: "action",
          label: data.label || "Remove Tag",
          detail: `Removed tag #${data.tag}`,
        });
      } else if (data.actionType === "set_field" && data.fieldKey) {
        contact.customFields = {
          ...contact.customFields,
          [data.fieldKey]: data.fieldValue ?? "",
        };
        trace.push({
          nodeId: node.id,
          nodeType: "action",
          label: data.label || "Set Field",
          detail: `Set ${data.fieldKey} = "${data.fieldValue ?? ""}"`,
        });
      } else if (data.actionType === "http_webhook" && data.webhookUrl) {
        fireWebhookAsync(data.webhookUrl, {
          event: "flowchat.action",
          flowId: targetFlow.id,
          flowName: targetFlow.name,
          triggerText: input.text,
          contact,
          timestamp: now,
        });
        trace.push({
          nodeId: node.id,
          nodeType: "action",
          label: data.label || "HTTP Webhook",
          detail: `POST ${data.webhookUrl}`,
        });
      }
    } else if (node.type === "condition") {
      const data = node.data as ConditionNodeData;
      const clickedLink =
        data.field === "clicked_link"
          ? Boolean(
              db
                .select({ id: attributionEvents.id })
                .from(attributionEvents)
                .where(
                  and(
                    eq(attributionEvents.contactId, contact.id),
                    eq(attributionEvents.flowId, targetFlow.id),
                    eq(attributionEvents.eventType, "click")
                  )
                )
                .get()
            )
          : undefined;
      const passed = evaluateCondition(data, contact, input.text, {
        clickedLink,
      });
      const handle = passed ? "true" : "false";
      nextEdge = targetFlow.edges.find(
        (e) => e.source === node.id && e.sourceHandle === handle
      );
      trace.push({
        nodeId: node.id,
        nodeType: "condition",
        label: data.label || "Condition",
        detail: `${data.field} ${data.operator} "${data.value}" → ${
          passed ? "YES" : "NO"
        }`,
      });
    } else if (node.type === "ab_split") {
      const data = node.data as AbSplitNodeData;
      const pctA = Math.min(95, Math.max(5, data.splitPercentA ?? 50));
      const roll = Math.random() * 100;
      const branch = roll < pctA ? "variantA" : "variantB";
      abVariant = branch === "variantA" ? "A" : "B";
      contact.customFields = {
        ...contact.customFields,
        ab_variant: abVariant,
      };
      nextEdge = targetFlow.edges.find(
        (e) => e.source === node.id && e.sourceHandle === branch
      );
      trace.push({
        nodeId: node.id,
        nodeType: "ab_split",
        label: data.label || "A/B Split",
        detail: `Routed to ${
          branch === "variantA"
            ? data.labelA || `Variant A (${pctA}%)`
            : data.labelB || `Variant B (${100 - pctA}%)`
        }`,
      });
    } else if (node.type === "delay") {
      const data = node.data as DelayNodeData;
      const waitMs = delayToMs(data.duration, data.unit);
      if (input.scheduleDelays && waitMs > 10_000 && nextEdge) {
        const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
        const runAt = new Date(Date.now() + waitMs).toISOString();
        db.insert(scheduledJobs)
          .values({
            id: jobId,
            flowId: targetFlow.id,
            contactId: contact.id,
            nextNodeId: nextEdge.target,
            accountId: input.accountId ?? contact.customFields.ig_account_id ?? null,
            channel: contact.channel,
            postId: input.postId ?? null,
            publicBaseUrl: input.publicBaseUrl ?? null,
            triggerText: input.text,
            variant: abVariant ?? null,
            runAt,
            status: "pending",
            error: null,
            createdAt: now,
            executedAt: null,
          })
          .run();
        scheduledJobId = jobId;
        waitingForInput = true;
        trace.push({
          nodeId: node.id,
          nodeType: "delay",
          label: data.label || "Smart Delay",
          detail: `Scheduled follow-up in ${data.duration} ${data.unit} (${jobId})`,
        });
        nextEdge = undefined;
      } else {
        trace.push({
          nodeId: node.id,
          nodeType: "delay",
          label: data.label || "Smart Delay",
          detail: `Simulated wait: ${data.duration} ${data.unit}`,
        });
      }
    } else if (node.type === "ai_reply") {
      const data = node.data as AiReplyNodeData;
      const renderedText = buildSmartAiReply(data, contact, input.text);
      const rawButtons: MessageButton[] =
        data.ctaLabel && data.ctaUrl
          ? [
              {
                id: `ai-cta-${node.id}`,
                label: data.ctaLabel,
                type: "url",
                url: data.ctaUrl,
              },
            ]
          : [];
      const buttons = wrapTrackedButtons(rawButtons, {
        flowId: targetFlow.id,
        postId: input.postId,
        contactId: contact.id,
        projectId: targetFlow.projectId ?? null,
        channel: contact.channel,
        variant: abVariant,
        publicBaseUrl: input.publicBaseUrl,
      });
      const botMsgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
      const msgTs = new Date(Date.now() + steps * 50).toISOString();
      const botMsg: MessageRecord = {
        id: botMsgId,
        contactId: contact.id,
        flowId: targetFlow.id,
        sender: "bot",
        channel: contact.channel,
        eventType: "dm",
        content: renderedText,
        buttons,
        createdAt: msgTs,
      };
      db.insert(messages)
        .values({
          id: botMsg.id,
          contactId: botMsg.contactId,
          flowId: botMsg.flowId,
          accountId: effectiveAccountId ?? null,
          sender: botMsg.sender,
          channel: botMsg.channel,
          eventType: botMsg.eventType,
          content: botMsg.content,
          buttonsJson: JSON.stringify(botMsg.buttons),
          createdAt: botMsg.createdAt,
        })
        .run();

      generatedMessages.push(botMsg);
      trace.push({
        nodeId: node.id,
        nodeType: "ai_reply",
        label: data.label || "AI Smart Reply",
        detail:
          renderedText.length > 55
            ? `${renderedText.slice(0, 55)}…`
            : renderedText,
        messageId: botMsg.id,
      });
    } else if (node.type === "message") {
      const data = node.data as MessageNodeData;
      const renderedText = interpolate(data.text || "", contact);
      const trackedButtons = wrapTrackedButtons(data.buttons || [], {
        flowId: targetFlow.id,
        postId: input.postId,
        contactId: contact.id,
        projectId: targetFlow.projectId ?? null,
        channel: contact.channel,
        variant: abVariant,
        androidUrl: typeof data.androidUrl === "string" ? data.androidUrl : undefined,
        publicBaseUrl: input.publicBaseUrl,
      });
      const botMsgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
      const msgTs = new Date(Date.now() + steps * 50).toISOString();
      const botMsg: MessageRecord = {
        id: botMsgId,
        contactId: contact.id,
        flowId: targetFlow.id,
        sender: "bot",
        channel: contact.channel,
        eventType: "dm",
        content: renderedText,
        buttons: trackedButtons,
        createdAt: msgTs,
      };

      db.insert(messages)
        .values({
          id: botMsg.id,
          contactId: botMsg.contactId,
          flowId: botMsg.flowId,
          accountId: effectiveAccountId ?? null,
          sender: botMsg.sender,
          channel: botMsg.channel,
          eventType: botMsg.eventType,
          content: botMsg.content,
          buttonsJson: JSON.stringify(botMsg.buttons),
          createdAt: botMsg.createdAt,
        })
        .run();

      generatedMessages.push(botMsg);
      trace.push({
        nodeId: node.id,
        nodeType: "message",
        label: data.label || "Send DM",
        detail:
          renderedText.length > 60
            ? `${renderedText.slice(0, 60)}…`
            : renderedText,
      });

      const hasQuickReplyBranches = (data.buttons || []).some(
        (b) =>
          b.type === "quick_reply" &&
          targetFlow!.edges.some(
            (e) => e.source === node.id && e.sourceHandle === b.id
          )
      );

      if (hasQuickReplyBranches) {
        waitingForInput = true;
        nextEdge = undefined;
      }
    }

    if (!nextEdge) break;
    currentNode = targetFlow.nodes.find((n) => n.id === nextEdge!.target);
  }

  // 4. Persist contact updates, flow metrics, and execution log
  const finishedAt = new Date().toISOString();
  db.update(contacts)
    .set({
      tagsJson: JSON.stringify(contact.tags),
      customFieldsJson: JSON.stringify(contact.customFields),
      lastActiveAt: finishedAt,
    })
    .where(eq(contacts.id, contact.id))
    .run();

  const isNewTrigger = input.eventType !== "button_click";
  db.update(flows)
    .set({
      triggerCount: isNewTrigger
        ? sql`${flows.triggerCount} + 1`
        : flows.triggerCount,
      completedCount: waitingForInput
        ? flows.completedCount
        : sql`${flows.completedCount} + 1`,
      updatedAt: finishedAt,
    })
    .where(eq(flows.id, targetFlow.id))
    .run();

  db.insert(executionLogs)
    .values({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      flowId: targetFlow.id,
      contactId: contact.id,
      triggerType: input.eventType,
      triggerText: input.text,
      nodesExecutedJson: JSON.stringify(trace.map((t) => t.nodeId)),
      variant: abVariant ?? null,
      status: waitingForInput ? "waiting" : "completed",
      createdAt: finishedAt,
    })
    .run();

  dispatchAgentWebhook({
    event: "inbound.message",
    channel: contact.channel,
    eventType: input.eventType,
    signals: classifyMessageSignals(input.text),
    contact: {
      id: contact.id,
      name: `${contact.firstName} ${contact.lastName}`.trim(),
      username: contact.username,
      tags: contact.tags,
      customFields: contact.customFields,
    },
    message: userMsg,
    matchedFlowId: targetFlow.id,
    matchedFlowName: targetFlow.name,
    botReplies: generatedMessages.filter((m) => m.sender === "bot"),
  });

  return {
    matchedFlowId: targetFlow.id,
    matchedFlowName: targetFlow.name,
    publicReply,
    messages: generatedMessages,
    trace,
    updatedContact: { ...contact, lastActiveAt: finishedAt },
    ...(scheduledJobId ? { scheduledJobId } : {}),
    ...(abVariant ? { variant: abVariant } : {}),
  };
}

/**
 * Async production execution wrapper: runs the flow graph and upgrades any
 * `ai_reply` nodes using live BYOK LLM + postContext + Playbook Memory
 * (while incrementing `playbook_memories.uses` so conversion rates can be measured).
 */
export async function runFlowExecution(
  input: SimulateInput
): Promise<SimulationResult> {
  const sim = runSimulation(input);
  if (!sim.matchedFlowId) return sim;

  const aiSteps = sim.trace.filter((t) => t.nodeType === "ai_reply");
  if (aiSteps.length === 0) return sim;

  const flowRow = db
    .select()
    .from(flows)
    .where(eq(flows.id, sim.matchedFlowId))
    .get();
  if (!flowRow) return sim;
  const flow = serializeFlow(flowRow);

  const trigNode = flow.nodes.find((n) => n.type === "trigger");
  const postContext =
    (trigNode?.data?.postContext as PostContext | undefined) ?? null;

  const recentMsgs = db
    .select()
    .from(messages)
    .where(eq(messages.contactId, sim.updatedContact.id))
    .orderBy(desc(messages.createdAt))
    .limit(12)
    .all()
    .reverse()
    .map(serializeMessage);

  const inboundSignals = classifyMessageSignals(input.text);
  const rawMemories = db
    .select()
    .from(playbookMemories)
    .orderBy(desc(playbookMemories.revenueCents))
    .all();
  const projectScoped = flow.projectId
    ? rawMemories.filter(
        (m) => m.projectId === flow.projectId || m.projectId === null
      )
    : rawMemories;
  const allMemories = projectScoped.length > 0 ? projectScoped : rawMemories;

  const playbookContext = formatPlaybookContext(allMemories, inboundSignals);

  // Track which top memories were injected so we can measure conversion rate per memory
  if (allMemories.length > 0 && playbookContext) {
    const signalSet = new Set(inboundSignals.map((s) => s.toLowerCase()));
    const topIds = [...allMemories]
      .sort((a, b) => {
        const aMatch = signalSet.has(a.signal.toLowerCase()) ? 1 : 0;
        const bMatch = signalSet.has(b.signal.toLowerCase()) ? 1 : 0;
        return (
          bMatch * 1_000_000 +
          b.revenueCents -
          (aMatch * 1_000_000 + a.revenueCents)
        );
      })
      .slice(0, 5)
      .map((m) => m.id);
    if (topIds.length > 0) {
      db.update(playbookMemories)
        .set({ uses: sql`${playbookMemories.uses} + 1` })
        .where(inArray(playbookMemories.id, topIds))
        .run();
    }
  }

  const msgById = new Map(sim.messages.map((m) => [m.id, m]));
  for (const step of aiSteps) {
    const node = flow.nodes.find((n) => n.id === step.nodeId);
    if (!node || node.type !== "ai_reply") continue;
    const data = node.data as AiReplyNodeData;

    const generated = await generateDynamicAiReply({
      contact: sim.updatedContact,
      recentMessages: recentMsgs,
      systemPrompt: data.systemPrompt,
      fallbackText: data.fallbackText,
      postContext,
      playbookContext: playbookContext || undefined,
    });

    const targetBotMsg = step.messageId ? msgById.get(step.messageId) : undefined;
    if (targetBotMsg && generated.text) {
      targetBotMsg.content = generated.text;
      db.update(messages)
        .set({ content: generated.text })
        .where(eq(messages.id, targetBotMsg.id))
        .run();
      step.detail = `[${generated.provider}] ${
        generated.text.length > 55
          ? `${generated.text.slice(0, 55)}…`
          : generated.text
      }`;
    }
  }

  return sim;
}

/**
 * Resumes a previously scheduled delay job from its `nextNodeId`.
 */
export async function resumeScheduledJob(jobId: string): Promise<{
  ok: boolean;
  messages: MessageRecord[];
  contact?: ContactRecord;
  error?: string;
}> {
  const claimed = db
    .update(scheduledJobs)
    .set({ status: "processing" })
    .where(and(eq(scheduledJobs.id, jobId), eq(scheduledJobs.status, "pending")))
    .run();

  if (claimed.changes === 0) {
    return { ok: false, messages: [], error: "Job not found or already claimed" };
  }

  const job = db
    .select()
    .from(scheduledJobs)
    .where(eq(scheduledJobs.id, jobId))
    .get();

  if (!job) {
    return { ok: false, messages: [], error: "Job not found" };
  }

  const now = new Date().toISOString();
  try {
    // Honor per-account anti-ban velocity cap: defer by 5 minutes if currently throttled
    const safety = getSafetyStatus(Date.now(), job.accountId ?? undefined);
    if (safety.throttled) {
      db.update(scheduledJobs)
        .set({
          status: "pending",
          runAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        })
        .where(eq(scheduledJobs.id, jobId))
        .run();
      return { ok: true, messages: [] };
    }

    const contactRow = db
      .select()
      .from(contacts)
      .where(eq(contacts.id, job.contactId))
      .get();
    const flowRow = db
      .select()
      .from(flows)
      .where(eq(flows.id, job.flowId))
      .get();

    if (!contactRow || !flowRow) {
      db.update(scheduledJobs)
        .set({ status: "failed", error: "Contact or flow missing", executedAt: now })
        .where(eq(scheduledJobs.id, jobId))
        .run();
      return { ok: false, messages: [], error: "Contact or flow missing" };
    }

    const contact = serializeContact(contactRow);
    const pauseState = isContactAutomationPaused(contact);
    if (pauseState.paused || !contact.subscribed) {
      db.update(scheduledJobs)
        .set({
          status: "cancelled",
          error: pauseState.reason || "Contact paused or opted out",
          executedAt: now,
        })
        .where(eq(scheduledJobs.id, jobId))
        .run();
      return { ok: true, messages: [], contact };
    }

    const flow = serializeFlow(flowRow);
    let currentNode = flow.nodes.find((n) => n.id === job.nextNodeId);
    const visited = new Set<string>();
    const generatedMessages: MessageRecord[] = [];
    let abVariant: "A" | "B" | undefined =
      job.variant === "A" || job.variant === "B" ? job.variant : undefined;
    let steps = 0;

    while (currentNode && steps < 15) {
      steps++;
      if (visited.has(currentNode.id)) break;
      visited.add(currentNode.id);

      const node: FlowNode = currentNode;
      let nextEdge: FlowEdge | undefined = flow.edges.find(
        (e) => e.source === node.id && !e.sourceHandle
      );

      if (node.type === "action") {
        const data = node.data as ActionNodeData;
        if (data.actionType === "add_tag" && data.tag && !contact.tags.includes(data.tag)) {
          contact.tags = [...contact.tags, data.tag];
        } else if (data.actionType === "remove_tag" && data.tag) {
          contact.tags = contact.tags.filter((t) => t !== data.tag);
        } else if (data.actionType === "set_field" && data.fieldKey) {
          contact.customFields = {
            ...contact.customFields,
            [data.fieldKey]: data.fieldValue ?? "",
          };
        } else if (data.actionType === "http_webhook" && data.webhookUrl) {
          fireWebhookAsync(data.webhookUrl, {
            event: "flowchat.delayed_action",
            flowId: flow.id,
            contact,
            timestamp: now,
          });
        }
      } else if (node.type === "condition") {
        const data = node.data as ConditionNodeData;
        const clickedLink =
          data.field === "clicked_link"
            ? Boolean(
                db
                  .select({ id: attributionEvents.id })
                  .from(attributionEvents)
                  .where(
                    and(
                      eq(attributionEvents.contactId, contact.id),
                      eq(attributionEvents.flowId, flow.id),
                      eq(attributionEvents.eventType, "click")
                    )
                  )
                  .get()
              )
            : undefined;
        const passed = evaluateCondition(data, contact, job.triggerText, {
          clickedLink,
        });
        nextEdge = flow.edges.find(
          (e) => e.source === node.id && e.sourceHandle === (passed ? "true" : "false")
        );
      } else if (node.type === "ab_split") {
        const data = node.data as AbSplitNodeData;
        const pctA = Math.min(95, Math.max(5, data.splitPercentA ?? 50));
        const branch = Math.random() * 100 < pctA ? "variantA" : "variantB";
        abVariant = branch === "variantA" ? "A" : "B";
        contact.customFields = { ...contact.customFields, ab_variant: abVariant };
        nextEdge = flow.edges.find(
          (e) => e.source === node.id && e.sourceHandle === branch
        );
      } else if (node.type === "delay") {
        const data = node.data as DelayNodeData;
        const waitMs = delayToMs(data.duration, data.unit);
        if (waitMs > 10_000 && nextEdge) {
          db.insert(scheduledJobs)
            .values({
              id: `job-${crypto.randomUUID().slice(0, 8)}`,
              flowId: flow.id,
              contactId: contact.id,
              nextNodeId: nextEdge.target,
              accountId: job.accountId,
              channel: contact.channel,
              postId: job.postId,
              publicBaseUrl: job.publicBaseUrl,
              triggerText: job.triggerText,
              variant: abVariant ?? null,
              runAt: new Date(Date.now() + waitMs).toISOString(),
              status: "pending",
              error: null,
              createdAt: now,
              executedAt: null,
            })
            .run();
          nextEdge = undefined;
        }
      } else if (node.type === "message") {
        const data = node.data as MessageNodeData;
        const renderedText = interpolate(data.text || "", contact);
        const trackedButtons = wrapTrackedButtons(data.buttons || [], {
          flowId: flow.id,
          postId: job.postId ?? undefined,
          contactId: contact.id,
          channel: contact.channel,
          variant: abVariant,
          androidUrl: typeof data.androidUrl === "string" ? data.androidUrl : undefined,
          publicBaseUrl: job.publicBaseUrl ?? undefined,
        });
        const botMsg: MessageRecord = {
          id: `msg-${crypto.randomUUID().slice(0, 8)}`,
          contactId: contact.id,
          flowId: flow.id,
          sender: "bot",
          channel: contact.channel,
          eventType: "dm",
          content: renderedText,
          buttons: trackedButtons,
          createdAt: new Date(Date.now() + steps * 50).toISOString(),
        };
        db.insert(messages)
          .values({
            id: botMsg.id,
            contactId: botMsg.contactId,
            flowId: botMsg.flowId,
            sender: botMsg.sender,
            channel: botMsg.channel,
            eventType: botMsg.eventType,
            content: botMsg.content,
            buttonsJson: JSON.stringify(botMsg.buttons),
            createdAt: botMsg.createdAt,
          })
          .run();
        generatedMessages.push(botMsg);
      } else if (node.type === "ai_reply") {
        const data = node.data as AiReplyNodeData;
        const trigNode = flow.nodes.find((n) => n.type === "trigger");
        const postContext =
          (trigNode?.data?.postContext as PostContext | undefined) ?? null;
        const recentMsgs = db
          .select()
          .from(messages)
          .where(eq(messages.contactId, contact.id))
          .orderBy(desc(messages.createdAt))
          .limit(10)
          .all()
          .reverse()
          .map(serializeMessage);
        const allMemories = db
          .select()
          .from(playbookMemories)
          .orderBy(desc(playbookMemories.revenueCents))
          .all();
        const generated = await generateDynamicAiReply({
          contact,
          recentMessages: recentMsgs,
          systemPrompt: data.systemPrompt,
          fallbackText: data.fallbackText,
          postContext,
          playbookContext: formatPlaybookContext(allMemories) || undefined,
        });
        const rawButtons: MessageButton[] =
          data.ctaLabel && data.ctaUrl
            ? [
                {
                  id: `ai-cta-${node.id}`,
                  label: data.ctaLabel,
                  type: "url",
                  url: data.ctaUrl,
                },
              ]
            : [];
        const buttons = wrapTrackedButtons(rawButtons, {
          flowId: flow.id,
          postId: job.postId ?? undefined,
          contactId: contact.id,
          channel: contact.channel,
          variant: abVariant,
          publicBaseUrl: job.publicBaseUrl ?? undefined,
        });
        const botMsg: MessageRecord = {
          id: `msg-${crypto.randomUUID().slice(0, 8)}`,
          contactId: contact.id,
          flowId: flow.id,
          sender: "bot",
          channel: contact.channel,
          eventType: "dm",
          content: generated.text,
          buttons,
          createdAt: new Date(Date.now() + steps * 50).toISOString(),
        };
        db.insert(messages)
          .values({
            id: botMsg.id,
            contactId: botMsg.contactId,
            flowId: botMsg.flowId,
            sender: botMsg.sender,
            channel: botMsg.channel,
            eventType: botMsg.eventType,
            content: botMsg.content,
            buttonsJson: JSON.stringify(botMsg.buttons),
            createdAt: botMsg.createdAt,
          })
          .run();
        generatedMessages.push(botMsg);
      }

      if (!nextEdge) break;
      currentNode = flow.nodes.find((n) => n.id === nextEdge!.target);
    }

    db.update(contacts)
      .set({
        tagsJson: JSON.stringify(contact.tags),
        customFieldsJson: JSON.stringify(contact.customFields),
        lastActiveAt: now,
      })
      .where(eq(contacts.id, contact.id))
      .run();

    db.update(scheduledJobs)
      .set({ status: "completed", executedAt: now })
      .where(eq(scheduledJobs.id, jobId))
      .run();

    return { ok: true, messages: generatedMessages, contact };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Job execution failed";
    db.update(scheduledJobs)
      .set({ status: "failed", error: msg, executedAt: new Date().toISOString() })
      .where(eq(scheduledJobs.id, jobId))
      .run();
    return { ok: false, messages: [], error: msg };
  }
}
