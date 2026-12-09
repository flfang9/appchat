"use client";

import { useState } from "react";
import { Plus, Trash2, X, Copy, ExternalLink, Sparkles } from "lucide-react";
import type {
  AbSplitNodeData,
  ActionNodeData,
  AiReplyNodeData,
  AnyNodeData,
  ConditionNodeData,
  DelayNodeData,
  FlowNode,
  MessageButton,
  MessageNodeData,
  TriggerNodeData,
} from "@/lib/types";

interface NodeInspectorProps {
  node: FlowNode;
  onChange: (nodeId: string, newData: AnyNodeData) => void;
  onDuplicate: (nodeId: string) => void;
  onDelete: (nodeId: string) => void;
  onClose: () => void;
}

export function NodeInspector({
  node,
  onChange,
  onDuplicate,
  onDelete,
  onClose,
}: NodeInspectorProps) {
  const [kwInput, setKwInput] = useState("");

  const update = (patch: Record<string, unknown>) => {
    onChange(node.id, { ...node.data, ...patch } as AnyNodeData);
  };

  return (
    <div className="w-[340px] shrink-0 bg-white border-l border-slate-200 flex flex-col h-full overflow-hidden shadow-lg shadow-slate-900/5">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Configure {node.type.replace("_", " ")}
          </div>
          <div className="text-sm font-semibold text-zinc-950 truncate">
            {node.data.label || "Step Settings"}
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
        {/* Common Label */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Step Name
          </label>
          <input
            type="text"
            value={node.data.label || ""}
            onChange={(e) => update({ label: e.target.value })}
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>

        {/* TRIGGER */}
        {node.type === "trigger" && (() => {
          const d = node.data as TriggerNodeData;
          const keywords = d.keywords || [];

          const addKeyword = (raw: string) => {
            const clean = raw.trim();
            if (!clean) return;
            if (!keywords.some((k) => k.toLowerCase() === clean.toLowerCase())) {
              update({ keywords: [...keywords, clean] });
            }
            setKwInput("");
          };

          const removeKeyword = (idx: number) => {
            update({ keywords: keywords.filter((_, i) => i !== idx) });
          };

          return (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Trigger Event
                </label>
                <select
                  value={d.triggerType}
                  onChange={(e) => update({ triggerType: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                >
                  <option value="ig_comment">Instagram Post / Reel Comment</option>
                  <option value="dm_keyword">Instagram DM Keyword</option>
                  <option value="story_reply">Instagram Story Reply</option>
                  <option value="tt_comment">TikTok Video Comment</option>
                  <option value="tt_dm_keyword">TikTok DM Keyword</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Match Rule
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 text-xs font-semibold">
                  {(
                    [
                      ["contains", "Contains"],
                      ["exact", "Exact"],
                      ["any", "Any"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => update({ matchMode: val })}
                      className={`py-1.5 rounded-lg transition-all ${
                        d.matchMode === val
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {d.matchMode !== "any" && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Trigger Keywords
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {keywords.map((kw, idx) => (
                      <span
                        key={`${kw}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-950 text-white text-[11px] font-semibold"
                      >
                        {kw}
                        <button
                          type="button"
                          onClick={() => removeKeyword(idx)}
                          className="hover:text-rose-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={kwInput}
                      onChange={(e) => setKwInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === ",") {
                          e.preventDefault();
                          addKeyword(kwInput);
                        }
                      }}
                      placeholder="Type keyword + Enter (e.g. GUIDE)"
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                    <button
                      type="button"
                      onClick={() => addKeyword(kwInput)}
                      className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}

              {(d.triggerType === "ig_comment" ||
                d.triggerType === "tt_comment") && (() => {
                const replies =
                  d.publicReplies && d.publicReplies.length > 0
                    ? d.publicReplies
                    : d.publicReply
                    ? [d.publicReply]
                    : [];

                return (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Target Post / Reel ID (Optional)
                      </label>
                      <input
                        type="text"
                        value={typeof d.postId === "string" && d.postId !== "any" ? d.postId : ""}
                        onChange={(e) =>
                          update({ postId: e.target.value.trim() || "any" })
                        }
                        placeholder="Leave blank for any post, or paste Post/Reel ID"
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                      <p className="mt-1 text-[11px] text-slate-400">
                        Exact Post ID matches always take priority over &ldquo;any post&rdquo; flows.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Exclude Keywords (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={(d.excludeKeywords || []).join(", ")}
                        onChange={(e) =>
                          update({
                            excludeKeywords: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="e.g. scam, fake, spam"
                        className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                      />
                    </div>

                    <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-600">
                        Rotating Public Replies ({replies.length})
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          update({
                            publicReplies: [
                              ...replies,
                              "Just dropped it in your DMs! 🙌",
                            ],
                          })
                        }
                        className="text-[11px] font-semibold text-zinc-900 hover:text-zinc-600"
                      >
                        + Add Variant
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Rotates randomly across variants to prevent IG spam flags.
                    </p>
                    {replies.map((rep, idx) => (
                      <div key={idx} className="flex gap-1.5">
                        <input
                          type="text"
                          value={rep}
                          onChange={(e) => {
                            const next = replies.map((r, i) =>
                              i === idx ? e.target.value : r
                            );
                            update({ publicReplies: next, publicReply: next[0] });
                          }}
                          className="flex-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = replies.filter((_, i) => i !== idx);
                            update({
                              publicReplies: next,
                              publicReply: next[0] || "",
                            });
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    </div>
                  </div>
                );
              })()}

              {/* Anti-Spam & Fuzzy Controls */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <span>Typo-Tolerant Fuzzy Match</span>
                  <input
                    type="checkbox"
                    checked={d.fuzzyMatch !== false}
                    onChange={(e) => update({ fuzzyMatch: e.target.checked })}
                    className="rounded accent-blue-600 w-4 h-4"
                  />
                </label>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Anti-Spam Cooldown (hours per user)
                  </label>
                  <select
                    value={d.cooldownHours ?? 0}
                    onChange={(e) =>
                      update({ cooldownHours: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value={0}>No cooldown (fire every time)</option>
                    <option value={1}>1 hour cooldown</option>
                    <option value={12}>12 hour cooldown</option>
                    <option value={24}>24 hour cooldown (recommended)</option>
                  </select>
                </div>
              </div>
            </>
          );
        })()}

        {/* MESSAGE */}
        {node.type === "message" && (() => {
          const d = node.data as MessageNodeData;
          const buttons = d.buttons || [];

          const addButton = (type: "quick_reply" | "url") => {
            const newBtn: MessageButton = {
              id: `btn-${Math.random().toString(36).slice(2, 7)}`,
              label: type === "url" ? "Open Link" : "Yes, send it!",
              type,
              ...(type === "url" ? { url: "https://example.com" } : {}),
            };
            update({ buttons: [...buttons, newBtn] });
          };

          const updateButton = (idx: number, patch: Partial<MessageButton>) => {
            const next = buttons.map((b, i) =>
              i === idx ? { ...b, ...patch } : b
            );
            update({ buttons: next });
          };

          const removeButton = (idx: number) => {
            update({ buttons: buttons.filter((_, i) => i !== idx) });
          };

          const previewText = (d.text || "")
            .replace(/\{\{\s*first_name\s*\}\}/gi, "Sarah")
            .replace(/\{\{\s*username\s*\}\}/gi, "@sarah.creates");

          return (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  DM Message Copy
                </label>
                <textarea
                  rows={4}
                  value={d.text || ""}
                  onChange={(e) => update({ text: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {["{{first_name}}", "{{username}}"].map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => update({ text: `${d.text || ""} ${token}` })}
                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-zinc-100 hover:bg-zinc-200 text-zinc-800 transition-colors"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      {token}
                    </button>
                  ))}
                </div>
              </div>

              {/* Buttons */}
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600">
                    Buttons ({buttons.length})
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => addButton("quick_reply")}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-zinc-950 text-white hover:bg-zinc-800"
                    >
                      <Plus className="w-3 h-3" /> Quick Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => addButton("url")}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                    >
                      <Plus className="w-3 h-3" /> URL
                    </button>
                  </div>
                </div>

                {buttons.map((btn, idx) => (
                  <div
                    key={btn.id}
                    className="rounded-xl border border-slate-200 p-2.5 space-y-2 bg-slate-50/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        {btn.type === "url" ? "URL Button" : "Quick Reply Branch"}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeButton(idx)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={btn.label}
                      onChange={(e) => updateButton(idx, { label: e.target.value })}
                      placeholder="Button label"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    {btn.type === "url" && (
                      <input
                        type="url"
                        value={btn.url || ""}
                        onChange={(e) => updateButton(idx, { url: e.target.value })}
                        placeholder="https://..."
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono"
                      />
                    )}
                  </div>
                ))}
              </div>

              {/* Live DM Preview */}
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Live DM Preview
                </span>
                <div className="rounded-2xl bg-slate-100 p-3 space-y-2">
                  <div className="rounded-2xl rounded-bl-sm bg-white border border-slate-200/80 px-3 py-2 text-xs text-slate-800 whitespace-pre-wrap shadow-2xs">
                    {previewText || "Type a message above…"}
                  </div>
                  {buttons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {buttons.map((b) => (
                        <span
                          key={b.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-950 text-white text-[11px] font-medium"
                        >
                          {b.label}
                          {b.type === "url" && (
                            <ExternalLink className="w-2.5 h-2.5" />
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          );
        })()}

        {/* CONDITION */}
        {node.type === "condition" && (() => {
          const d = node.data as ConditionNodeData;
          return (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Check Property
                </label>
                <select
                  value={d.field}
                  onChange={(e) => update({ field: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="tag">Contact Tag</option>
                  <option value="clicked_link">Clicked Tracked Link</option>
                  <option value="custom_field">Custom Field</option>
                  <option value="last_message">Last Message Text</option>
                </select>
              </div>

              {d.field === "custom_field" && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Custom Field Key
                  </label>
                  <input
                    type="text"
                    value={d.key || ""}
                    onChange={(e) => update({ key: e.target.value })}
                    placeholder="e.g. source"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Operator
                </label>
                <select
                  value={d.operator}
                  onChange={(e) => update({ operator: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  {d.field === "tag" || d.field === "clicked_link" ? (
                    <>
                      <option value="has">
                        {d.field === "clicked_link" ? "Has Clicked Link" : "Has Tag"}
                      </option>
                      <option value="not_has">
                        {d.field === "clicked_link"
                          ? "Has NOT Clicked Link"
                          : "Does Not Have Tag"}
                      </option>
                    </>
                  ) : (
                    <>
                      <option value="equals">Equals</option>
                      <option value="contains">Contains</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Value
                </label>
                <input
                  type="text"
                  value={d.value || ""}
                  onChange={(e) => update({ value: e.target.value })}
                  placeholder="vip"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
            </>
          );
        })()}

        {/* ACTION */}
        {node.type === "action" && (() => {
          const d = node.data as ActionNodeData;
          return (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Action Type
                </label>
                <select
                  value={d.actionType}
                  onChange={(e) => update({ actionType: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="add_tag">Add Tag to Contact</option>
                  <option value="remove_tag">Remove Tag from Contact</option>
                  <option value="set_field">Set Custom Field</option>
                  <option value="http_webhook">Fire HTTP Webhook (Slack/Zapier/n8n)</option>
                </select>
              </div>

              {d.actionType === "http_webhook" ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Webhook POST URL
                  </label>
                  <input
                    type="url"
                    value={d.webhookUrl || ""}
                    onChange={(e) => update({ webhookUrl: e.target.value })}
                    placeholder="https://hooks.slack.com/services/..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Sends JSON with contact info, tags, custom fields &amp;
                    trigger text. Free — no Pro++ paywall.
                  </p>
                </div>
              ) : d.actionType === "set_field" ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Field Name
                    </label>
                    <input
                      type="text"
                      value={d.fieldKey || ""}
                      onChange={(e) => update({ fieldKey: e.target.value })}
                      placeholder="source"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Field Value
                    </label>
                    <input
                      type="text"
                      value={d.fieldValue || ""}
                      onChange={(e) => update({ fieldValue: e.target.value })}
                      placeholder="ig_reel"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Tag Name
                  </label>
                  <input
                    type="text"
                    value={d.tag || ""}
                    onChange={(e) => update({ tag: e.target.value })}
                    placeholder="vip"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              )}
            </>
          );
        })()}

        {/* AB SPLIT */}
        {node.type === "ab_split" && (() => {
          const d = node.data as AbSplitNodeData;
          const pctA = d.splitPercentA ?? 50;
          return (
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1">
                  <span>Variant A: {pctA}%</span>
                  <span>Variant B: {100 - pctA}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  step={5}
                  value={pctA}
                  onChange={(e) =>
                    update({ splitPercentA: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={d.labelA || "Variant A"}
                  onChange={(e) => update({ labelA: e.target.value })}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={d.labelB || "Variant B"}
                  onChange={(e) => update({ labelB: e.target.value })}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          );
        })()}

        {/* AI REPLY */}
        {node.type === "ai_reply" && (() => {
          const d = node.data as AiReplyNodeData;
          return (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  AI Instructions / Brand Context
                </label>
                <textarea
                  rows={3}
                  value={d.systemPrompt || ""}
                  onChange={(e) => update({ systemPrompt: e.target.value })}
                  placeholder="Answer questions about our app concisely and guide them to the link."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Default Smart Reply Copy
                </label>
                <textarea
                  rows={3}
                  value={d.fallbackText || ""}
                  onChange={(e) => update({ fallbackText: e.target.value })}
                  placeholder="Hey {{first_name}}! Here's everything you need to get started:"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={d.ctaLabel || ""}
                  onChange={(e) => update({ ctaLabel: e.target.value })}
                  placeholder="CTA label (optional)"
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="url"
                  value={d.ctaUrl || ""}
                  onChange={(e) => update({ ctaUrl: e.target.value })}
                  placeholder="https://..."
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            </div>
          );
        })()}

        {/* DELAY */}
        {node.type === "delay" && (() => {
          const d = node.data as DelayNodeData;
          return (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Duration
                </label>
                <input
                  type="number"
                  min={1}
                  value={d.duration || 2}
                  onChange={(e) =>
                    update({ duration: Math.max(1, Number(e.target.value)) })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Unit
                </label>
                <select
                  value={d.unit || "seconds"}
                  onChange={(e) => update({ unit: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="seconds">Seconds</option>
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                </select>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Footer Actions */}
      <div className="p-3.5 border-t border-slate-200 bg-slate-50/50 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onDuplicate(node.id)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 transition-colors"
        >
          <Copy className="w-3.5 h-3.5" />
          Duplicate
        </button>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-white text-rose-600 text-xs font-semibold hover:bg-rose-50 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete
        </button>
      </div>
    </div>
  );
}
