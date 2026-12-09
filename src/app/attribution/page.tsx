"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Link2,
  Copy,
  Check,
  Plus,
  Smartphone,
  ArrowUpRight,
  Terminal,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ACTIVE_PROJECT_EVENT, getActiveProjectId } from "@/lib/active-project";
import { formatCurrency } from "@/lib/attribution";
import { formatRelativeTime } from "@/lib/format";
import type { ContactRecord, FlowRecord } from "@/lib/types";

interface AttributionPayload {
  project?: {
    id: string;
    name: string;
    mode: "creator" | "app_campaign";
  } | null;
  summary: {
    totalTriggers: number;
    totalClicks: number;
    installs: number;
    trials: number;
    purchases: number;
    refunds?: number;
    totalRevenueCents: number;
    iosShare: number;
    webhookAuthEnabled?: boolean;
    revenuePerDmCents: number;
    trialToPaidRate: number;
  };
  perFlow: {
    flowId: string;
    flowName: string;
    channel: string;
    triggers: number;
    clicks: number;
    installs: number;
    trials: number;
    purchases: number;
    revenueCents: number;
    revPerDmCents: number;
  }[];
  perAccount?: {
    accountId: string;
    username: string;
    flowCount: number;
    triggers: number;
    clicks: number;
    ctr: number;
    purchases: number;
    revenueCents: number;
    revPerDmCents: number;
  }[];
  smartLinks: {
    code: string;
    flowId: string | null;
    flowName: string;
    label: string;
    iosUrl: string;
    androidUrl: string;
    fallbackUrl: string;
    clicks: number;
    createdAt: string;
  }[];
  recentEvents: {
    id: string;
    clickCode: string | null;
    flowId: string | null;
    flowName: string;
    contactId: string | null;
    contactName: string;
    contactHandle: string;
    provider: string;
    eventType: string;
    platform: string;
    revenueCents: number;
    productId: string | null;
    createdAt: string;
  }[];
}

export default function AttributionPage() {
  const [data, setData] = useState<AttributionPayload | null>(null);
  const [flows, setFlows] = useState<FlowRecord[]>([]);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [origin, setOrigin] = useState("https://your-domain.com");

  // Smart link form
  const [label, setLabel] = useState("Reel → iOS App Store");
  const [flowId, setFlowId] = useState("");
  const [iosUrl, setIosUrl] = useState("https://apps.apple.com/app/id000000000");
  const [androidUrl, setAndroidUrl] = useState(
    "https://play.google.com/store/apps/details?id=com.yourapp"
  );
  const [creatingLink, setCreatingLink] = useState(false);

  // Mobile event simulator
  const [simContactId, setSimContactId] = useState("");
  const [simFlowId, setSimFlowId] = useState("");
  const [simProvider, setSimProvider] = useState<
    "revenuecat" | "adapty" | "superwall"
  >("adapty");
  const [sdkTab, setSdkTab] = useState<"adapty" | "revenuecat" | "superwall">(
    "adapty"
  );
  const [simRunning, setSimRunning] = useState(false);
  const [selfTesting, setSelfTesting] = useState(false);
  const [selfTestResult, setSelfTestResult] = useState<{
    ok: boolean;
    steps: { step: string; ok: boolean; detail: string }[];
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const runSelfTest = async () => {
    setSelfTesting(true);
    try {
      const res = await fetch("/api/attribution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "self_test" }),
      });
      if (res.ok) {
        setSelfTestResult(await res.json());
      }
    } finally {
      setSelfTesting(false);
    }
  };

  const refresh = async () => {
    const pid = getActiveProjectId();
    const res = await fetch(
      pid
        ? `/api/attribution?projectId=${encodeURIComponent(pid)}`
        : "/api/attribution"
    );
    if (res.ok) {
      setData(await res.json());
    }
  };

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      const pid = getActiveProjectId();
      const attrUrl = pid
        ? `/api/attribution?projectId=${encodeURIComponent(pid)}`
        : "/api/attribution";
      const flowsUrl = pid
        ? `/api/flows?projectId=${encodeURIComponent(pid)}`
        : "/api/flows";
      Promise.all([
        fetch(attrUrl).then((r) => r.json()),
        fetch(flowsUrl).then((r) => r.json()),
        fetch("/api/contacts").then((r) => r.json()),
      ]).then(([attr, fl, ct]) => {
        if (cancelled) return;
        setData(attr);
        setFlows(fl);
        setContacts(ct);
        if (fl.length > 0) {
          setFlowId(fl[0].id);
          setSimFlowId(fl[0].id);
        }
        if (ct.length > 0) {
          setSimContactId(ct[0].id);
        }
        if (typeof window !== "undefined") {
          setOrigin(window.location.origin);
        }
      });
    };
    load();
    window.addEventListener(ACTIVE_PROJECT_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(ACTIVE_PROJECT_EVENT, load);
    };
  }, []);

  const copy = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleMintLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!iosUrl.trim() || creatingLink) return;
    setCreatingLink(true);
    try {
      const res = await fetch("/api/attribution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          flowId: flowId || null,
          iosUrl,
          androidUrl,
          fallbackUrl: iosUrl,
        }),
      });
      if (res.ok) {
        await refresh();
      }
    } finally {
      setCreatingLink(false);
    }
  };

  const fireMobileEvent = async (
    eventType: "install" | "trial_started" | "purchase",
    revenueCents = 0
  ) => {
    if (simRunning) return;
    setSimRunning(true);
    try {
      await fetch("/api/attribution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "simulate_webhook",
          provider: simProvider,
          eventType,
          platform: "ios",
          revenueCents,
          productId:
            eventType === "purchase" ? "pro_annual_3999" : "pro_trial_7d",
          contactId: simContactId || null,
          flowId: simFlowId || null,
        }),
      });
      await refresh();
    } finally {
      setSimRunning(false);
    }
  };

  const s = data?.summary;
  const funnelSteps = s
    ? [
        { label: "DM / Comment Triggers", value: s.totalTriggers },
        { label: "Smart Link Clicks", value: s.totalClicks },
        { label: "App Installs", value: s.installs },
        { label: "Free Trials Started", value: s.trials },
        { label: "Paid Subscribers", value: s.purchases },
      ]
    : [];
  const maxFunnel = Math.max(funnelSteps[0]?.value ?? 1, 1);

  const mobileWebhookUrl = `${origin}/api/webhooks/mobile`;
  const matchApiUrl = `${origin}/api/attribution/match`;
  const mcpUrl = `${origin}/api/mcp`;
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        appchat: {
          url: mcpUrl,
        },
      },
    },
    null,
    2
  );
  const swiftSnippets: Record<"adapty" | "revenuecat" | "superwall", string> = {
    adapty: `// Call once on first launch (Adapty + AppChat direct-link match)
guard !UserDefaults.standard.bool(forKey: "appchat_matched") else { return }
let profile = try? await Adapty.getProfile()
var req = URLRequest(url: URL(string: "${matchApiUrl}")!)
req.httpMethod = "POST"
req.setValue("application/json", forHTTPHeaderField: "Content-Type")
req.httpBody = try? JSONSerialization.data(withJSONObject: [
  "platform": "ios",
  "osVersion": UIDevice.current.systemVersion,
  "profileId": profile?.profileId ?? ""
])
if let (data, _) = try? await URLSession.shared.data(for: req),
   let res = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
   res["matched"] as? Bool == true {
  UserDefaults.standard.set(true, forKey: "appchat_matched")
  var builder = AdaptyProfileParameters.Builder()
  if let c = res["clickCode"] as? String { try? builder.with(customAttribute: c, forKey: "fc_click") }
  if let f = res["flowId"] as? String { try? builder.with(customAttribute: f, forKey: "fc_flow") }
  if let p = res["postId"] as? String { try? builder.with(customAttribute: p, forKey: "fc_post") }
  if let u = res["contactId"] as? String { try? builder.with(customAttribute: u, forKey: "fc_contact") }
  try? await Adapty.updateProfile(params: builder.build())
}`,
    revenuecat: `// Call once on first launch (RevenueCat + AppChat direct-link match)
guard !UserDefaults.standard.bool(forKey: "appchat_matched") else { return }
var req = URLRequest(url: URL(string: "${matchApiUrl}")!)
req.httpMethod = "POST"
req.setValue("application/json", forHTTPHeaderField: "Content-Type")
req.httpBody = try? JSONSerialization.data(withJSONObject: [
  "platform": "ios",
  "osVersion": UIDevice.current.systemVersion,
  "profileId": Purchases.shared.appUserID
])
if let (data, _) = try? await URLSession.shared.data(for: req),
   let res = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
   res["matched"] as? Bool == true {
  UserDefaults.standard.set(true, forKey: "appchat_matched")
  Purchases.shared.attribution.setAttributes([
    "$appchat_click": res["clickCode"] as? String ?? "",
    "$appchat_flow": res["flowId"] as? String ?? "",
    "$appchat_post": res["postId"] as? String ?? "",
    "$appchat_contact": res["contactId"] as? String ?? ""
  ])
}`,
    superwall: `// Call once on first launch (Superwall + AppChat direct-link match)
guard !UserDefaults.standard.bool(forKey: "appchat_matched") else { return }
var req = URLRequest(url: URL(string: "${matchApiUrl}")!)
req.httpMethod = "POST"
req.setValue("application/json", forHTTPHeaderField: "Content-Type")
req.httpBody = try? JSONSerialization.data(withJSONObject: [
  "platform": "ios",
  "osVersion": UIDevice.current.systemVersion,
  "profileId": Superwall.shared.userId
])
if let (data, _) = try? await URLSession.shared.data(for: req),
   let res = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
   res["matched"] as? Bool == true {
  UserDefaults.standard.set(true, forKey: "appchat_matched")
  Superwall.shared.setUserAttributes([
    "fc_click": res["clickCode"] as? String ?? "",
    "fc_flow": res["flowId"] as? String ?? "",
    "fc_post": res["postId"] as? String ?? "",
    "fc_contact": res["contactId"] as? String ?? ""
  ])
}`,
  };
  const activeSwiftSnippet = swiftSnippets[sdkTab];

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200/80">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 mb-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              RevenueCat · Adapty · Superwall Ready
            </div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950">
              {data?.project
                ? `${data.project.name} · ${
                    data.project.mode === "creator"
                      ? "Distribution & Clicks"
                      : "App Revenue Attribution"
                  }`
                : "Mobile App Attribution"}
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              {data?.project?.mode === "creator"
                ? "Track DM triggers, tracked link clicks, CTR, and top-performing Reels/posts for your creator distribution."
                : "Track every Instagram & TikTok DM all the way to iOS/Android installs, trials, and paid subscriptions."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium ${
                s?.webhookAuthEnabled
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : "bg-zinc-50 border-zinc-200 text-zinc-500"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  s?.webhookAuthEnabled ? "bg-emerald-500" : "bg-zinc-400"
                }`}
              />
              {s?.webhookAuthEnabled
                ? "Webhook Auth Active"
                : "Open Mode (set MOBILE_WEBHOOK_SECRET)"}
            </span>
            <button
              type="button"
              onClick={runSelfTest}
              disabled={selfTesting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-white disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              {selfTesting ? "Verifying..." : "Verify Adapty E2E"}
            </button>
            <button
              type="button"
              onClick={() => copy("wh", mobileWebhookUrl)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-zinc-200 hover:border-zinc-300 text-xs font-medium text-zinc-700"
            >
              {copiedKey === "wh" ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
              )}
              Copy Webhook URL
            </button>
          </div>
        </div>

        {selfTestResult && (
          <div
            className={`rounded-xl border p-4 text-xs ${
              selfTestResult.ok
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                : "border-rose-200 bg-rose-50/70 text-rose-950"
            }`}
          >
            <div className="flex items-center justify-between font-semibold">
              <span>
                {selfTestResult.ok
                  ? "End-to-End Adapty Attribution & Learning Pipeline Verified (cleanly rolled back test data)"
                  : "Self-test detected a failure"}
              </span>
              <button
                type="button"
                onClick={() => setSelfTestResult(null)}
                className="text-[11px] underline opacity-70 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
            <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
              {selfTestResult.steps.map((st) => (
                <div
                  key={st.step}
                  className="rounded-lg border border-black/5 bg-white/80 px-2.5 py-2"
                >
                  <div className="font-medium">
                    {st.ok ? "✓" : "✗"} {st.step}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">
                    {st.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Per-Account Creator Fleet Leaderboard */}
        {(data?.perAccount?.length ?? 0) > 0 && (
          <div className="rounded-xl border border-zinc-200/80 bg-white overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-950">
                Creator Account Leaderboard ({data!.perAccount!.length})
              </h2>
              <span className="text-[11px] text-zinc-400">
                Grouped by connected IG account
              </span>
            </div>
            <div className="divide-y divide-zinc-100 text-xs">
              {data!.perAccount!.map((acc) => (
                <div
                  key={acc.accountId}
                  className="px-5 py-2.5 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-zinc-950 truncate">
                      {acc.username}
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {acc.flowCount} flow{acc.flowCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 tabular-nums text-zinc-600 shrink-0">
                    <span>{acc.triggers} DMs</span>
                    <span>
                      {acc.clicks} clicks ({acc.ctr}%)
                    </span>
                    {data?.project?.mode !== "creator" && (
                      <span className="font-semibold text-emerald-700">
                        {formatCurrency(acc.revenueCents)} ({acc.purchases} paid)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Cardless Editorial KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-zinc-200/80 py-6 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200/80">
          <div className="pr-6 pb-4 sm:pb-0">
            <div className="text-xs text-zinc-500">Attributed Revenue</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {s ? formatCurrency(s.totalRevenueCents) : "—"}
              </span>
              <span className="text-xs font-medium text-emerald-600">
                {s?.purchases ?? 0} paid
              </span>
            </div>
          </div>

          <div className="sm:px-6 py-4 sm:py-0">
            <div className="text-xs text-zinc-500">App Installs</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {s?.installs ?? "—"}
              </span>
              <span className="text-xs text-zinc-400">
                {s?.iosShare ?? 80}% iOS
              </span>
            </div>
          </div>

          <div className="sm:px-6 pt-4 sm:pt-0">
            <div className="text-xs text-zinc-500">Trial → Paid</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {s ? `${s.trialToPaidRate}%` : "—"}
              </span>
              <span className="text-xs text-zinc-400">
                {s?.trials ?? 0} trials
              </span>
            </div>
          </div>

          <div className="sm:pl-6 pt-4 sm:pt-0">
            <div className="text-xs text-zinc-500">Revenue / DM</div>
            <div className="flex items-baseline gap-2 mt-1.5 tabular-nums">
              <span className="text-3xl font-semibold tracking-[-0.03em] text-zinc-950">
                {s ? formatCurrency(s.revenuePerDmCents) : "—"}
              </span>
              <span className="text-xs text-zinc-400">blended</span>
            </div>
          </div>
        </div>

        {/* 5-Stage Funnel + Live Mobile Event Simulator */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Funnel */}
          <div className="lg:col-span-7 rounded-xl bg-white border border-zinc-200/80 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-950">
                End-to-End Mobile Funnel
              </h2>
              <span className="text-[11px] text-zinc-400">
                Comment → DM → App Store → Paid
              </span>
            </div>

            <div className="space-y-3">
              {funnelSteps.map((step, idx) => {
                const widthPct = Math.max(
                  4,
                  Math.round((step.value / maxFunnel) * 100)
                );
                const prevVal = idx > 0 ? funnelSteps[idx - 1].value : null;
                const conv =
                  prevVal && prevVal > 0
                    ? `${Math.min(100, Math.round((step.value / prevVal) * 100))}%`
                    : "100%";

                return (
                  <div key={step.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-700">
                        {idx + 1}. {step.label}
                      </span>
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="font-semibold text-zinc-950">
                          {step.value}
                        </span>
                        <span className="text-[10px] text-zinc-400 w-9 text-right">
                          {conv}
                        </span>
                      </div>
                    </div>
                    <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          idx === funnelSteps.length - 1
                            ? "bg-emerald-500"
                            : "bg-zinc-900"
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Subscription Event Simulator */}
          <div className="lg:col-span-5 rounded-xl bg-[#FAFAFA] border border-zinc-200/80 p-5 space-y-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-950">
                <Smartphone className="w-3.5 h-3.5 text-zinc-500" />
                Test Mobile Webhook
              </div>
              <p className="text-xs text-zinc-500 mt-1">
                Simulate an incoming Adapty, RevenueCat, or Superwall event and
                watch revenue and CRM tags update live.
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={simProvider}
                  onChange={(e) =>
                    setSimProvider(
                      e.target.value as "revenuecat" | "adapty" | "superwall"
                    )
                  }
                  className="rounded-lg bg-white border border-zinc-200 px-2.5 py-2 text-xs text-zinc-900"
                >
                  <option value="adapty">Adapty</option>
                  <option value="revenuecat">RevenueCat</option>
                  <option value="superwall">Superwall</option>
                </select>
                <select
                  value={simContactId}
                  onChange={(e) => setSimContactId(e.target.value)}
                  className="rounded-lg bg-white border border-zinc-200 px-2.5 py-2 text-xs text-zinc-900"
                >
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.username}
                    </option>
                  ))}
                </select>
              </div>

              <select
                value={simFlowId}
                onChange={(e) => setSimFlowId(e.target.value)}
                className="w-full rounded-lg bg-white border border-zinc-200 px-2.5 py-2 text-xs text-zinc-900"
              >
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  disabled={simRunning}
                  onClick={() => fireMobileEvent("install", 0)}
                  className="py-2 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  + Install
                </button>
                <button
                  type="button"
                  disabled={simRunning}
                  onClick={() => fireMobileEvent("trial_started", 0)}
                  className="py-2 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  + Trial
                </button>
                <button
                  type="button"
                  disabled={simRunning}
                  onClick={() => fireMobileEvent("purchase", 3999)}
                  className="py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-xs font-medium text-white transition-colors"
                >
                  + $39.99
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Per-Flow Revenue Leaderboard */}
        <div className="rounded-xl bg-white border border-zinc-200/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-100 flex items-center justify-between">
            <h2 className="text-xs font-semibold text-zinc-950">
              Revenue by Automation Flow
            </h2>
            <span className="text-[11px] text-zinc-400">
              Which Reel &amp; DM hook actually prints MRR
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-100 bg-zinc-50/70 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  <th className="py-2.5 px-5">Flow</th>
                  <th className="py-2.5 px-4 text-right">DMs</th>
                  <th className="py-2.5 px-4 text-right">Clicks</th>
                  <th className="py-2.5 px-4 text-right">Installs</th>
                  <th className="py-2.5 px-4 text-right">Paid</th>
                  <th className="py-2.5 px-4 text-right">$/DM</th>
                  <th className="py-2.5 px-5 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 tabular-nums">
                {data?.perFlow.map((row) => (
                  <tr key={row.flowId} className="hover:bg-zinc-50">
                    <td className="py-3 px-5 font-medium text-zinc-950">
                      <Link
                        href={`/flows/${row.flowId}`}
                        className="hover:underline inline-flex items-center gap-1"
                      >
                        {row.flowName}
                        <ArrowUpRight className="w-3 h-3 text-zinc-400" />
                      </Link>
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600">
                      {row.triggers}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600">
                      {row.clicks}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600">
                      {row.installs}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600">
                      {row.purchases}
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-600">
                      {formatCurrency(row.revPerDmCents)}
                    </td>
                    <td className="py-3 px-5 text-right font-semibold text-emerald-600">
                      {formatCurrency(row.revenueCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Smart Deep Link Minter + SDK Integration */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Smart Link Generator */}
          <div className="lg:col-span-7 rounded-xl bg-white border border-zinc-200/80 p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-950">
              <Link2 className="w-3.5 h-3.5 text-zinc-500" />
              Smart OS-Aware App Deep Links
            </div>

            <form onSubmit={handleMintLink} className="grid grid-cols-2 gap-2.5 text-xs">
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Link label"
                className="rounded-lg border border-zinc-200 px-3 py-2"
              />
              <select
                value={flowId}
                onChange={(e) => setFlowId(e.target.value)}
                className="rounded-lg border border-zinc-200 px-3 py-2 bg-white"
              >
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <input
                type="url"
                value={iosUrl}
                onChange={(e) => setIosUrl(e.target.value)}
                placeholder="iOS App Store URL"
                className="col-span-2 rounded-lg border border-zinc-200 px-3 py-2 font-mono text-[11px]"
              />
              <input
                type="url"
                value={androidUrl}
                onChange={(e) => setAndroidUrl(e.target.value)}
                placeholder="Android Play Store URL (optional)"
                className="col-span-2 rounded-lg border border-zinc-200 px-3 py-2 font-mono text-[11px]"
              />
              <button
                type="submit"
                disabled={creatingLink}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingLink ? "Creating…" : "Mint Tracked /l/ Smart Link"}
              </button>
            </form>

            <div className="divide-y divide-zinc-100 border-t border-zinc-100 pt-2">
              {data?.smartLinks.slice(0, 5).map((l) => {
                const shortUrl = `${origin}/l/${l.code}`;
                return (
                  <div
                    key={l.code}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-zinc-900 truncate">
                        {l.label}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-400 truncate">
                        /l/{l.code} · {l.flowName}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-zinc-600 tabular-nums">
                        {l.clicks} clicks
                      </span>
                      <button
                        type="button"
                        onClick={() => copy(l.code, shortUrl)}
                        className="p-1.5 rounded-md border border-zinc-200 hover:bg-zinc-50"
                        title="Copy Smart Link"
                      >
                        {copiedKey === l.code ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3 text-zinc-500" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* SDK Snippet & Recent Events */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl bg-white border border-zinc-200/80 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-950">
                  <Terminal className="w-3.5 h-3.5 text-zinc-500" />
                  Claude Code / Cursor MCP Server
                </span>
                <button
                  type="button"
                  onClick={() => copy("mcp", mcpConfig)}
                  className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950"
                >
                  {copiedKey === "mcp" ? "Copied" : "Copy JSON"}
                </button>
              </div>
              <p className="text-[11px] text-zinc-500">
                Tools: <code className="font-mono text-zinc-800">create_campaign</code>,{" "}
                <code className="font-mono text-zinc-800">get_revenue</code>,{" "}
                <code className="font-mono text-zinc-800">top_posts</code>,{" "}
                <code className="font-mono text-zinc-800">export_contacts</code>
              </p>
              <pre className="rounded-lg bg-[#FAFAFA] border border-zinc-200 text-zinc-800 p-3 text-[11px] font-mono overflow-x-auto leading-relaxed">
                {mcpConfig}
              </pre>
            </div>

            <div className="rounded-xl bg-white border border-zinc-200/80 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-950">
                  <Terminal className="w-3.5 h-3.5 text-zinc-500" />
                  iOS Direct-Link Attribution Hook
                </span>
                <button
                  type="button"
                  onClick={() => copy("swift", activeSwiftSnippet)}
                  className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950"
                >
                  {copiedKey === "swift" ? "Copied" : "Copy"}
                </button>
              </div>
              <div className="inline-flex rounded-lg bg-zinc-100 p-0.5 text-[11px] font-medium">
                {(["adapty", "revenuecat", "superwall"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSdkTab(tab)}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      sdkTab === tab
                        ? "bg-white text-zinc-950 shadow-xs"
                        : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    {tab === "adapty"
                      ? "Adapty"
                      : tab === "revenuecat"
                        ? "RevenueCat"
                        : "Superwall"}
                  </button>
                ))}
              </div>
              <pre className="rounded-lg bg-[#FAFAFA] border border-zinc-200 text-zinc-800 p-3 text-[11px] font-mono overflow-x-auto leading-relaxed">
                {activeSwiftSnippet}
              </pre>
            </div>

            <div className="rounded-xl bg-white border border-zinc-200/80 overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-100 text-xs font-semibold text-zinc-950">
                Live Revenue &amp; Install Stream
              </div>
              <div className="divide-y divide-zinc-100 max-h-60 overflow-y-auto text-xs">
                {data?.recentEvents.slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-zinc-900 truncate">
                        {ev.contactName}{" "}
                        <span className="text-zinc-400 font-normal">
                          · {ev.eventType.replace("_", " ")}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {ev.provider} · {ev.platform.toUpperCase()} ·{" "}
                        {formatRelativeTime(ev.createdAt)}
                      </div>
                    </div>
                    {ev.revenueCents > 0 ? (
                      <span className="font-semibold text-emerald-600 tabular-nums shrink-0">
                        +{formatCurrency(ev.revenueCents)}
                      </span>
                    ) : ev.revenueCents < 0 ? (
                      <span className="font-semibold text-rose-600 tabular-nums shrink-0">
                        {formatCurrency(ev.revenueCents)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 shrink-0">
                        {ev.platform}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
