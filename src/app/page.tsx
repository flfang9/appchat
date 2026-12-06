"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Plus,
  Smartphone,
  MessageCircle,
  Check,
  Copy,
  Terminal,
} from "lucide-react";
import { InstagramIcon } from "@/components/InstagramIcon";
import { TikTokIcon } from "@/components/TikTokIcon";
import { AppShell } from "@/components/AppShell";
import { FLOW_TEMPLATES, type FlowTemplate } from "@/lib/templates";
import { formatRelativeTime } from "@/lib/format";
import { formatCurrency } from "@/lib/attribution";
import type { FlowRecord } from "@/lib/types";

interface AnalyticsData {
  stats: {
    totalContacts: number;
    activeFlows: number;
    totalFlows: number;
    totalTriggers: number;
    totalCompleted: number;
    completionRate: number;
    botMessages: number;
    totalRevenueCents: number;
    totalInstalls: number;
  };
  recentLogs: {
    id: string;
    flowId: string;
    flowName: string;
    contactId: string;
    contactName: string;
    triggerType: string;
    triggerText: string;
    nodesCount: number;
    status: string;
    createdAt: string;
  }[];
}

export default function DashboardPage() {
  const router = useRouter();
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [flows, setFlows] = useState<FlowRecord[]>([]);
  const [igConnected, setIgConnected] = useState<{
    connected: boolean;
    username: string;
  }>({ connected: false, username: "" });
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [copiedMcp, setCopiedMcp] = useState<"url" | "config" | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/analytics").then((r) => r.json()),
      fetch("/api/flows").then((r) => r.json()),
      fetch("/api/settings/instagram").then((r) => r.json()),
    ]).then(([a, f, ig]) => {
      setAnalytics(a);
      setFlows(f);
      setIgConnected({
        connected: Boolean(ig?.connected),
        username: ig?.username || "",
      });
      if (typeof window !== "undefined") {
        setOrigin(window.location.origin);
      }
    });
  }, []);

  const launchTemplate = async (tpl: FlowTemplate) => {
    setCreatingId(tpl.id);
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
      setCreatingId(null);
    }
  };

  const stats = analytics?.stats;
  const activeFlowNames = new Set(
    flows.filter((f) => f.status === "active").map((f) => f.name.toLowerCase())
  );

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-10">
        {/* Clean Editorial Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs text-zinc-500">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  igConnected.connected ? "bg-emerald-500" : "bg-zinc-300"
                }`}
              />
              {igConnected.connected
                ? `Live on ${igConnected.username || "Instagram"}`
                : "Simulator Mode"}
            </div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950">
              Overview
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/simulator"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-zinc-200 hover:border-zinc-300 text-zinc-700 text-xs font-medium transition-colors"
            >
              <Smartphone className="w-3.5 h-3.5 text-zinc-400" />
              Simulator
            </Link>
            <Link
              href="/flows"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              New Automation
            </Link>
          </div>
        </div>

        {/* Cardless Canvas Editorial KPI Strip (Stanley /insights style) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-zinc-200/80 py-6 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200/80">
          <Link
            href="/attribution"
            className="pr-6 pb-4 sm:pb-0 group block"
          >
            <div className="text-xs text-zinc-500">App Revenue</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {stats ? formatCurrency(stats.totalRevenueCents) : "—"}
              </span>
              <span className="text-xs font-medium text-emerald-600">
                {stats?.totalInstalls ?? 0} installs
              </span>
            </div>
          </Link>

          <Link
            href="/contacts"
            className="sm:px-6 py-4 sm:py-0 group block"
          >
            <div className="text-xs text-zinc-500">Contacts</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {stats?.totalContacts ?? "—"}
              </span>
              <span className="text-xs text-zinc-400">subscribed</span>
            </div>
          </Link>

          <Link
            href="/flows"
            className="sm:px-6 pt-4 sm:pt-0 group block"
          >
            <div className="text-xs text-zinc-500">Live Flows</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {stats?.activeFlows ?? "—"}
              </span>
              <span className="text-xs text-zinc-400">
                of {stats?.totalFlows ?? 0} total
              </span>
            </div>
          </Link>

          <div className="sm:pl-6 pt-4 sm:pt-0">
            <div className="text-xs text-zinc-500">Completion Rate</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {stats ? `${stats.completionRate}%` : "—"}
              </span>
              <span className="text-xs text-zinc-400">
                {stats?.totalTriggers ?? 0} runs
              </span>
            </div>
          </div>
        </div>

        {/* 1:1 Agent Intelligence MCP Quick-Connect Strip */}
        <div className="rounded-xl bg-[#FAFAFA] border border-zinc-200/80 px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-white border border-zinc-200/80 flex items-center justify-center text-zinc-800 shrink-0">
              <Terminal className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-950">
                <span>1:1 Agent Intelligence · MCP Server</span>
                <span className="px-1.5 py-0.5 rounded bg-white border border-zinc-200/80 font-mono text-[10px] text-zinc-600">
                  18 tools
                </span>
              </div>
              <div className="text-[11px] text-zinc-500 truncate">
                Connect Claude Code, Cursor, or any AI agent to read threads, detect signals, tag memory &amp; reply to DMs.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(`${origin}/api/mcp`);
                setCopiedMcp("url");
                setTimeout(() => setCopiedMcp(null), 1800);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-300 text-[11px] font-mono text-zinc-700 transition-colors"
            >
              {copiedMcp === "url" ? (
                <Check className="w-3 h-3 text-emerald-600" />
              ) : (
                <Copy className="w-3 h-3 text-zinc-400" />
              )}
              /api/mcp
            </button>
            <button
              type="button"
              onClick={() => {
                const cfg = JSON.stringify(
                  { mcpServers: { appchat: { url: `${origin}/api/mcp` } } },
                  null,
                  2
                );
                navigator.clipboard.writeText(cfg);
                setCopiedMcp("config");
                setTimeout(() => setCopiedMcp(null), 1800);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-300 text-[11px] font-medium text-zinc-800 transition-colors"
            >
              {copiedMcp === "config" ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  Copied Config
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-zinc-400" />
                  Copy MCP JSON
                </>
              )}
            </button>
            <Link
              href="/settings"
              className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950 px-1.5 transition-colors"
            >
              Setup →
            </Link>
          </div>
        </div>

        {/* Recipe-Style Quick-Start Playbooks (Stanley /rituals grammar) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-medium text-zinc-500">
              Quick-Start Recipes
            </h2>
            <Link
              href="/flows"
              className="text-xs text-zinc-400 hover:text-zinc-950 transition-colors"
            >
              Browse all →
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {FLOW_TEMPLATES.map((tpl) => {
              const isAlreadyLive = activeFlowNames.has(tpl.name.toLowerCase());
              return (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={creatingId !== null}
                  onClick={() => launchTemplate(tpl)}
                  className="relative text-left rounded-xl bg-[#FAFAFA] hover:bg-white border border-zinc-200/80 hover:border-zinc-300 hover:shadow-[0_2px_8px_rgba(0,0,0,0.04)] p-4 space-y-3 transition-all group"
                >
                  {isAlreadyLive && (
                    <span
                      className="absolute top-3.5 right-3.5 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center"
                      title="Active"
                    >
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                  <div className="flex items-center gap-1.5 text-zinc-500">
                    <span className="w-6 h-6 rounded-md bg-white border border-zinc-200/80 flex items-center justify-center text-zinc-800">
                      {tpl.channel === "tiktok" ? (
                        <TikTokIcon className="w-3 h-3" />
                      ) : (
                        <InstagramIcon className="w-3 h-3" />
                      )}
                    </span>
                    <ArrowRight className="w-3 h-3 text-zinc-300" />
                    <span className="w-6 h-6 rounded-md bg-white border border-zinc-200/80 flex items-center justify-center text-zinc-800">
                      <MessageCircle className="w-3 h-3" />
                    </span>
                  </div>
                  <div>
                    <div className="font-medium text-[13px] text-zinc-950 leading-snug">
                      {creatingId === tpl.id ? "Creating…" : tpl.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-1 line-clamp-2 leading-relaxed">
                      {tpl.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Borderless Two-Column Lists (Hairline Dividers, Hover Pills) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Automations */}
          <div className="lg:col-span-7 space-y-2">
            <div className="pb-2 border-b border-zinc-200/80 flex items-center justify-between">
              <h2 className="text-xs font-medium text-zinc-500">
                Automations
              </h2>
              <Link
                href="/flows"
                className="text-xs text-zinc-400 hover:text-zinc-950 inline-flex items-center gap-1"
              >
                Manage <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="divide-y divide-zinc-100">
              {flows.slice(0, 6).map((flow) => (
                <Link
                  key={flow.id}
                  href={`/flows/${flow.id}`}
                  className="py-3.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-4 hover:bg-zinc-50 transition-colors group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {flow.channel === "tiktok" ? (
                        <TikTokIcon className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      ) : (
                        <InstagramIcon className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      )}
                      <span className="font-medium text-[13px] text-zinc-950 truncate">
                        {flow.name}
                      </span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          flow.status === "active"
                            ? "bg-emerald-500"
                            : "bg-zinc-300"
                        }`}
                        title={flow.status === "active" ? "Live" : "Draft"}
                      />
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5 truncate">
                      {flow.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-xs text-zinc-400 group-hover:hidden">
                      {flow.triggerCount} runs
                    </span>
                    <span className="hidden group-hover:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-zinc-200 text-[11px] font-medium text-zinc-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                      Edit <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          {/* Recent Activity */}
          <div className="lg:col-span-5 space-y-2">
            <div className="pb-2 border-b border-zinc-200/80 flex items-center justify-between">
              <h2 className="text-xs font-medium text-zinc-500">
                Recent Activity
              </h2>
              <span className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>
            <div className="divide-y divide-zinc-100">
              {analytics?.recentLogs.length === 0 && (
                <div className="py-8 text-center text-xs text-zinc-400">
                  No runs yet. Try the Simulator.
                </div>
              )}
              {analytics?.recentLogs.slice(0, 6).map((log) => (
                <Link
                  key={log.id}
                  href={`/inbox?contact=${log.contactId}`}
                  className="block py-3 px-2 -mx-2 rounded-lg space-y-0.5 hover:bg-zinc-50 transition-colors group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-950 truncate">
                      {log.contactName}
                    </span>
                    <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                      {formatRelativeTime(log.createdAt)}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-600 truncate">
                    &ldquo;{log.triggerText}&rdquo;
                  </div>
                  <div className="text-[11px] text-zinc-400 flex items-center justify-between">
                    <span className="truncate">{log.flowName}</span>
                    <span className="group-hover:text-zinc-700 transition-colors">
                      Chat →
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
