"use client";

import { useEffect, useRef, useState } from "react";
import { Send, Bot, UserCheck, Tag, Search, X, Sparkles, Clock } from "lucide-react";
import { InstagramIcon } from "@/components/InstagramIcon";
import { TikTokIcon } from "@/components/TikTokIcon";
import { AppShell } from "@/components/AppShell";
import { formatRelativeTime, getInitials } from "@/lib/format";
import type { ContactRecord, MessageRecord } from "@/lib/types";

const SAVED_REPLIES = [
  "Hey! Here's the link you asked for 🙌",
  "Appreciate you reaching out! Want to hop on a quick 10-min call?",
  "Just unlocked your VIP access — let me know if you have any questions!",
];

export default function InboxPage() {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [thread, setThread] = useState<MessageRecord[]>([]);
  const [reply, setReply] = useState("");
  const [newTag, setNewTag] = useState("");
  const [sending, setSending] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const id = setInterval(tick, 60000);
    const raf = requestAnimationFrame(tick);
    return () => {
      clearInterval(id);
      cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    fetch("/api/contacts")
      .then((r) => r.json())
      .then((list: ContactRecord[]) => {
        setContacts(list);
        const params = new URLSearchParams(window.location.search);
        const requested = params.get("contact");
        if (requested && list.some((c) => c.id === requested)) {
          setSelectedId(requested);
        } else if (list.length > 0) {
          setSelectedId(list[0].id);
        }
      });
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    fetch(`/api/contacts/${selectedId}`)
      .then((r) => r.json())
      .then((data: { contact: ContactRecord; messages: MessageRecord[] }) => {
        setThread(data.messages || []);
      });
  }, [selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [thread]);

  const activeContact = contacts.find((c) => c.id === selectedId);

  // Meta 24-hour messaging window countdown based on last inbound user message
  const lastInbound = [...thread].reverse().find((m) => m.sender === "user");
  const windowInfo = (() => {
    if (!lastInbound || nowMs === null) return null;
    const elapsedMs = nowMs - new Date(lastInbound.createdAt).getTime();
    const remainingMs = 24 * 3600 * 1000 - elapsedMs;
    if (remainingMs <= 0) return { open: false, label: "Meta 24h window closed" };
    const hrs = Math.floor(remainingMs / (3600 * 1000));
    const mins = Math.floor((remainingMs % (3600 * 1000)) / (60 * 1000));
    return { open: true, label: `${hrs}h ${mins}m left in Meta 24h window` };
  })();
  const filteredContacts = contacts.filter((c) =>
    `${c.firstName} ${c.lastName} ${c.username}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  const sendAgentReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !reply.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactId: selectedId, content: reply.trim() }),
      });
      const msg: MessageRecord = await res.json();
      setThread((prev) => [...prev, msg]);
      setReply("");
    } finally {
      setSending(false);
    }
  };

  const updateTags = async (nextTags: string[]) => {
    if (!activeContact) return;
    const res = await fetch(`/api/contacts/${activeContact.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags: nextTags }),
    });
    const updated: ContactRecord = await res.json();
    setContacts((prev) =>
      prev.map((c) => (c.id === updated.id ? { ...c, tags: updated.tags } : c))
    );
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !newTag.trim()) return;
    const clean = newTag.trim().toLowerCase().replace(/^#/, "");
    setNewTag("");
    await updateTags(Array.from(new Set([...activeContact.tags, clean])));
  };

  return (
    <AppShell fullBleed>
      <div className="h-full w-full flex bg-white overflow-hidden">
        {/* Conversations List */}
        <div className="w-80 shrink-0 border-r border-slate-200 flex flex-col">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="font-semibold text-sm text-zinc-950">Live Chat</h1>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-600 tabular-nums">
                {contacts.length}
              </span>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search conversations…"
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filteredContacts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                  selectedId === c.id ? "bg-zinc-100" : "hover:bg-zinc-50"
                }`}
              >
                <div className="w-8 h-8 rounded-full bg-zinc-100 border border-zinc-200/90 text-zinc-700 font-semibold text-[11px] flex items-center justify-center shrink-0">
                  {getInitials(c.firstName, c.lastName, c.username)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[13px] text-zinc-950 truncate">
                      {c.firstName} {c.lastName}
                    </span>
                    <span className="text-[10px] text-zinc-400 shrink-0 tabular-nums">
                      {formatRelativeTime(c.lastActiveAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    {c.channel === "tiktok" ? (
                      <TikTokIcon className="w-3 h-3 text-zinc-400 shrink-0" />
                    ) : (
                      <InstagramIcon className="w-3 h-3 text-zinc-400 shrink-0" />
                    )}
                    <p className="text-xs text-zinc-500 truncate">
                      {c.lastMessage || c.username}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Thread */}
        <div className="flex-1 flex flex-col bg-slate-50/50 min-w-0">
          {activeContact ? (
            <>
              <div className="h-16 px-6 bg-white border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-700 font-semibold text-[11px] flex items-center justify-center">
                    {getInitials(
                      activeContact.firstName,
                      activeContact.lastName,
                      activeContact.username
                    )}
                  </div>
                  <div>
                    <div className="font-semibold text-sm text-zinc-950">
                      {activeContact.firstName} {activeContact.lastName}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {activeContact.username} ·{" "}
                      {activeContact.channel === "tiktok"
                        ? "TikTok DM"
                        : "Instagram DM"}
                    </div>
                  </div>
                </div>
                {windowInfo && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border border-zinc-200 bg-zinc-50 text-zinc-700 tabular-nums">
                    <Clock className="w-3 h-3 text-zinc-400" />
                    {windowInfo.label}
                  </div>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {thread.map((m) => {
                  const isInbound = m.sender === "user";
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${
                        isInbound ? "items-start" : "items-end"
                      }`}
                    >
                      <div className="text-[10px] font-semibold text-slate-400 mb-1 px-1 flex items-center gap-1.5">
                        {m.sender === "bot" && (
                          <>
                            <Bot className="w-3 h-3 text-blue-500" />
                            Automation Bot
                          </>
                        )}
                        {m.sender === "agent" && (
                          <>
                            <UserCheck className="w-3 h-3 text-emerald-500" />
                            Human Agent
                          </>
                        )}
                        {m.sender === "user" && (
                          <>
                            {activeContact.firstName}
                            {m.eventType === "comment" ||
                            m.eventType === "tt_comment"
                              ? " (Post Comment)"
                              : ""}
                          </>
                        )}
                        <span className="text-slate-300">·</span>
                        <span>{formatRelativeTime(m.createdAt)}</span>
                      </div>
                      <div
                        className={`max-w-lg rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          isInbound
                            ? "bg-white border border-zinc-200 text-zinc-900 rounded-bl-xs"
                            : m.sender === "agent"
                            ? "bg-zinc-800 text-white rounded-br-xs"
                            : "bg-zinc-950 text-white rounded-br-xs"
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{m.content}</p>
                        {m.buttons && m.buttons.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-white/20 flex flex-wrap gap-1.5">
                            {m.buttons.map((b) => (
                              <span
                                key={b.id}
                                className="px-2.5 py-1 rounded-lg bg-white/15 text-xs font-semibold"
                              >
                                {b.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* Saved Quick Replies + Composer */}
              <div className="bg-white border-t border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <Sparkles className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {SAVED_REPLIES.map((snippet, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setReply(snippet)}
                      className="shrink-0 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-[11px] font-medium text-slate-600 transition-colors"
                    >
                      {snippet.slice(0, 34)}…
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={sendAgentReply}
                  className="flex items-center gap-3"
                >
                  <input
                    type="text"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder={`Reply to ${activeContact.firstName} as human agent…`}
                    className="flex-1 rounded-xl bg-slate-100 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                  <button
                    type="submit"
                    disabled={sending || !reply.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 text-white text-xs font-medium"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
                <div className="text-[10px] text-zinc-400 flex items-center justify-between px-0.5">
                  <span>Press ↵ to send · [ to toggle sidebar</span>
                  <span>⌘K quick jump</span>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
              Select a conversation to view messages
            </div>
          )}
        </div>

        {/* Contact Info Sidebar */}
        {activeContact && (
          <div className="hidden xl:block w-72 shrink-0 border-l border-slate-200 bg-white p-5 space-y-5 overflow-y-auto">
            <div className="text-center space-y-2 pb-4 border-b border-slate-100">
              <div className="w-12 h-12 mx-auto rounded-full bg-zinc-100 border border-zinc-200 text-zinc-800 font-semibold text-sm flex items-center justify-center">
                {getInitials(
                  activeContact.firstName,
                  activeContact.lastName,
                  activeContact.username
                )}
              </div>
              <div className="font-bold text-slate-900">
                {activeContact.firstName} {activeContact.lastName}
              </div>
              <div className="text-xs text-slate-500">
                {activeContact.username}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-zinc-700 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-zinc-400" />
                Tags
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeContact.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200/80 text-zinc-700 text-[11px] font-medium"
                  >
                    #{t}
                    <button
                      type="button"
                      onClick={() =>
                        updateTags(activeContact.tags.filter((x) => x !== t))
                      }
                      className="hover:text-zinc-950"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <form onSubmit={handleAddTag} className="flex gap-1.5">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Add tag…"
                  className="flex-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-xs"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 text-white text-xs font-medium"
                >
                  +
                </button>
              </form>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">
                Custom Fields
              </div>
              {Object.keys(activeContact.customFields).length === 0 ? (
                <span className="text-xs text-slate-400">None</span>
              ) : (
                <div className="space-y-1.5">
                  {Object.entries(activeContact.customFields).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-2.5 py-1.5"
                    >
                      <span className="font-mono text-slate-500">{k}</span>
                      <span className="font-semibold text-slate-900">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
