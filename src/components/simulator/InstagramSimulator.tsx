"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Send,
  Heart,
  MessageCircle,
  ExternalLink,
  Sparkles,
  CheckCircle2,
  X,
  ArrowUpRight,
} from "lucide-react";
import { InstagramIcon } from "../InstagramIcon";
import { TikTokIcon } from "../TikTokIcon";
import type {
  ContactRecord,
  ExecutionStepTrace,
  MessageButton,
  MessageRecord,
  SimulationResult,
} from "@/lib/types";

interface InstagramSimulatorProps {
  flowId?: string;
  onHighlightNodes?: (nodeIds: string[]) => void;
  onClose?: () => void;
  compact?: boolean;
}

type SimChannel = "instagram" | "tiktok";
type SimMode = "comment" | "dm" | "story_reply";

export function InstagramSimulator({
  flowId,
  onHighlightNodes,
  onClose,
  compact = false,
}: InstagramSimulatorProps) {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [selectedContactId, setSelectedContactId] = useState<string>("");
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [channel, setChannel] = useState<SimChannel>("instagram");
  const [mode, setMode] = useState<SimMode>("comment");
  const [input, setInput] = useState("");
  const [publicReply, setPublicReply] = useState<string | null>(null);
  const [trace, setTrace] = useState<ExecutionStepTrace[]>([]);
  const [matchedFlow, setMatchedFlow] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/contacts")
      .then((r) => r.json())
      .then((list: ContactRecord[]) => {
        setContacts(list);
        if (list.length > 0) {
          setSelectedContactId(list[0].id);
        }
      });
  }, []);

  useEffect(() => {
    if (!selectedContactId) return;
    fetch(`/api/contacts/${selectedContactId}`)
      .then((r) => r.json())
      .then((data: { contact: ContactRecord; messages: MessageRecord[] }) => {
        setMessages(data.messages || []);
      });
  }, [selectedContactId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const activeContact = contacts.find((c) => c.id === selectedContactId);

  const sendEvent = async (
    eventType:
      | "comment"
      | "dm"
      | "story_reply"
      | "button_click"
      | "tt_comment"
      | "tt_dm",
    text: string,
    buttonId?: string
  ) => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      let targetContactId = selectedContactId;
      if (!targetContactId) {
        const createRes = await fetch("/api/contacts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            firstName: "Test",
            lastName: "User",
            username: "@test_user",
            channel,
          }),
        });
        if (!createRes.ok) {
          setSending(false);
          return;
        }
        const created: ContactRecord = await createRes.json();
        targetContactId = created.id;
        setContacts([created]);
        setSelectedContactId(created.id);
      }

      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: targetContactId,
          eventType,
          text: text.trim(),
          flowId,
          buttonId,
        }),
      });
      const result: SimulationResult = await res.json();
      setMessages((prev) => [...prev, ...result.messages]);
      setTrace(result.trace || []);
      setMatchedFlow(
        result.matchedFlowId && result.matchedFlowName
          ? { id: result.matchedFlowId, name: result.matchedFlowName }
          : null
      );
      if (result.publicReply) {
        setPublicReply(result.publicReply);
      }
      if (result.updatedContact) {
        setContacts((prev) =>
          prev.map((c) =>
            c.id === result.updatedContact.id ? result.updatedContact : c
          )
        );
      }
      if (onHighlightNodes) {
        onHighlightNodes(
          (result.trace || [])
            .map((t) => t.nodeId)
            .filter((id) => id !== "none")
        );
      }
      if (
        (eventType === "comment" || eventType === "tt_comment") &&
        result.matchedFlowId
      ) {
        setTimeout(() => setMode("dm"), 850);
      }
    } finally {
      setSending(false);
    }
  };

  const resolveEventType = () => {
    if (channel === "tiktok") {
      return mode === "comment" ? "tt_comment" : "tt_dm";
    }
    return mode;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const text = input;
    setInput("");
    sendEvent(resolveEventType(), text);
  };

  const handleButtonClick = (btn: MessageButton) => {
    if (btn.type === "url" && btn.url) {
      window.open(btn.url, "_blank", "noopener,noreferrer");
      return;
    }
    sendEvent("button_click", btn.label, btn.id);
  };

  return (
    <div
      className={`flex flex-col bg-white ${
        compact
          ? "w-[390px] shrink-0 border-l border-zinc-200 h-full"
          : "rounded-xl border border-zinc-200/90 shadow-xs overflow-hidden h-[720px]"
      }`}
    >
      {/* Top Bar */}
      <div className="px-4 py-3 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-zinc-950 text-white flex items-center justify-center shrink-0">
            {channel === "tiktok" ? (
              <TikTokIcon className="w-3.5 h-3.5" />
            ) : (
              <InstagramIcon className="w-3.5 h-3.5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 truncate">
              {channel === "tiktok" ? "TikTok Simulator" : "Instagram Simulator"}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {flowId ? "Testing this flow" : "Testing all active flows"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Channel Toggle */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-200/80 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setChannel("instagram")}
              className={`px-2 py-1 rounded-md transition-all ${
                channel === "instagram"
                  ? "bg-white text-pink-600 shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              IG
            </button>
            <button
              type="button"
              onClick={() => {
                setChannel("tiktok");
                if (mode === "story_reply") setMode("comment");
              }}
              className={`px-2 py-1 rounded-md transition-all ${
                channel === "tiktok"
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              TikTok
            </button>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Contact Picker & Mode Tabs */}
      <div className="px-4 py-2.5 border-b border-slate-100 space-y-2.5 bg-white">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-500">
            Simulate as:
          </span>
          <select
            value={selectedContactId}
            onChange={(e) => {
              setSelectedContactId(e.target.value);
              setPublicReply(null);
            }}
            className="flex-1 max-w-[225px] rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold bg-slate-50"
          >
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.firstName} {c.lastName} ({c.username})
              </option>
            ))}
          </select>
        </div>

        {activeContact && activeContact.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {activeContact.tags.map((t) => (
              <span
                key={t}
                className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700"
              >
                #{t}
              </span>
            ))}
          </div>
        )}

        <div
          className={`grid ${
            channel === "tiktok" ? "grid-cols-2" : "grid-cols-3"
          } gap-1 p-1 rounded-xl bg-slate-100 text-[11px] font-semibold`}
        >
          <button
            type="button"
            onClick={() => setMode("comment")}
            className={`py-1.5 rounded-lg transition-all ${
              mode === "comment"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {channel === "tiktok" ? "Video Comment" : "Reel Comment"}
          </button>
          <button
            type="button"
            onClick={() => setMode("dm")}
            className={`py-1.5 rounded-lg transition-all ${
              mode === "dm"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Direct DM
          </button>
          {channel === "instagram" && (
            <button
              type="button"
              onClick={() => setMode("story_reply")}
              className={`py-1.5 rounded-lg transition-all ${
                mode === "story_reply"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Story Reply
            </button>
          )}
        </div>
      </div>

      {/* Main Phone Viewport */}
      <div className="flex-1 overflow-y-auto bg-slate-50/70 p-4 space-y-3">
        {mode === "comment" ? (
          <div className="space-y-3">
            {/* Mock Reel / TikTok Post */}
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-3 py-2 flex items-center gap-2 border-b border-slate-100">
                <div className="w-6 h-6 rounded-full bg-zinc-900" />
                <span className="text-xs font-semibold text-zinc-950">
                  yourapp
                </span>
                <span className="text-[10px] text-slate-400">
                  · {channel === "tiktok" ? "TikTok Video" : "Instagram Reel"}
                </span>
              </div>
              <div className="h-32 p-4 flex flex-col justify-end text-white bg-zinc-950">
                <span className="text-[10px] uppercase tracking-widest font-semibold text-zinc-400 mb-1">
                  Demo Post
                </span>
                <p className="text-sm font-semibold leading-snug">
                  Comment &ldquo;{channel === "tiktok" ? "LINK" : "GUIDE"}
                  &rdquo; below and I&apos;ll DM you the link.
                </p>
              </div>
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-3 text-slate-700">
                  <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                  <MessageCircle className="w-4 h-4" />
                  <span className="text-xs font-semibold">1,428 likes</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(channel === "tiktok"
                    ? ["LINK", "HOW", "Send me the link!"]
                    : ["GUIDE", "LINK", "Send me the guide!"]
                  ).map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => sendEvent(resolveEventType(), sample)}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 transition-colors"
                    >
                      Try: &ldquo;{sample}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {publicReply && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs space-y-1">
                <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Public Comment Reply Posted
                </div>
                <div className="text-emerald-900">
                  <span className="font-semibold">@yourapp:</span>{" "}
                  {publicReply}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {mode === "story_reply" && (
              <div className="rounded-xl bg-zinc-950 p-3 text-white text-xs space-y-1.5">
                <div className="font-semibold">
                  Replying to @yourapp&apos;s Story
                </div>
                <div className="flex gap-1.5">
                  {["🔥", "WAITLIST"].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => sendEvent("story_reply", s)}
                      className="px-2.5 py-0.5 rounded-full bg-white/20 hover:bg-white/30 text-[11px] font-semibold"
                    >
                      Send &ldquo;{s}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.length === 0 && (
              <div className="text-center py-8 space-y-2">
                <div className="text-xs text-slate-400">
                  No messages yet. Try a quick trigger:
                </div>
                <div className="flex justify-center gap-1.5">
                  {["PRICE", "GUIDE"].map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => sendEvent(resolveEventType(), kw)}
                      className="px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:border-blue-400 hover:text-blue-600"
                    >
                      Send &ldquo;{kw}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const isUser = m.sender === "user";
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  {(m.eventType === "comment" ||
                    m.eventType === "tt_comment") && (
                    <span className="text-[10px] text-slate-400 mb-0.5 px-1">
                      Commented on post
                    </span>
                  )}
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isUser
                        ? "bg-zinc-950 text-white rounded-br-xs"
                        : "bg-white border border-zinc-200 text-zinc-900 rounded-bl-xs"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.content}</p>

                    {m.buttons && m.buttons.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-zinc-100 space-y-1.5">
                        {m.buttons.map((btn) => (
                          <button
                            key={btn.id}
                            type="button"
                            onClick={() => handleButtonClick(btn)}
                            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-medium text-xs transition-colors"
                          >
                            <span>{btn.label}</span>
                            {btn.type === "url" && (
                              <ExternalLink className="w-3 h-3" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-bl-sm bg-white border border-slate-200 px-3.5 py-2.5 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        )}
      </div>

      {/* Live Execution Trace */}
      {trace.length > 0 && (
        <div className="px-3.5 py-2.5 border-t border-slate-200 bg-slate-950 text-slate-100 max-h-40 overflow-y-auto">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1.5">
            <span className="flex items-center gap-1 truncate">
              <Sparkles className="w-3 h-3 shrink-0" />
              {matchedFlow ? matchedFlow.name : "Engine Trace"}
            </span>
            {matchedFlow && !flowId && (
              <Link
                href={`/flows/${matchedFlow.id}`}
                className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300 shrink-0"
              >
                Edit <ArrowUpRight className="w-3 h-3" />
              </Link>
            )}
          </div>
          <div className="space-y-1">
            {trace.map((step, idx) => (
              <div
                key={`${step.nodeId}-${idx}`}
                className="text-[11px] flex gap-2"
              >
                <span className="text-slate-500 font-mono">{idx + 1}.</span>
                <span className="font-semibold text-white shrink-0">
                  {step.label}:
                </span>
                <span className="text-slate-300 truncate">{step.detail}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            mode === "comment"
              ? `Comment on ${channel === "tiktok" ? "video" : "Reel"} (e.g. "GUIDE")…`
              : mode === "story_reply"
              ? 'Reply to Story (e.g. "WAITLIST")…'
              : 'Send a DM (e.g. "PRICE")…'
          }
          className="flex-1 rounded-full bg-slate-100 px-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="w-8 h-8 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
