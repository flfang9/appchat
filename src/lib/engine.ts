import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  contacts,
  executionLogs,
  flows,
  messages,
  smartLinks,
} from "@/db/schema";
import { serializeContact, serializeFlow } from "./serializers";
import {
  evaluateCondition,
  interpolate,
  isOptOutMessage,
  matchesTrigger,
  pickPublicReply,
} from "./rules";
import { classifyMessageSignals, dispatchAgentWebhook } from "./intelligence";
import { getSafetyStatus, isContactAutomationPaused } from "./safety";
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

function fireWebhookAsync(
  url: string,
  payload: Record<string, unknown>
): void {
  if (!url.startsWith("http://") && !url.startsWith("https://")) return;
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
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
}

function wrapTrackedButtons(
  buttons: MessageButton[],
  opts: {
    flowId: string;
    postId?: string;
    contactId: string;
    publicBaseUrl?: string;
  }
): MessageButton[] {
  const now = new Date().toISOString();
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
            label: template.label || btn.label,
            iosUrl: template.iosUrl,
            androidUrl: template.androidUrl,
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
        label: btn.label,
        iosUrl: btn.url,
        androidUrl: "",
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

  // 1d. Anti-Ban Hourly/Daily Velocity Guard
  const safety = getSafetyStatus();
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

    const candidates = input.flowId
      ? allFlowRows.filter((f) => f.id === input.flowId)
      : allFlowRows.filter((f) => f.status === "active");

    for (const flow of candidates) {
      for (const n of flow.nodes) {
        if (n.type !== "trigger") continue;
        const m = matchesTrigger(
          n.data as TriggerNodeData,
          triggerType,
          input.text,
          input.postId
        );
        if (m.matched) {
          if (m.exactPostMatch) {
            targetFlow = flow;
            startNode = n;
            matchedViaFuzzy = Boolean(m.viaFuzzy);
            break;
          }
          if (!targetFlow) {
            targetFlow = flow;
            startNode = n;
            matchedViaFuzzy = Boolean(m.viaFuzzy);
          }
        }
      }
      if (
        targetFlow &&
        startNode &&
        typeof (startNode.data as TriggerNodeData).postId === "string" &&
        (startNode.data as TriggerNodeData).postId !== "" &&
        String((startNode.data as TriggerNodeData).postId).toLowerCase() !== "any"
      ) {
        break;
      }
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
          event: "appchat.action",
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
      const passed = evaluateCondition(data, contact, input.text);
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
      trace.push({
        nodeId: node.id,
        nodeType: "delay",
        label: data.label || "Smart Delay",
        detail: `Simulated wait: ${data.duration} ${data.unit}`,
      });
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
      });
    } else if (node.type === "message") {
      const data = node.data as MessageNodeData;
      const renderedText = interpolate(data.text || "", contact);
      const trackedButtons = wrapTrackedButtons(data.buttons || [], {
        flowId: targetFlow.id,
        postId: input.postId,
        contactId: contact.id,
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
      triggerCount: targetFlow.triggerCount + (isNewTrigger ? 1 : 0),
      completedCount: targetFlow.completedCount + (waitingForInput ? 0 : 1),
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
  };
}
