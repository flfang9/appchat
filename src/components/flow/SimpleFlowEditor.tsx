"use client";

import { useMemo, useState } from "react";
import type { Edge, Node } from "@xyflow/react";
import {
  Zap,
  MessageCircle,
  Smartphone,
  Plus,
  X,
  ShieldCheck,
  Sparkles,
  ExternalLink,
  ArrowRight,
  Shuffle,
  GitBranch,
} from "lucide-react";
import { InstagramIcon } from "../InstagramIcon";
import { TikTokIcon } from "../TikTokIcon";
import type {
  ChannelType,
  MessageButton,
  MessageNodeData,
  TriggerNodeData,
  TriggerType,
} from "@/lib/types";

interface SimpleFlowEditorProps {
  channel: ChannelType;
  nodes: Node[];
  edges: Edge[];
  onGraphChange: (nextNodes: Node[], nextEdges: Edge[]) => void;
  onSwitchToCanvas: () => void;
}

export function isAdvancedFlow(nodes: Node[], edges: Edge[]): boolean {
  const hasAdvancedNode = nodes.some(
    (n) =>
      n.type === "condition" ||
      n.type === "ab_split" ||
      n.type === "ai_reply" ||
      n.type === "delay"
  );
  if (hasAdvancedNode) return true;

  const messageCount = nodes.filter((n) => n.type === "message").length;
  if (messageCount > 2) return true;

  const outCount = new Map<string, number>();
  for (const e of edges) {
    outCount.set(e.source, (outCount.get(e.source) ?? 0) + 1);
    if ((outCount.get(e.source) ?? 0) > 1) return true;
  }

  return false;
}

function previewSpintax(text: string, variantIdx: number): string {
  return text
    .replace(/\{([^{}]+)\}/g, (full, inner: string) => {
      if (!inner.includes("|")) return full;
      const parts = inner.split("|");
      return parts[variantIdx % parts.length] ?? parts[0];
    })
    .replace(/\{\{\s*first_name\s*\}\}/gi, "Alex")
    .replace(/\{\{\s*username\s*\}\}/gi, "@alex");
}

export function SimpleFlowEditor({
  channel,
  nodes,
  edges,
  onGraphChange,
  onSwitchToCanvas,
}: SimpleFlowEditorProps) {
  const [keywordInput, setKeywordInput] = useState("");
  const [previewVariant, setPreviewVariant] = useState(0);

  const isTikTok = channel === "tiktok";
  const advanced = useMemo(() => isAdvancedFlow(nodes, edges), [nodes, edges]);

  // Resolve primary trigger, optional warm opener message, and delivery message
  const { triggerNode, openerNode, deliveryNode, isTwoStep } = useMemo(() => {
    const trig = nodes.find((n) => n.type === "trigger") ?? null;
    const msgNodes = nodes.filter((n) => n.type === "message");

    // Walk from trigger to find first message node
    let firstMsg: Node | null = null;
    if (trig) {
      const visited = new Set<string>([trig.id]);
      let curr = trig.id;
      for (let i = 0; i < 6; i++) {
        const edge = edges.find((e) => e.source === curr && !visited.has(e.target));
        if (!edge) break;
        visited.add(edge.target);
        const targetNode = nodes.find((n) => n.id === edge.target);
        if (!targetNode) break;
        if (targetNode.type === "message") {
          firstMsg = targetNode;
          break;
        }
        curr = targetNode.id;
      }
    }
    if (!firstMsg) firstMsg = msgNodes[0] ?? null;

    if (!firstMsg) {
      return {
        triggerNode: trig,
        openerNode: null,
        deliveryNode: null,
        isTwoStep: false,
      };
    }

    const firstData = firstMsg.data as unknown as MessageNodeData;
    const qrButton = (firstData.buttons || []).find(
      (b) => b.type === "quick_reply"
    );

    if (qrButton) {
      const nextEdge =
        edges.find(
          (e) => e.source === firstMsg.id && e.sourceHandle === qrButton.id
        ) || edges.find((e) => e.source === firstMsg.id);
      const secondMsg = nextEdge
        ? nodes.find((n) => n.id === nextEdge.target && n.type === "message") ??
          null
        : null;

      if (secondMsg) {
        return {
          triggerNode: trig,
          openerNode: firstMsg,
          deliveryNode: secondMsg,
          isTwoStep: true,
        };
      }
    }

    return {
      triggerNode: trig,
      openerNode: null,
      deliveryNode: firstMsg,
      isTwoStep: false,
    };
  }, [nodes, edges]);

  const trigData = (triggerNode?.data ?? {
    label: isTikTok ? "TikTok Comment" : "IG Comment",
    triggerType: isTikTok ? "tt_comment" : "ig_comment",
    keywords: ["LINK"],
    matchMode: "contains",
    fuzzyMatch: true,
    publicReplies: [],
  }) as TriggerNodeData;

  const openerData = (openerNode?.data ?? null) as MessageNodeData | null;
  const deliveryData = (deliveryNode?.data ?? {
    label: "Send DM",
    text: "{Hey|Hi} {{first_name}}! Here is the link you asked for:",
    buttons: [],
  }) as MessageNodeData & { androidUrl?: string };

  const publicReplies = useMemo(() => {
    if (Array.isArray(trigData.publicReplies) && trigData.publicReplies.length > 0) {
      return trigData.publicReplies;
    }
    if (trigData.publicReply?.trim()) {
      return [trigData.publicReply];
    }
    return [""];
  }, [trigData.publicReplies, trigData.publicReply]);

  const isCommentTrigger =
    trigData.triggerType === "ig_comment" ||
    trigData.triggerType === "tt_comment";

  const urlButton: MessageButton | undefined = (deliveryData.buttons || []).find(
    (b) => b.type === "url"
  );
  const openerQuickReply: MessageButton | undefined = (
    openerData?.buttons || []
  ).find((b) => b.type === "quick_reply");

  // --- Graph mutators ---
  const updateTrigger = (patch: Partial<TriggerNodeData>) => {
    if (!triggerNode) return;
    const merged = { ...trigData, ...patch };
    const nextNodes = nodes.map((n) =>
      n.id === triggerNode.id ? { ...n, data: merged } : n
    );
    onGraphChange(nextNodes, edges);
  };

  const addKeyword = (raw: string) => {
    const cleaned = raw.trim().toUpperCase();
    if (!cleaned) return;
    const current = trigData.keywords || [];
    if (current.includes(cleaned)) return;
    updateTrigger({ keywords: [...current, cleaned] });
  };

  const removeKeyword = (idx: number) => {
    const next = (trigData.keywords || []).filter((_, i) => i !== idx);
    updateTrigger({ keywords: next });
  };

  const updatePublicReplies = (nextList: string[]) => {
    const nonEmpty = nextList.map((s) => s);
    updateTrigger({
      publicReplies: nonEmpty,
      publicReply: nonEmpty.find((s) => s.trim()) || "",
    });
  };

  const updateMessageNode = (
    nodeId: string,
    patch: Partial<MessageNodeData & { androidUrl?: string }>
  ) => {
    const nextNodes = nodes.map((n) =>
      n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
    );
    onGraphChange(nextNodes, edges);
  };

  const updateUrlButton = (patch: Partial<MessageButton>) => {
    if (!deliveryNode) return;
    const existingButtons = deliveryData.buttons || [];
    const idx = existingButtons.findIndex((b) => b.type === "url");
    let nextButtons: MessageButton[];
    if (idx >= 0) {
      nextButtons = existingButtons.map((b, i) =>
        i === idx ? { ...b, ...patch } : b
      );
    } else {
      nextButtons = [
        ...existingButtons,
        {
          id: `btn-${Math.random().toString(36).slice(2, 7)}`,
          label: patch.label || "Download App",
          type: "url",
          url: patch.url || "https://apps.apple.com/app/id000000000",
        },
      ];
    }
    updateMessageNode(deliveryNode.id, { buttons: nextButtons });
  };

  const toggleTwoStep = (enable: boolean) => {
    if (enable === isTwoStep) return;

    if (enable && deliveryNode) {
      const openerId = `msg-warm-${Math.random().toString(36).slice(2, 6)}`;
      const btnId = `b-warm-${Math.random().toString(36).slice(2, 5)}`;
      const newOpener: Node = {
        id: openerId,
        type: "message",
        position: {
          x: Math.max(360, deliveryNode.position.x),
          y: deliveryNode.position.y,
        },
        data: {
          label: "Warm Opener (Linkless)",
          text: "{Hey|Hi|Yo} {{first_name}}! Saw your comment — want me to send over the link?",
          buttons: [{ id: btnId, label: "Yes, send it!", type: "quick_reply" }],
        },
      };

      const shiftedNodes = nodes.map((n) =>
        n.id === deliveryNode.id
          ? {
              ...n,
              position: { x: deliveryNode.position.x + 360, y: deliveryNode.position.y },
            }
          : n
      );

      // Rewire edges that previously pointed to deliveryNode so they point to openerId
      const rewiredEdges = edges.map((e) =>
        e.target === deliveryNode.id ? { ...e, target: openerId } : e
      );
      rewiredEdges.push({
        id: `e-warm-${Math.random().toString(36).slice(2, 6)}`,
        source: openerId,
        sourceHandle: btnId,
        target: deliveryNode.id,
        animated: true,
        label: "Tapped",
      });

      onGraphChange([...shiftedNodes, newOpener], rewiredEdges);
    } else if (!enable && openerNode && deliveryNode) {
      // Remove openerNode and rewire incoming edges directly to deliveryNode
      const remainingNodes = nodes
        .filter((n) => n.id !== openerNode.id)
        .map((n) =>
          n.id === deliveryNode.id
            ? { ...n, position: { x: openerNode.position.x, y: openerNode.position.y } }
            : n
        );
      const rewiredEdges = edges
        .filter((e) => e.source !== openerNode.id)
        .map((e) =>
          e.target === openerNode.id ? { ...e, target: deliveryNode.id } : e
        );
      onGraphChange(remainingNodes, rewiredEdges);
    }
  };

  // Preview strings
  const sampleKeyword = trigData.keywords?.[0] || "LINK";
  const activePublicReply =
    publicReplies.filter((r) => r.trim())[
      previewVariant % Math.max(1, publicReplies.filter((r) => r.trim()).length)
    ] || "";
  const previewOpenerText = openerData
    ? previewSpintax(openerData.text || "", previewVariant)
    : "";
  const previewDeliveryText = previewSpintax(
    deliveryData.text || "",
    previewVariant
  );

  return (
    <div className="flex-1 overflow-y-auto bg-[#FAFAFA]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Advanced flow non-blocking callout */}
        {advanced && (
          <div className="rounded-xl bg-white border border-zinc-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-zinc-700">
              <GitBranch className="w-4 h-4 text-zinc-900 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-zinc-950">
                  This flow contains advanced branches
                </span>{" "}
                (Conditions, AI Smart Reply, Delays, or multiple paths). You can
                edit the Trigger &amp; Opener below, or switch to Canvas Mode to
                edit every branch.
              </div>
            </div>
            <button
              type="button"
              onClick={onSwitchToCanvas}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors shrink-0"
            >
              Switch to Canvas Mode
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Step 1 & Step 2 Linear Builder */}
          <div className="lg:col-span-7 space-y-5">
            {/* STEP 1: TRIGGER */}
            <section className="rounded-2xl bg-white border border-zinc-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-zinc-950 text-white text-[11px] font-semibold">
                    1
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-950 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-zinc-600" />
                      When this happens
                    </h2>
                  </div>
                </div>
                <span className="text-[11px] font-medium text-zinc-400">
                  Trigger
                </span>
              </div>

              <div className="p-5 space-y-4">
                {/* Trigger type selector */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-700">
                    Trigger Event
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(isTikTok
                      ? ([
                          ["tt_comment", "TikTok Comment"],
                          ["tt_dm_keyword", "TikTok DM"],
                        ] as [TriggerType, string][])
                      : ([
                          ["ig_comment", "Reel / Post Comment"],
                          ["dm_keyword", "Inbound DM"],
                          ["story_reply", "Story Reply"],
                        ] as [TriggerType, string][])
                    ).map(([type, label]) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => updateTrigger({ triggerType: type })}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                          trigData.triggerType === type
                            ? "bg-zinc-950 text-white border-zinc-950"
                            : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Keywords */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-zinc-700">
                      Trigger Keywords
                    </label>
                    <select
                      value={trigData.matchMode || "contains"}
                      onChange={(e) =>
                        updateTrigger({
                          matchMode: e.target.value as
                            | "contains"
                            | "exact"
                            | "any",
                        })
                      }
                      className="text-[11px] rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-zinc-700 focus:outline-none focus:border-zinc-950"
                    >
                      <option value="contains">Contains keyword</option>
                      <option value="exact">Exact match</option>
                      <option value="any">Any message</option>
                    </select>
                  </div>

                  {trigData.matchMode !== "any" && (
                    <div className="rounded-lg border border-zinc-200 bg-white p-2 flex flex-wrap items-center gap-1.5 focus-within:border-zinc-950">
                      {(trigData.keywords || []).map((kw, idx) => (
                        <span
                          key={`${kw}-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-950 text-white text-xs font-semibold"
                        >
                          {kw}
                          <button
                            type="button"
                            onClick={() => removeKeyword(idx)}
                            className="text-zinc-400 hover:text-white"
                            aria-label={`Remove ${kw}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={keywordInput}
                        onChange={(e) => setKeywordInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            addKeyword(keywordInput);
                            setKeywordInput("");
                          }
                        }}
                        onBlur={() => {
                          if (keywordInput.trim()) {
                            addKeyword(keywordInput);
                            setKeywordInput("");
                          }
                        }}
                        placeholder="Type keyword + Enter (e.g. APP, LINK)"
                        className="flex-1 min-w-[140px] text-xs px-1 py-0.5 focus:outline-none text-zinc-900 placeholder:text-zinc-400"
                      />
                    </div>
                  )}

                  {/* Fuzzy match toggle */}
                  <label className="flex items-center justify-between pt-1 cursor-pointer">
                    <span className="text-xs text-zinc-600 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      Typo-tolerant fuzzy match (e.g. &ldquo;gude&rdquo;,
                      &ldquo;lnk&rdquo;)
                    </span>
                    <input
                      type="checkbox"
                      checked={trigData.fuzzyMatch !== false}
                      onChange={(e) =>
                        updateTrigger({ fuzzyMatch: e.target.checked })
                      }
                      className="w-4 h-4 accent-zinc-950 rounded"
                    />
                  </label>
                </div>

                {/* Rotating public comment replies */}
                {isCommentTrigger && (
                  <div className="space-y-2 pt-2 border-t border-zinc-100">
                    <div className="flex items-center justify-between">
                      <div>
                        <label className="text-xs font-medium text-zinc-700 block">
                          Rotating Public Comment Replies
                        </label>
                        <p className="text-[11px] text-zinc-400">
                          Randomly rotates replies so comments look natural and
                          avoid spam flags.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          updatePublicReplies([...publicReplies, ""])
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md border border-zinc-200 hover:bg-zinc-50 text-zinc-700"
                      >
                        <Plus className="w-3 h-3" />
                        Add variant
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {publicReplies.map((reply, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-zinc-400 w-4 text-right tabular-nums">
                            {idx + 1}.
                          </span>
                          <input
                            type="text"
                            value={reply}
                            onChange={(e) => {
                              const next = [...publicReplies];
                              next[idx] = e.target.value;
                              updatePublicReplies(next);
                            }}
                            placeholder="Just sent it to your DMs! Check your inbox ✨"
                            className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
                          />
                          {publicReplies.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                updatePublicReplies(
                                  publicReplies.filter((_, i) => i !== idx)
                                )
                              }
                              className="p-1.5 text-zinc-400 hover:text-zinc-900"
                              aria-label="Remove public reply"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* STEP 2: ANTI-BAN WARM OPENER & DM */}
            <section className="rounded-2xl bg-white border border-zinc-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-zinc-950 text-white text-[11px] font-semibold">
                    2
                  </span>
                  <h2 className="text-sm font-semibold text-zinc-950 flex items-center gap-1.5">
                    <MessageCircle className="w-3.5 h-3.5 text-zinc-600" />
                    Anti-Ban Warm Opener &amp; DM
                  </h2>
                </div>
                <span className="text-[11px] font-medium text-emerald-600">
                  Spintax ready
                </span>
              </div>

              <div className="p-5 space-y-4">
                {/* 2-Step Warm Opener toggle */}
                <div className="rounded-xl bg-[#FAFAFA] border border-zinc-200/80 p-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                      2-Step Linkless Warm Opener
                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-medium">
                        Recommended
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Sends a friendly linkless DM first. Your link is only
                      delivered after they tap &ldquo;Yes&rdquo; — higher reply
                      rate, lower spam risk.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={isTwoStep}
                    onChange={(e) => toggleTwoStep(e.target.checked)}
                    className="w-4 h-4 accent-zinc-950 rounded mt-1 shrink-0 cursor-pointer"
                  />
                </div>

                {/* Warm Opener fields when enabled */}
                {isTwoStep && openerNode && openerData && (
                  <div className="space-y-3 p-4 rounded-xl border border-zinc-200/90 bg-white">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-900">
                        Step 2A · Warm Opener DM (no link)
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateMessageNode(openerNode.id, {
                              text: `${openerData.text || ""}{Hey|Hi|Yo} `,
                            })
                          }
                          className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700"
                        >
                          + {"{Hey|Hi|Yo}"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateMessageNode(openerNode.id, {
                              text: `${openerData.text || ""}{{first_name}}`,
                            })
                          }
                          className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700"
                        >
                          + {"{{first_name}}"}
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={openerData.text || ""}
                      onChange={(e) =>
                        updateMessageNode(openerNode.id, {
                          text: e.target.value,
                        })
                      }
                      placeholder="{Hey|Hi|Yo} {{first_name}}! Want me to send over the link?"
                      className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:border-zinc-950"
                    />

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-zinc-600">
                        Quick-Reply Button Label
                      </label>
                      <input
                        type="text"
                        value={openerQuickReply?.label || "Yes, send it!"}
                        onChange={(e) => {
                          const nextButtons = (openerData.buttons || []).map(
                            (b) =>
                              b.type === "quick_reply"
                                ? { ...b, label: e.target.value }
                                : b
                          );
                          updateMessageNode(openerNode.id, {
                            buttons: nextButtons,
                          });
                        }}
                        className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus:border-zinc-950"
                      />
                    </div>
                  </div>
                )}

                {/* Main / Follow-up Delivery DM */}
                {deliveryNode && (
                  <div className="space-y-3 p-4 rounded-xl border border-zinc-200/90 bg-white">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-zinc-900">
                        {isTwoStep
                          ? "Step 2B · Follow-up DM (sent after tap)"
                          : "Direct DM Copy"}
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateMessageNode(deliveryNode.id, {
                              text: `${deliveryData.text || ""}{Hey|Hi|Yo} `,
                            })
                          }
                          className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700"
                        >
                          + {"{Hey|Hi|Yo}"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateMessageNode(deliveryNode.id, {
                              text: `${deliveryData.text || ""}{{first_name}}`,
                            })
                          }
                          className="text-[10px] font-medium px-2 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700"
                        >
                          + {"{{first_name}}"}
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      value={deliveryData.text || ""}
                      onChange={(e) =>
                        updateMessageNode(deliveryNode.id, {
                          text: e.target.value,
                        })
                      }
                      placeholder="{Awesome|Here you go} {{first_name}}! Tap below to open:"
                      className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:outline-none focus:border-zinc-950"
                    />
                    <p className="text-[11px] text-zinc-400">
                      Tip: Use single-brace Spintax like{" "}
                      <code className="px-1 py-0.5 rounded bg-zinc-100 text-zinc-700">
                        {"{Hey|Hi|Yo}"}
                      </code>{" "}
                      to automatically randomize phrasing per recipient.
                    </p>

                    {/* Tracked Button + iOS/Android URLs */}
                    <div className="pt-2 border-t border-zinc-100 space-y-2.5">
                      <div className="text-[11px] font-semibold text-zinc-800 flex items-center gap-1.5">
                        <ExternalLink className="w-3 h-3 text-zinc-500" />
                        Tracked CTA Button (auto-minted via /l/[code])
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-zinc-600">
                            Button Label
                          </label>
                          <input
                            type="text"
                            value={urlButton?.label || ""}
                            onChange={(e) =>
                              updateUrlButton({ label: e.target.value })
                            }
                            placeholder="Download App"
                            className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus:border-zinc-950"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-zinc-600">
                            iOS / Primary URL
                          </label>
                          <input
                            type="url"
                            value={urlButton?.url || ""}
                            onChange={(e) =>
                              updateUrlButton({ url: e.target.value })
                            }
                            placeholder="https://apps.apple.com/app/id000000000"
                            className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-950"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-zinc-600">
                          Android Play Store URL{" "}
                          <span className="text-zinc-400 font-normal">
                            (optional — for OS-aware deep links)
                          </span>
                        </label>
                        <input
                          type="url"
                          value={deliveryData.androidUrl || ""}
                          onChange={(e) =>
                            updateMessageNode(deliveryNode.id, {
                              androidUrl: e.target.value,
                            })
                          }
                          placeholder="https://play.google.com/store/apps/details?id=com.yourapp"
                          className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-mono text-zinc-900 focus:outline-none focus:border-zinc-950"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Right Column: STEP 3 LIVE MOBILE DM PREVIEW */}
          <div className="lg:col-span-5 lg:sticky lg:top-6">
            <section className="rounded-2xl bg-white border border-zinc-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-zinc-950 text-white text-[10px] font-semibold">
                    3
                  </span>
                  <h2 className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-zinc-600" />
                    Live Mobile Preview
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewVariant((v) => v + 1)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md border border-zinc-200 hover:bg-zinc-50 text-zinc-700"
                  title="Cycle Spintax and rotating comment reply"
                >
                  <Shuffle className="w-3 h-3" />
                  Shuffle
                </button>
              </div>

              <div className="p-4 bg-[#FAFAFA]">
                {/* Phone Frame */}
                <div className="mx-auto max-w-[310px] rounded-[24px] bg-white border border-zinc-200 shadow-xs overflow-hidden">
                  {/* Phone Header */}
                  <div className="px-4 py-2.5 border-b border-zinc-100 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-zinc-950 text-white flex items-center justify-center">
                        {isTikTok ? (
                          <TikTokIcon className="w-3 h-3" />
                        ) : (
                          <InstagramIcon className="w-3 h-3" />
                        )}
                      </div>
                      <div>
                        <div className="text-[11px] font-semibold text-zinc-950 leading-tight">
                          @youraccount
                        </div>
                        <div className="text-[9px] text-emerald-600 font-medium">
                          Auto-DM Preview
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-zinc-400">Now</span>
                  </div>

                  {/* Comment + Public Reply section (if comment trigger) */}
                  {isCommentTrigger && (
                    <div className="px-3.5 py-3 bg-zinc-50/90 border-b border-zinc-100 space-y-2">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                        Reel / Post Comment
                      </div>
                      <div className="text-xs text-zinc-800">
                        <span className="font-semibold">@alex</span>{" "}
                        {sampleKeyword}
                      </div>
                      {activePublicReply && (
                        <div className="pl-3 border-l-2 border-zinc-200 text-[11px] text-zinc-600">
                          <span className="font-semibold text-zinc-900">
                            @youraccount
                          </span>{" "}
                          {activePublicReply}
                        </div>
                      )}
                    </div>
                  )}

                  {/* DM Thread */}
                  <div className="p-3.5 space-y-2.5 min-h-[220px]">
                    <div className="text-center text-[10px] text-zinc-400">
                      Direct Message
                    </div>

                    {!isCommentTrigger && (
                      <div className="flex justify-end">
                        <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-zinc-950 text-white px-3 py-2 text-xs">
                          {sampleKeyword}
                        </div>
                      </div>
                    )}

                    {/* 2-Step Warm Opener */}
                    {isTwoStep && openerData && (
                      <>
                        <div className="flex justify-start">
                          <div className="max-w-[88%] rounded-2xl rounded-bl-sm bg-zinc-100 border border-zinc-200/70 px-3 py-2 space-y-2">
                            <p className="text-xs text-zinc-800 whitespace-pre-wrap leading-relaxed">
                              {previewOpenerText || "Write your warm opener…"}
                            </p>
                            <div className="px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 text-center text-[11px] font-semibold text-zinc-950">
                              {openerQuickReply?.label || "Yes, send it!"}
                            </div>
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <div className="rounded-2xl rounded-br-sm bg-zinc-950 text-white px-3 py-1.5 text-[11px] font-medium">
                            {openerQuickReply?.label || "Yes, send it!"}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Final Delivery DM */}
                    <div className="flex justify-start">
                      <div className="max-w-[88%] rounded-2xl rounded-bl-sm bg-zinc-100 border border-zinc-200/70 px-3 py-2 space-y-2">
                        <p className="text-xs text-zinc-800 whitespace-pre-wrap leading-relaxed">
                          {previewDeliveryText || "Write your DM copy…"}
                        </p>
                        {(urlButton?.label || urlButton?.url) && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-zinc-950 text-white text-center text-[11px] font-medium flex items-center justify-center gap-1">
                            <span>{urlButton?.label || "Open Link"}</span>
                            <ExternalLink className="w-3 h-3" />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Canvas Mode hint */}
                <div className="mt-4 rounded-xl bg-white border border-zinc-200/80 p-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                    <Sparkles className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
                    <span>
                      Need conditions, AI Q&amp;A, or A/B splits?
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onSwitchToCanvas}
                    className="text-[11px] font-semibold text-zinc-950 hover:underline shrink-0"
                  >
                    Open Canvas →
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
