"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  RefreshCw,
  Send,
  ShieldCheck,
  Webhook,
  ChevronDown,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { TikTokIcon } from "@/components/TikTokIcon";

interface WebhookEventRow {
  id: string;
  eventType: string;
  senderId: string | null;
  payloadJson: string;
  status: string;
  error: string | null;
  createdAt: string;
}

interface SettingsPayload {
  connected: boolean;
  accountId: string;
  username: string;
  verifyToken: string;
  hasAccessToken: boolean;
  maskedAccessToken: string;
  hasAppSecret: boolean;
  maskedAppSecret: string;
  recentEvents: WebhookEventRow[];
}

export default function SettingsPage() {
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [accessToken, setAccessToken] = useState("");
  const [accountId, setAccountId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [verifyToken, setVerifyToken] = useState("flowchat-verify-token");
  const [origin, setOrigin] = useState("https://your-domain.com");

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [webhookTesting, setWebhookTesting] = useState(false);
  const [ttData, setTtData] = useState<{
    connected: boolean;
    businessId: string;
    username: string;
    hasAccessToken: boolean;
    maskedAccessToken: string;
    hasClientSecret: boolean;
    maskedClientSecret: string;
  } | null>(null);
  const [ttToken, setTtToken] = useState("");
  const [ttBusinessId, setTtBusinessId] = useState("");
  const [ttClientSecret, setTtClientSecret] = useState("");
  const [ttSaving, setTtSaving] = useState(false);
  const [accounts, setAccounts] = useState<
    {
      id: string;
      username: string;
      name: string;
      status: string;
      maskedToken: string;
    }[]
  >([]);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showMetaDetails, setShowMetaDetails] = useState(false);
  const [showTikTokDetails, setShowTikTokDetails] = useState(false);
  const [showAgentDetails, setShowAgentDetails] = useState(true);
  const [agentWebhookUrl, setAgentWebhookUrl] = useState("");
  const [agentSaving, setAgentSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadSettings = async () => {
    const [igRes, ttRes, accRes, agentRes] = await Promise.all([
      fetch("/api/settings/instagram"),
      fetch("/api/settings/tiktok"),
      fetch("/api/settings/accounts"),
      fetch("/api/settings/agent"),
    ]);
    const json: SettingsPayload = await igRes.json();
    const ttJson = await ttRes.json();
    const accJson = await accRes.json();
    const agentJson = await agentRes.json();
    setData(json);
    setAccountId(json.accountId || "");
    setVerifyToken(json.verifyToken || "flowchat-verify-token");
    setTtData(ttJson);
    setTtBusinessId(ttJson.businessId || "");
    setAccounts(accJson.accounts || []);
    setAgentWebhookUrl(agentJson.agentWebhookUrl || "");
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/settings/instagram").then((r) => r.json()),
      fetch("/api/settings/tiktok").then((r) => r.json()),
      fetch("/api/settings/accounts").then((r) => r.json()),
      fetch("/api/settings/agent").then((r) => r.json()),
    ]).then(([json, ttJson, accJson, agentJson]) => {
      if (cancelled) return;
      setData(json);
      setAccountId(json.accountId || "");
      setVerifyToken(json.verifyToken || "flowchat-verify-token");
      setTtData(ttJson);
      setTtBusinessId(ttJson.businessId || "");
      setAccounts(accJson.accounts || []);
      setAgentWebhookUrl(agentJson.agentWebhookUrl || "");
      if (typeof window !== "undefined") {
        setOrigin(window.location.origin);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/instagram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken: accessToken || undefined,
          accountId,
          appSecret: appSecret || undefined,
          verifyToken,
        }),
      });
      if (res.ok) {
        setAccessToken("");
        setAppSecret("");
        await loadSettings();
        setFeedback({
          type: "success",
          text: "Instagram credentials saved to SQLite.",
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/instagram", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken: accessToken || undefined }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        await loadSettings();
        setFeedback({
          type: "success",
          text: `Connected to Meta Graph API as @${json.username || json.id} (${
            json.accountType || "Professional"
          })!`,
        });
      } else {
        setFeedback({
          type: "error",
          text: json.error || "Connection test failed.",
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSendSampleWebhook = async () => {
    setWebhookTesting(true);
    setFeedback(null);
    try {
      const samplePayload = {
        object: "instagram",
        entry: [
          {
            id: accountId || "17841400000000000",
            changes: [
              {
                field: "comments",
                value: {
                  id: `comment_${Date.now()}`,
                  text: "GUIDE please!",
                  from: {
                    id: "ig_test_user_9921",
                    username: "maya.realig",
                  },
                },
              },
            ],
          },
        ],
      };

      const res = await fetch("/api/webhooks/instagram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(samplePayload),
      });
      const json = await res.json();
      await loadSettings();
      if (res.ok) {
        setFeedback({
          type: "success",
          text: `Webhook processed! Triggered ${
            json.processed?.length ?? 0
          } event(s). Check Contacts, Live Chat, and the log below.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: json.error || "Webhook test failed.",
        });
      }
    } finally {
      setWebhookTesting(false);
    }
  };

  const handleSaveTikTok = async (e: React.FormEvent) => {
    e.preventDefault();
    setTtSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/tiktok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken: ttToken || undefined,
          businessId: ttBusinessId,
          clientSecret: ttClientSecret || undefined,
        }),
      });
      if (res.ok) {
        setTtToken("");
        setTtClientSecret("");
        await loadSettings();
        setFeedback({
          type: "success",
          text: "TikTok Business API credentials saved.",
        });
      }
    } finally {
      setTtSaving(false);
    }
  };

  const handleSendSampleTikTokWebhook = async () => {
    setFeedback(null);
    const res = await fetch("/api/webhooks/tiktok", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "comment.create",
        user_openid: "tt_demo_user_402",
        content: {
          user_openid: "tt_demo_user_402",
          username: "alex.tiktok",
          video_id: "7410000000001",
          comment_id: `tt_cmt_${Date.now()}`,
          text: "LINK please!",
        },
      }),
    });
    const json = await res.json();
    await loadSettings();
    setFeedback({
      type: res.ok ? "success" : "error",
      text: res.ok
        ? `TikTok webhook received (${json.status}). Check Recent Incoming Webhook Events below!`
        : json.error || "TikTok webhook test failed",
    });
  };

  const callbackUrl = `${origin}/api/webhooks/instagram`;
  const tiktokCallbackUrl = `${origin}/api/webhooks/tiktok`;

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200/80">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950">
              Channels &amp; API
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              Connect Instagram Graph API and TikTok Business Messaging webhooks.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-white border border-zinc-200 text-zinc-800">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                data?.connected ? "bg-emerald-500" : "bg-zinc-400"
              }`}
            />
            {data?.connected
              ? `Instagram Live · ${data.username || data.accountId}`
              : "Simulator Mode"}
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
              feedback.type === "success"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : "bg-rose-50 text-rose-800 border-rose-200"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Connected Instagram Accounts (Multi-Account) */}
        {accounts.length > 0 && (
          <div className="rounded-xl bg-white border border-zinc-200/80 overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-950">
                Connected Instagram Accounts ({accounts.length})
              </h2>
              <span className="text-[11px] text-zinc-400">
                Auto-routed by webhook entry ID
              </span>
            </div>
            <div className="divide-y divide-zinc-100 text-xs">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="px-5 py-3 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        acc.status === "connected"
                          ? "bg-emerald-500"
                          : "bg-zinc-400"
                      }`}
                    />
                    <span className="font-medium text-zinc-950 truncate">
                      {acc.username}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {acc.id}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-600">
                    {acc.status === "connected" ? "Connected" : "Pending Invite"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Progressive Disclosure: Meta API & Webhook Details */}
        <div className="rounded-xl bg-white border border-zinc-200/80 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowMetaDetails((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-zinc-50 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-zinc-500" />
              <div>
                <div className="text-xs font-semibold text-zinc-950">
                  Instagram API &amp; Webhook Configuration
                </div>
                <div className="text-[11px] text-zinc-400">
                  {data?.connected
                    ? `Connected (${data.maskedAccessToken}) · Click to edit token or webhook`
                    : "Configure Meta access token, App Secret, and webhook URL"}
                </div>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform ${
                showMetaDetails ? "rotate-180" : ""
              }`}
            />
          </button>

          {showMetaDetails && (
            <div className="p-5 pt-2 border-t border-zinc-100 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Credentials Form */}
              <form
                onSubmit={handleSave}
                className="lg:col-span-7 space-y-4 pt-3"
              >
                <div className="text-xs font-semibold text-zinc-900">
                  Meta Developer App Credentials
                </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Instagram Access Token
              </label>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={
                  data?.hasAccessToken
                    ? `Saved: ${data.maskedAccessToken} (leave blank to keep)`
                    : "IGAA... (from Meta App → Instagram API setup)"
                }
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  IG Business Account ID
                </label>
                <input
                  type="text"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder="me (auto-filled on Test)"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Meta App Secret (for signature check)
                </label>
                <input
                  type="password"
                  value={appSecret}
                  onChange={(e) => setAppSecret(e.target.value)}
                  placeholder={
                    data?.hasAppSecret
                      ? `Saved: ${data.maskedAppSecret}`
                      : "Optional in dev"
                  }
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Webhook Verify Token
              </label>
              <input
                type="text"
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-medium"
              >
                {saving ? "Saving…" : "Save Credentials"}
              </button>

              <button
                type="button"
                disabled={testing}
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${testing ? "animate-spin" : ""}`}
                />
                {testing ? "Testing…" : "Test Connection"}
              </button>
            </div>
          </form>

          {/* Webhook Setup Guide */}
          <div className="lg:col-span-5 rounded-xl bg-[#FAFAFA] border border-zinc-200/80 p-5 space-y-4 mt-3">
            <div className="flex items-center gap-2 font-semibold text-xs text-zinc-950">
              <Webhook className="w-3.5 h-3.5 text-zinc-500" />
              Meta Webhook Setup
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="font-semibold text-slate-600 mb-1">
                  1. Callback URL (expose via ngrok or deploy)
                </div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 bg-slate-100 rounded-lg px-2.5 py-2 font-mono text-[11px] truncate">
                    {callbackUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText("url", callbackUrl)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50"
                  >
                    {copiedField === "url" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="font-semibold text-slate-600 mb-1">
                  2. Verify Token
                </div>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 bg-slate-100 rounded-lg px-2.5 py-2 font-mono text-[11px] truncate">
                    {verifyToken}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText("token", verifyToken)}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50"
                  >
                    {copiedField === "token" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5 text-slate-600">
                <div className="font-bold text-slate-800">
                  3. Subscribe to Webhook Fields
                </div>
                <ul className="list-disc pl-4 space-y-0.5">
                  <li>
                    <code className="font-mono text-slate-800">messages</code>{" "}
                    (DMs, Story replies, Quick Reply taps)
                  </li>
                  <li>
                    <code className="font-mono text-slate-800">comments</code>{" "}
                    (Post &amp; Reel Comment-to-DM)
                  </li>
                </ul>
                <div className="pt-1 text-[11px] text-slate-500">
                  Required permissions:{" "}
                  <code className="font-mono">instagram_business_basic</code>,{" "}
                  <code className="font-mono">
                    instagram_business_manage_messages
                  </code>
                  ,{" "}
                  <code className="font-mono">
                    instagram_business_manage_comments
                  </code>
                </div>
              </div>

              <button
                type="button"
                disabled={webhookTesting}
                onClick={handleSendSampleWebhook}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-900 text-xs font-medium transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {webhookTesting
                  ? "Sending Webhook…"
                  : "Send Sample IG Comment Webhook"}
              </button>
            </div>
          </div>
            </div>
          )}
        </div>

        {/* Progressive Disclosure: TikTok Business API Section */}
        <div className="rounded-xl bg-white border border-zinc-200/80 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowTikTokDetails((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-zinc-50 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-md bg-zinc-100 text-zinc-800 flex items-center justify-center">
                <TikTokIcon className="w-3.5 h-3.5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-zinc-950">
                  TikTok Business Messaging API
                </div>
                <div className="text-[11px] text-zinc-400">
                  {ttData?.connected
                    ? "Connected · Click to edit credentials"
                    : "Optional · Connect when your TikTok Business App is approved"}
                </div>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform ${
                showTikTokDetails ? "rotate-180" : ""
              }`}
            />
          </button>

          {showTikTokDetails && (
            <div className="p-5 border-t border-zinc-100 space-y-4">
              <p className="text-xs text-zinc-500">
                TikTok restricts Comment-to-DM &amp; Messaging APIs to approved{" "}
                <strong>TikTok Business Developer</strong> apps. Webhook URL:{" "}
                <code className="bg-zinc-100 px-1.5 py-0.5 rounded font-mono text-[11px] text-zinc-800">
                  {tiktokCallbackUrl}
                </code>
              </p>

              <form
                onSubmit={handleSaveTikTok}
                className="grid grid-cols-1 md:grid-cols-3 gap-3"
              >
                <input
                  type="password"
                  value={ttToken}
                  onChange={(e) => setTtToken(e.target.value)}
                  placeholder={
                    ttData?.hasAccessToken
                      ? `Saved: ${ttData.maskedAccessToken}`
                      : "TikTok Business Access Token"
                  }
                  className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-mono"
                />
                <input
                  type="text"
                  value={ttBusinessId}
                  onChange={(e) => setTtBusinessId(e.target.value)}
                  placeholder="TikTok Business ID"
                  className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-mono"
                />
                <input
                  type="password"
                  value={ttClientSecret}
                  onChange={(e) => setTtClientSecret(e.target.value)}
                  placeholder={
                    ttData?.hasClientSecret
                      ? `Saved: ${ttData.maskedClientSecret}`
                      : "Client Secret (webhook HMAC)"
                  }
                  className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-mono"
                />
                <div className="md:col-span-3 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={ttSaving}
                    className="px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium"
                  >
                    {ttSaving ? "Saving…" : "Save TikTok Credentials"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSendSampleTikTokWebhook}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-medium"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send Sample TikTok Comment Webhook
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Webhook Events Log */}
        <div className="rounded-2xl bg-white border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-bold text-sm text-slate-900">
              Recent Incoming Webhook Events
            </h2>
            <button
              type="button"
              onClick={loadSettings}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-950 inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
          {!data || data.recentEvents.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No webhook events received yet. Click &ldquo;Send Sample IG
              Comment Webhook&rdquo; above to test the endpoint locally.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                        ev.status === "processed"
                          ? "bg-emerald-50 text-emerald-700"
                          : ev.status === "unmatched"
                          ? "bg-slate-100 text-slate-600"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {ev.status}
                    </span>
                    <span className="font-mono font-semibold text-slate-800">
                      {ev.eventType}
                    </span>
                    <span className="text-slate-400 truncate">
                      sender: {ev.senderId || "unknown"}
                    </span>
                  </div>
                  <div className="text-slate-400 shrink-0">
                    {ev.error ? (
                      <span className="text-rose-600 font-medium">
                        {ev.error}
                      </span>
                    ) : (
                      new Date(ev.createdAt).toLocaleTimeString()
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Agent Intelligence & MCP (12 Tools) */}
        <div className="rounded-xl bg-white border border-zinc-200/80 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAgentDetails((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-zinc-50 transition-colors"
          >
            <div>
              <div className="text-xs font-semibold text-zinc-950">
                Agent Intelligence &amp; MCP Server (16 Tools)
              </div>
              <div className="text-[11px] text-zinc-400">
                Connect Claude Code, Cursor, or custom AI agents for 1:1 DM reading, anti-ban guardrails, takeover &amp; replies
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform ${
                showAgentDetails ? "rotate-180" : ""
              }`}
            />
          </button>

          {showAgentDetails && (
            <div className="px-5 pb-5 pt-2 border-t border-zinc-100 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-500">
                    Streamable HTTP MCP Endpoint
                  </div>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 bg-zinc-50 border border-zinc-200/80 rounded-lg px-2.5 py-2 font-mono text-[11px] text-zinc-800 truncate">
                      {`${origin}/api/mcp`}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText("mcp", `${origin}/api/mcp`)}
                      className="p-2 rounded-lg border border-zinc-200 hover:bg-zinc-50"
                    >
                      {copiedField === "mcp" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-zinc-500" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-zinc-500">
                    Outbound Agent Event Webhook (Real-time 1:1 DMs)
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setAgentSaving(true);
                      const res = await fetch("/api/settings/agent", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ agentWebhookUrl }),
                      });
                      const json = await res.json();
                      setAgentSaving(false);
                      setFeedback(
                        res.ok
                          ? {
                              type: "success",
                              text: agentWebhookUrl
                                ? "Agent webhook saved — inbound 1:1 DMs will now stream to your agent."
                                : "Agent webhook cleared.",
                            }
                          : { type: "error", text: json.error || "Save failed" }
                      );
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      value={agentWebhookUrl}
                      onChange={(e) => setAgentWebhookUrl(e.target.value)}
                      placeholder="https://your-agent.example.com/webhooks/appchat"
                      className="flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs font-mono text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                    />
                    <button
                      type="submit"
                      disabled={agentSaving}
                      className="px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors"
                    >
                      {agentSaving ? "Saving…" : "Save"}
                    </button>
                  </form>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  "list_conversations",
                  "get_thread",
                  "search_messages",
                  "get_conversation_insights",
                  "send_dm",
                  "draft_reply",
                  "update_contact",
                  "get_safety_status",
                  "set_safety_policy",
                  "pause_contact_automation",
                  "list_flows",
                  "create_campaign",
                  "get_revenue",
                  "top_posts",
                  "export_contacts",
                  "simulate_inbound",
                ].map((tool) => (
                  <span
                    key={tool}
                    className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 font-mono text-[10px]"
                  >
                    {tool}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
