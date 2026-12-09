"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Brain,
  Check,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
  ArrowUpRight,
  Plus,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ACTIVE_PROJECT_EVENT, getActiveProjectId } from "@/lib/active-project";
import { formatCurrency } from "@/lib/attribution";
import { formatRelativeTime } from "@/lib/format";
import type { FullLearningState } from "@/lib/learning-server";

export default function LearningPage() {
  const [state, setState] = useState<FullLearningState | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Add manual playbook win form
  const [signal, setSignal] = useState("pricing_question");
  const [pattern, setPattern] = useState("");
  const [winningReply, setWinningReply] = useState("");

  const refresh = async () => {
    const pid = getActiveProjectId();
    const res = await fetch(
      pid ? `/api/learning?projectId=${encodeURIComponent(pid)}` : "/api/learning"
    );
    if (res.ok) {
      setState(await res.json());
    }
  };

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      const pid = getActiveProjectId();
      fetch(
        pid ? `/api/learning?projectId=${encodeURIComponent(pid)}` : "/api/learning"
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) setState(data);
        })
        .catch(() => {});
    };
    load();
    window.addEventListener(ACTIVE_PROJECT_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(ACTIVE_PROJECT_EVENT, load);
    };
  }, []);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const runCycle = async (mode: "suggest" | "auto") => {
    setBusy(true);
    try {
      const res = await fetch("/api/learning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_cycle", mode }),
      });
      const json = await res.json();
      if (res.ok) {
        const count = json.created?.length ?? 0;
        flash(
          count > 0
            ? mode === "auto"
              ? `Applied ${json.appliedCount} optimization(s) with rollback snapshots.`
              : `Proposed ${count} optimization(s) for 1-click approval.`
            : "No new optimizations needed right now — all flows look healthy."
        );
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunAction = async (
    action: "apply" | "rollback" | "dismiss",
    runId: string
  ) => {
    setBusy(true);
    try {
      const res = await fetch("/api/learning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, runId }),
      });
      if (res.ok) {
        flash(
          action === "apply"
            ? "Optimization applied to live flow."
            : action === "rollback"
              ? "Rolled back to previous snapshot."
              : "Proposal dismissed."
        );
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const saveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim() || !winningReply.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/learning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_memory",
          signal,
          pattern,
          winningReply,
        }),
      });
      if (res.ok) {
        setPattern("");
        setWinningReply("");
        flash("Saved winning reply to Playbook Memory.");
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const deleteMemory = async (memoryId: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/learning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_memory", memoryId }),
      });
      if (res.ok) {
        flash("Removed playbook memory.");
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const summary = state?.report.summary;
  const proposedRuns = (state?.runs || []).filter((r) => r.status === "proposed");
  const historyRuns = (state?.runs || []).filter((r) => r.status !== "proposed");

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-neutral-500">
              <Brain className="h-3.5 w-3.5" />
              Self-Recursive Learning Loop
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900">
              Playbook Memory &amp; Flow Optimization
            </h1>
            <p className="mt-1 text-sm text-neutral-600">
              Every attributed subscription automatically distills winning DM replies into Playbook Memory and proposes copy or anti-ban improvements for 1-click approval.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => runCycle("suggest")}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-neutral-800 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Run Learning Cycle (Suggest)
            </button>
          </div>
        </div>

        {toast && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
            {toast}
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <div className="text-xs text-neutral-500">Overall $/DM</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">
              ${(summary?.overallDollarsPerDm ?? 0).toFixed(2)}
            </div>
            <div className="mt-0.5 text-xs text-neutral-500">
              {summary?.totalDmsSent ?? 0} DMs · {summary?.totalConversions ?? 0} paid
            </div>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <div className="text-xs text-neutral-500">Attributed Revenue</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">
              ${(summary?.totalRevenueDollars ?? 0).toFixed(2)}
            </div>
            <div className="mt-0.5 text-xs text-neutral-500">
              {summary?.totalClicks ?? 0} tracked clicks
            </div>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <div className="text-xs text-neutral-500">Opt-Out Rate</div>
            <div
              className={`mt-1 text-2xl font-semibold tabular-nums ${
                (summary?.overallOptOutRate ?? 0) > 3
                  ? "text-rose-600"
                  : "text-emerald-700"
              }`}
            >
              {(summary?.overallOptOutRate ?? 0).toFixed(1)}%
            </div>
            <div className="mt-0.5 text-xs text-neutral-500">
              Auto-recalibrates above 3.0%
            </div>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <div className="text-xs text-neutral-500">Playbook Memories</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-neutral-900">
              {summary?.playbookMemoryCount ?? 0}
            </div>
            <div className="mt-0.5 text-xs text-neutral-500">
              Injected into live AI replies
            </div>
          </div>
        </div>

        {/* Pending 1-Click Approval Queue */}
        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-neutral-900">
                Pending Proposals (Suggest &amp; 1-Click Approve)
              </h2>
              <p className="text-xs text-neutral-500">
                Every applied change stores a snapshot so you can roll back in one click.
              </p>
            </div>
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700">
              {proposedRuns.length} pending
            </span>
          </div>

          {proposedRuns.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-neutral-200 p-4 text-center text-xs text-neutral-500">
              No pending proposals. Click &ldquo;Run Learning Cycle (Suggest)&rdquo; to scan flow $/DM and opt-out rates.
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {proposedRuns.map((run) => (
                <div
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">
                        {run.actionType}
                      </span>
                      <span className="text-xs text-neutral-500">
                        {formatRelativeTime(run.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-neutral-800">{run.summary}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleRunAction("apply", run.id)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve &amp; Apply
                    </button>
                    <button
                      onClick={() => handleRunAction("dismiss", run.id)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Flow $/DM Leaderboard + A/B Variants */}
        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-neutral-900">
            Flow Performance Leaderboard (Ranked by $/DM)
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500">
                  <th className="py-2 pr-3 font-medium">Flow</th>
                  <th className="py-2 px-3 text-right font-medium">DMs</th>
                  <th className="py-2 px-3 text-right font-medium">CTR</th>
                  <th className="py-2 px-3 text-right font-medium">Paid</th>
                  <th className="py-2 px-3 text-right font-medium">Revenue</th>
                  <th className="py-2 px-3 text-right font-medium">$/DM</th>
                  <th className="py-2 pl-3 text-right font-medium">Opt-Out</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {(state?.report.rankedFlows || []).map((f) => (
                  <tr key={f.flowId} className="hover:bg-neutral-50/70">
                    <td className="py-2.5 pr-3">
                      <Link
                        href={`/flows/${f.flowId}`}
                        className="inline-flex items-center gap-1 font-medium text-neutral-900 hover:underline"
                      >
                        {f.name}
                        <ArrowUpRight className="h-3 w-3 text-neutral-400" />
                      </Link>
                      {f.topic && (
                        <div className="text-[11px] text-neutral-500">{f.topic}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{f.dmsSent}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{f.ctr}%</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{f.conversions}</td>
                    <td className="py-2.5 px-3 text-right font-medium tabular-nums">
                      {formatCurrency(f.revenueCents)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-emerald-700">
                      ${f.dollarsPerDm.toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 pl-3 text-right tabular-nums ${
                        f.optOutRate > 3 ? "font-semibold text-rose-600" : "text-neutral-600"
                      }`}
                    >
                      {f.optOutRate}%
                    </td>
                  </tr>
                ))}
                {(state?.report.rankedFlows.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-neutral-500">
                      No flows yet. Create an automation to start tracking $/DM.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {(state?.variantBreakdown.length ?? 0) > 0 && (
            <div className="mt-5 border-t border-neutral-100 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                A/B Split Variant Attribution
              </h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {state!.variantBreakdown.map((v) => (
                  <div
                    key={`${v.flowId}-${v.variant}`}
                    className="flex items-center justify-between rounded-lg border border-neutral-200 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium text-neutral-900">{v.flowName}</span>
                      <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px]">
                        Variant {v.variant}
                      </span>
                    </div>
                    <div className="tabular-nums text-neutral-600">
                      {v.dmsSent} DMs · {v.purchases} paid ·{" "}
                      <span className="font-semibold text-emerald-700">
                        ${v.dollarsPerDm.toFixed(2)}/DM
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Playbook Memory Library */}
        <section className="rounded-xl border border-neutral-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-neutral-900">
            Playbook Memory (Auto-Distilled &amp; Live-Injected)
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            Automatically populated when a DM contact converts to a paid subscriber, and injected into live AI Smart Replies.
          </p>

          <div className="mt-4 space-y-2.5">
            {(state?.report.playbookMemories || []).map((mem) => {
              const hitRate =
                mem.uses > 0
                  ? `${Math.round((mem.conversions / mem.uses) * 100)}% hit`
                  : "new";
              return (
                <div
                  key={mem.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-neutral-200 p-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-neutral-900 px-2 py-0.5 font-medium text-white">
                        {mem.signal}
                      </span>
                      <span className="font-medium text-neutral-700">{mem.pattern}</span>
                      <span className="tabular-nums text-emerald-700">
                        {formatCurrency(mem.revenueCents)} · {mem.conversions} conv ·{" "}
                        {mem.uses} uses ({hitRate})
                      </span>
                    </div>
                    <p className="text-sm text-neutral-800">
                      &ldquo;{mem.winningReply}&rdquo;
                    </p>
                  </div>
                  <button
                    onClick={() => deleteMemory(mem.id)}
                    disabled={busy}
                    className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-rose-600"
                    title="Delete memory"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={saveMemory}
            className="mt-4 grid gap-2 rounded-lg border border-neutral-200 bg-neutral-50/70 p-3.5 sm:grid-cols-4"
          >
            <input
              value={signal}
              onChange={(e) => setSignal(e.target.value)}
              placeholder="Signal (e.g. pricing_question)"
              className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs"
            />
            <input
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="Pattern summary"
              className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs"
            />
            <input
              value={winningReply}
              onChange={(e) => setWinningReply(e.target.value)}
              placeholder="Winning 1:1 reply copy"
              className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-xs sm:col-span-2"
            />
            <div className="sm:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={busy || !pattern.trim() || !winningReply.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Playbook Win
              </button>
            </div>
          </form>
        </section>

        {/* Applied / Rolled Back Audit Log */}
        {historyRuns.length > 0 && (
          <section className="rounded-xl border border-neutral-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-neutral-900">
              Optimization Audit Log
            </h2>
            <div className="mt-3 space-y-2">
              {historyRuns.map((run) => (
                <div
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-700">
                      {run.status}
                    </span>
                    <span className="ml-2 text-neutral-800">{run.summary}</span>
                  </div>
                  {run.status === "applied" && (
                    <button
                      onClick={() => handleRunAction("rollback", run.id)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Rollback
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
