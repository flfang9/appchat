"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  Trash2,
  ArrowUpRight,
  Zap,
  Sparkles,
  X,
  ListFilter,
} from "lucide-react";
import { InstagramIcon } from "@/components/InstagramIcon";
import { TikTokIcon } from "@/components/TikTokIcon";
import { AppShell } from "@/components/AppShell";
import { FLOW_TEMPLATES, type FlowTemplate } from "@/lib/templates";
import type { FlowRecord } from "@/lib/types";

export default function FlowsPage() {
  const router = useRouter();
  const [flows, setFlows] = useState<FlowRecord[]>([]);
  const [query, setQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState<"all" | "instagram" | "tiktok">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "draft">("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [creating, setCreating] = useState(false);
  const [instantKeyword, setInstantKeyword] = useState("LINK");
  const [instantUrl, setInstantUrl] = useState("https://example.com/resource");
  const [instantChannel, setInstantChannel] = useState<"instagram" | "tiktok">("instagram");

  const createInstantFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instantKeyword.trim() || creating) return;
    setCreating(true);
    try {
      const kw = instantKeyword.trim().toUpperCase();
      const url = instantUrl.trim() || "https://example.com";
      const isTT = instantChannel === "tiktok";
      const nodes = [
        {
          id: "inst-trig",
          type: "trigger",
          position: { x: 60, y: 120 },
          data: {
            label: `${isTT ? "TikTok" : "IG"} Comment: ${kw}`,
            triggerType: isTT ? "tt_comment" : "ig_comment",
            keywords: [kw],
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
          id: "inst-tag",
          type: "action",
          position: { x: 420, y: 120 },
          data: {
            label: `Tag #${kw.toLowerCase()}`,
            actionType: "add_tag",
            tag: `${kw.toLowerCase()}-lead`,
          },
        },
        {
          id: "inst-msg",
          type: "message",
          position: { x: 740, y: 90 },
          data: {
            label: "Instant DM Delivery",
            text: `Hey {{first_name}}! 👋 Saw your "${kw}" comment — here's your instant link:`,
            buttons: [
              {
                id: "inst-btn-url",
                label: "Open Link 🚀",
                type: "url",
                url,
              },
            ],
          },
        },
      ];
      const edges = [
        { id: "ie1", source: "inst-trig", target: "inst-tag", animated: true },
        { id: "ie2", source: "inst-tag", target: "inst-msg", animated: true },
      ];
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${isTT ? "TikTok" : "IG"} "${kw}" → Auto-DM`,
          description: `Anti-spam Comment-to-DM with 3 rotating replies, typo tolerance, and 24h cooldown.`,
          channel: instantChannel,
          status: "active",
          nodes,
          edges,
        }),
      });
      const created: FlowRecord = await res.json();
      router.push(`/flows/${created.id}`);
    } finally {
      setCreating(false);
    }
  };

  const loadFlows = () => {
    fetch("/api/flows")
      .then((r) => r.json())
      .then(setFlows);
  };

  useEffect(() => {
    loadFlows();
  }, []);

  const createFromTemplate = async (tpl: FlowTemplate) => {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tpl.name,
          description: tpl.description,
          channel: tpl.channel,
          status: "draft",
          nodes: tpl.nodes,
          edges: tpl.edges,
        }),
      });
      const created: FlowRecord = await res.json();
      router.push(`/flows/${created.id}`);
    } finally {
      setCreating(false);
    }
  };

  const createBlankFlow = async () => {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Untitled Automation",
          triggerType: "ig_comment",
          channel: "instagram",
          status: "draft",
        }),
      });
      const created: FlowRecord = await res.json();
      router.push(`/flows/${created.id}`);
    } finally {
      setCreating(false);
    }
  };

  const toggleStatus = async (flow: FlowRecord) => {
    const next = flow.status === "active" ? "draft" : "active";
    setFlows((prev) =>
      prev.map((f) => (f.id === flow.id ? { ...f, status: next } : f))
    );
    await fetch(`/api/flows/${flow.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
  };

  const deleteFlow = async (id: string) => {
    setFlows((prev) => prev.filter((f) => f.id !== id));
    await fetch(`/api/flows/${id}`, { method: "DELETE" });
  };

  const filtered = flows.filter((f) => {
    const matchesQ =
      f.name.toLowerCase().includes(query.toLowerCase()) ||
      f.description.toLowerCase().includes(query.toLowerCase());
    const matchesChannel =
      channelFilter === "all" || f.channel === channelFilter;
    const matchesStatus = statusFilter === "all" || f.status === statusFilter;
    return matchesQ && matchesChannel && matchesStatus;
  });

  const activeFilterCount =
    (channelFilter !== "all" ? 1 : 0) + (statusFilter !== "all" ? 1 : 0);

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Automations
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Visual Instagram &amp; TikTok DM workflows. Toggle any flow Live
              with one click.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTemplates(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-zinc-200 hover:border-zinc-300 text-zinc-700 text-xs font-medium transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-zinc-500" />
              Templates
            </button>
            <button
              type="button"
              disabled={creating}
              onClick={createBlankFlow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              New Blank Flow
            </button>
          </div>
        </div>

        {/* 10-Second Instant Flow Builder */}
        <form
          onSubmit={createInstantFlow}
          className="rounded-xl bg-[#FAFAFA] p-4 border border-zinc-200/90 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-950">
              <Zap className="w-3.5 h-3.5 text-zinc-700" />
              Instant Comment-to-DM
            </div>
            <span className="text-[11px] text-zinc-500">
              Includes 3 rotating replies, typo tolerance &amp; 24h cooldown
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-zinc-500">When someone comments</span>
            <input
              type="text"
              value={instantKeyword}
              onChange={(e) => setInstantKeyword(e.target.value)}
              placeholder="GUIDE"
              className="w-24 rounded-lg bg-white border border-zinc-200 px-2.5 py-1.5 text-xs font-semibold text-zinc-950 uppercase placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
            />
            <span className="text-zinc-500">on</span>
            <select
              value={instantChannel}
              onChange={(e) =>
                setInstantChannel(e.target.value as "instagram" | "tiktok")
              }
              className="rounded-lg bg-white border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-900 focus:outline-none focus:border-zinc-950"
            >
              <option value="instagram">Instagram</option>
              <option value="tiktok">TikTok</option>
            </select>
            <span className="text-zinc-500">→ DM link</span>
            <input
              type="url"
              value={instantUrl}
              onChange={(e) => setInstantUrl(e.target.value)}
              placeholder="https://..."
              className="flex-1 min-w-[200px] rounded-lg bg-white border border-zinc-200 px-2.5 py-1.5 text-xs font-mono text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-950"
            />
            <button
              type="submit"
              disabled={creating}
              className="px-3.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white font-medium text-xs transition-colors shrink-0"
            >
              {creating ? "Building…" : "Build & Go Live →"}
            </button>
          </div>
        </form>

        {/* Search & Single Funnel Filter Popover (Stanley style) */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search automations…"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white border border-zinc-200 text-xs focus:outline-none focus:border-zinc-950"
            />
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                activeFilterCount > 0
                  ? "bg-zinc-950 text-white border-zinc-950"
                  : "bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              Filter
              {activeFilterCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-white/20 text-[10px] tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {filterOpen && (
              <div className="absolute left-0 mt-1.5 w-56 rounded-xl bg-white border border-zinc-200 shadow-lg p-2 z-30 space-y-2.5 text-xs">
                <div>
                  <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Channel
                  </div>
                  {(
                    [
                      ["all", "All Channels", flows.length],
                      [
                        "instagram",
                        "Instagram",
                        flows.filter((f) => f.channel === "instagram").length,
                      ],
                      [
                        "tiktok",
                        "TikTok",
                        flows.filter((f) => f.channel === "tiktok").length,
                      ],
                    ] as const
                  ).map(([val, lbl, cnt]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setChannelFilter(val)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg transition-colors ${
                        channelFilter === val
                          ? "bg-zinc-100 text-zinc-950 font-medium"
                          : "text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      <span>{lbl}</span>
                      <span className="text-[11px] text-zinc-400 tabular-nums">
                        {cnt}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="border-t border-zinc-100 pt-2">
                  <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Status
                  </div>
                  {(
                    [
                      ["all", "Any Status", flows.length],
                      [
                        "active",
                        "Live",
                        flows.filter((f) => f.status === "active").length,
                      ],
                      [
                        "draft",
                        "Draft",
                        flows.filter((f) => f.status === "draft").length,
                      ],
                    ] as const
                  ).map(([val, lbl, cnt]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg transition-colors ${
                        statusFilter === val
                          ? "bg-zinc-100 text-zinc-950 font-medium"
                          : "text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      <span>{lbl}</span>
                      <span className="text-[11px] text-zinc-400 tabular-nums">
                        {cnt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Flows Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((flow) => {
            const rate =
              flow.triggerCount > 0
                ? Math.round((flow.completedCount / flow.triggerCount) * 100)
                : 0;
            return (
              <div
                key={flow.id}
                className="rounded-2xl bg-white border border-slate-200/90 p-5 flex flex-col justify-between gap-4 shadow-2xs hover:border-blue-300 hover:shadow-md transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-8 h-8 rounded-lg bg-zinc-100 border border-zinc-200/70 text-zinc-800 flex items-center justify-center shrink-0">
                      {flow.channel === "tiktok" ? (
                        <TikTokIcon className="w-4 h-4" />
                      ) : (
                        <InstagramIcon className="w-4 h-4" />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleStatus(flow)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                        flow.status === "active"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                          : "bg-zinc-50 text-zinc-500 border-zinc-200 hover:bg-zinc-100"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          flow.status === "active"
                            ? "bg-emerald-500"
                            : "bg-zinc-400"
                        }`}
                      />
                      {flow.status === "active" ? "Live" : "Draft"}
                    </button>
                  </div>

                  <div>
                    <Link
                      href={`/flows/${flow.id}`}
                      className="font-bold text-slate-900 hover:text-blue-600 transition-colors block"
                    >
                      {flow.name}
                    </Link>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                      {flow.description}
                    </p>
                  </div>
                </div>

                <div className="space-y-3 pt-3 border-t border-zinc-100">
                  <div className="grid grid-cols-3 gap-2 text-center bg-zinc-50 rounded-lg p-2.5 tabular-nums">
                    <div>
                      <div className="text-xs font-semibold text-zinc-950">
                        {flow.nodes.length}
                      </div>
                      <div className="text-[10px] text-zinc-400">Steps</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-zinc-950">
                        {flow.triggerCount}
                      </div>
                      <div className="text-[10px] text-zinc-400">Runs</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-zinc-950">
                        {rate}%
                      </div>
                      <div className="text-[10px] text-zinc-400">Done</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/flows/${flow.id}`}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-50 hover:border-zinc-300 text-zinc-900 text-xs font-medium transition-colors"
                    >
                      Open Builder
                      <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => deleteFlow(flow.id)}
                      className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-colors"
                      title="Delete automation"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Template Gallery Modal */}
        {showTemplates && (
          <div
            onClick={() => setShowTemplates(false)}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-slate-900">
                    Automation Templates
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pick a proven playbook — we&apos;ll pre-build every node for
                    you.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplates(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[70vh] overflow-y-auto">
                {FLOW_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={creating}
                    onClick={() => createFromTemplate(tpl)}
                    className="text-left rounded-2xl border border-slate-200 hover:border-blue-500 hover:shadow-md p-4 space-y-3 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <div
                        className={`w-9 h-9 rounded-xl bg-gradient-to-br ${tpl.accent} text-white flex items-center justify-center`}
                      >
                        {tpl.channel === "tiktok" ? (
                          <TikTokIcon className="w-4 h-4" />
                        ) : (
                          <InstagramIcon className="w-4 h-4" />
                        )}
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {tpl.badge}
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900 group-hover:text-blue-600">
                        {tpl.name}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {tpl.description}
                      </p>
                    </div>
                    <div className="text-[11px] font-semibold text-blue-600 flex items-center gap-1">
                      Use this template <ArrowUpRight className="w-3.5 h-3.5" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
