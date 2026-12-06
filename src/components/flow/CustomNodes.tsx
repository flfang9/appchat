"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  MessageCircle,
  GitBranch,
  Clock,
  Tag,
  ExternalLink,
  Sparkles,
  Split,
  Bot,
  Webhook,
  ShieldCheck,
  BarChart3,
} from "lucide-react";
import { InstagramIcon } from "../InstagramIcon";
import { TikTokIcon } from "../TikTokIcon";
import type {
  AbSplitNodeData,
  ActionNodeData,
  AiReplyNodeData,
  ConditionNodeData,
  DelayNodeData,
  MessageNodeData,
  TriggerNodeData,
} from "@/lib/types";

type AnalyticsMeta = {
  highlighted?: boolean;
  statsHits?: number;
  statsRate?: number;
  stepNumber?: number;
};

function StepBadge({ step }: { step?: number }) {
  if (!step) return null;
  return (
    <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-zinc-100 border border-zinc-200/80 text-[10px] font-semibold text-zinc-600 tabular-nums shrink-0">
      Step {step}
    </span>
  );
}

function nodeFrame(selected?: boolean, highlighted?: boolean) {
  if (highlighted) {
    return "ring-2 ring-emerald-500 shadow-lg shadow-emerald-500/15 border-emerald-400";
  }
  if (selected) {
    return "ring-2 ring-zinc-950 shadow-lg shadow-zinc-950/10 border-zinc-950";
  }
  return "border-zinc-200/90 hover:border-zinc-300 shadow-[0_1px_2px_rgba(0,0,0,0.04)]";
}

function StatsBar({ hits, rate }: { hits?: number; rate?: number }) {
  if (hits === undefined || hits === 0) return null;
  return (
    <div className="px-3.5 py-1.5 bg-zinc-50 border-t border-zinc-100 rounded-b-xl flex items-center justify-between text-[10px] font-medium text-zinc-500 tabular-nums">
      <span className="inline-flex items-center gap-1 text-zinc-600">
        <BarChart3 className="w-3 h-3 text-zinc-400" />
        {hits} {hits === 1 ? "hit" : "hits"}
      </span>
      <span className="text-emerald-600 font-semibold">{rate ?? 100}%</span>
    </div>
  );
}

export function TriggerNode({ data, selected }: NodeProps) {
  const d = data as TriggerNodeData & AnalyticsMeta;
  const triggerLabelMap = {
    ig_comment: "IG Comment",
    dm_keyword: "IG DM Keyword",
    story_reply: "IG Story Reply",
    tt_comment: "TikTok Comment",
    tt_dm_keyword: "TikTok DM",
  };
  const isTikTok =
    d.triggerType === "tt_comment" || d.triggerType === "tt_dm_keyword";
  const replyCount =
    (d.publicReplies || []).filter(Boolean).length ||
    (d.publicReply?.trim() ? 1 : 0);

  return (
    <div
      className={`w-[288px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
          <StepBadge step={d.stepNumber} />
          <span className="text-[11px] font-semibold text-zinc-900">
            Trigger
          </span>
        </div>
        <div className="flex items-center gap-1">
          {d.fuzzyMatch !== false && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600">
              Typo-safe
            </span>
          )}
          {(d.cooldownHours ?? 0) > 0 && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 tabular-nums">
              {d.cooldownHours}h
            </span>
          )}
        </div>
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-950">
          {isTikTok ? (
            <TikTokIcon className="w-3.5 h-3.5 text-zinc-900 shrink-0" />
          ) : (
            <InstagramIcon className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          )}
          <span className="truncate">{d.label || "Trigger"}</span>
        </div>
        <div className="text-[11px] text-zinc-500">
          {triggerLabelMap[d.triggerType] || "Trigger"} · {d.matchMode}
        </div>

        {d.keywords && d.keywords.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {d.keywords.map((kw, idx) => (
              <span
                key={`${kw}-${idx}`}
                className="px-2 py-0.5 rounded-md bg-zinc-950 text-white text-[10px] font-semibold tracking-wide"
              >
                {kw}
              </span>
            ))}
          </div>
        )}

        {(d.triggerType === "ig_comment" || d.triggerType === "tt_comment") &&
          replyCount > 0 && (
            <div className="rounded-lg bg-zinc-50 border border-zinc-200/60 px-2.5 py-1.5 text-[11px] text-zinc-600 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">
                {replyCount > 1
                  ? `${replyCount} rotating public replies`
                  : d.publicReplies?.[0] || d.publicReply}
              </span>
            </div>
          )}
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />

      <Handle
        type="source"
        position={Position.Right}
        className="!bg-zinc-950"
      />
    </div>
  );
}

export function MessageNode({ data, selected }: NodeProps) {
  const d = data as MessageNodeData & AnalyticsMeta;
  const buttons = d.buttons || [];
  const hasQuickReplies = buttons.some((b) => b.type === "quick_reply");

  return (
    <div
      className={`w-[296px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-zinc-950"
      />

      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <StepBadge step={d.stepNumber} />
          <MessageCircle className="w-3.5 h-3.5 text-zinc-900 shrink-0" />
          <span className="text-[12px] font-semibold text-zinc-900 truncate">
            {d.label || "Send DM"}
          </span>
        </div>
        {hasQuickReplies ? (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200/80 text-amber-700 shrink-0">
            Waits for reply
          </span>
        ) : (
          <span className="text-[10px] font-medium text-zinc-400 shrink-0">
            DM
          </span>
        )}
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="rounded-lg bg-zinc-50 border border-zinc-100 px-3 py-2.5 text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap line-clamp-4">
          {d.text || "Click to write your DM message…"}
        </div>

        {buttons.length > 0 && (
          <div className="space-y-1.5">
            {buttons.map((btn) => (
              <div
                key={btn.id}
                className="relative flex items-center justify-between px-3 py-2 rounded-lg bg-white border border-zinc-200 text-xs font-medium text-zinc-900"
              >
                <span className="truncate pr-2">{btn.label}</span>
                {btn.type === "url" ? (
                  <ExternalLink className="w-3 h-3 shrink-0 text-zinc-400" />
                ) : (
                  <span className="text-[10px] text-zinc-400">Next →</span>
                )}
                {btn.type === "quick_reply" && (
                  <Handle
                    type="source"
                    position={Position.Right}
                    id={btn.id}
                    className="!bg-zinc-950 !-right-[18px]"
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />

      {!hasQuickReplies && (
        <Handle
          type="source"
          position={Position.Right}
          className="!bg-zinc-950"
        />
      )}
    </div>
  );
}

export function ConditionNode({ data, selected }: NodeProps) {
  const d = data as ConditionNodeData & AnalyticsMeta;

  return (
    <div
      className={`w-[260px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-zinc-950"
      />

      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <StepBadge step={d.stepNumber} />
          <GitBranch className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          <span className="text-[12px] font-semibold text-zinc-900 truncate">
            {d.label || "Condition"}
          </span>
        </div>
        <span className="text-[10px] font-medium text-zinc-400 shrink-0">
          Branch
        </span>
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="rounded-lg bg-zinc-50 border border-zinc-100 px-2.5 py-2 text-xs text-zinc-600">
          If{" "}
          <span className="font-semibold text-zinc-900">
            {d.field === "custom_field" ? d.key || "field" : d.field}
          </span>{" "}
          {d.operator.replace("_", " ")}{" "}
          <span className="font-semibold text-zinc-950">
            &ldquo;{d.value}&rdquo;
          </span>
        </div>

        <div className="space-y-1.5 text-xs font-medium">
          <div className="relative flex items-center justify-end pr-2 py-1 text-emerald-700 bg-emerald-50/70 rounded-md">
            <span>Yes</span>
            <Handle
              type="source"
              position={Position.Right}
              id="true"
              className="!bg-emerald-500 !-right-[18px]"
            />
          </div>
          <div className="relative flex items-center justify-end pr-2 py-1 text-zinc-600 bg-zinc-100 rounded-md">
            <span>No</span>
            <Handle
              type="source"
              position={Position.Right}
              id="false"
              className="!bg-zinc-500 !-right-[18px]"
            />
          </div>
        </div>
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />
    </div>
  );
}

export function AbSplitNode({ data, selected }: NodeProps) {
  const d = data as AbSplitNodeData & AnalyticsMeta;
  const pctA = Math.min(95, Math.max(5, d.splitPercentA ?? 50));
  const pctB = 100 - pctA;

  return (
    <div
      className={`w-[260px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-zinc-950"
      />

      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <StepBadge step={d.stepNumber} />
          <Split className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          <span className="text-[12px] font-semibold text-zinc-900 truncate">
            {d.label || "A/B Split"}
          </span>
        </div>
        <span className="text-[10px] font-semibold text-zinc-500 tabular-nums">
          {pctA}/{pctB}
        </span>
      </div>

      <div className="p-3.5 space-y-2.5">
        <div className="w-full h-1.5 rounded-full bg-zinc-100 overflow-hidden flex">
          <div className="h-full bg-zinc-900" style={{ width: `${pctA}%` }} />
          <div className="h-full bg-zinc-300" style={{ width: `${pctB}%` }} />
        </div>

        <div className="space-y-1.5 text-xs font-medium">
          <div className="relative flex items-center justify-between px-2.5 py-1.5 text-zinc-900 bg-zinc-100 rounded-md">
            <span>{d.labelA || "Variant A"}</span>
            <span className="tabular-nums font-semibold">{pctA}%</span>
            <Handle
              type="source"
              position={Position.Right}
              id="variantA"
              className="!bg-zinc-950 !-right-[18px]"
            />
          </div>
          <div className="relative flex items-center justify-between px-2.5 py-1.5 text-zinc-600 bg-zinc-50 border border-zinc-200/70 rounded-md">
            <span>{d.labelB || "Variant B"}</span>
            <span className="tabular-nums font-semibold">{pctB}%</span>
            <Handle
              type="source"
              position={Position.Right}
              id="variantB"
              className="!bg-zinc-500 !-right-[18px]"
            />
          </div>
        </div>
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />
    </div>
  );
}

export function AiReplyNode({ data, selected }: NodeProps) {
  const d = data as AiReplyNodeData & AnalyticsMeta;

  return (
    <div
      className={`w-[280px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-zinc-950"
      />

      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <StepBadge step={d.stepNumber} />
          <Bot className="w-3.5 h-3.5 text-zinc-900 shrink-0" />
          <span className="text-[12px] font-semibold text-zinc-900 truncate">
            {d.label || "AI Smart Reply"}
          </span>
        </div>
        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-zinc-950 text-white shrink-0">
          AI · BYOK
        </span>
      </div>

      <div className="p-3.5 space-y-2">
        <div className="rounded-lg bg-zinc-50 border border-zinc-100 px-2.5 py-2 text-[11px] text-zinc-600 line-clamp-3">
          {d.systemPrompt ||
            "Answer the user's question and guide them to your CTA."}
        </div>
        {d.ctaLabel && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-zinc-200 text-zinc-800 text-[11px] font-medium">
            <span className="truncate">{d.ctaLabel}</span>
            <ExternalLink className="w-3 h-3 shrink-0 text-zinc-400" />
          </div>
        )}
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />

      <Handle
        type="source"
        position={Position.Right}
        className="!bg-zinc-950"
      />
    </div>
  );
}

export function ActionNode({ data, selected }: NodeProps) {
  const d = data as ActionNodeData & AnalyticsMeta;

  return (
    <div
      className={`w-[244px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-zinc-950"
      />

      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <StepBadge step={d.stepNumber} />
          {d.actionType === "http_webhook" ? (
            <Webhook className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          )}
          <span className="text-[12px] font-semibold text-zinc-900 truncate">
            {d.label || "Action"}
          </span>
        </div>
        <span className="text-[10px] font-medium text-zinc-400">
          {d.actionType === "http_webhook" ? "Webhook" : "CRM"}
        </span>
      </div>

      <div className="p-3.5">
        {d.actionType === "http_webhook" ? (
          <div className="text-[11px] font-mono text-zinc-600 bg-zinc-50 border border-zinc-200/70 rounded-lg px-2.5 py-1.5 truncate">
            POST {d.webhookUrl || "https://hooks.slack.com/…"}
          </div>
        ) : d.actionType === "set_field" ? (
          <div className="flex items-center gap-1.5 text-xs text-zinc-600">
            <span className="font-mono bg-zinc-100 px-1.5 py-0.5 rounded text-zinc-900">
              {d.fieldKey || "field"}
            </span>
            <span>=</span>
            <span className="font-semibold text-zinc-950">
              {d.fieldValue || "value"}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-zinc-600">
            <Tag className="w-3.5 h-3.5 text-zinc-400" />
            <span>
              {d.actionType === "remove_tag" ? "Remove" : "Add"}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-900 font-semibold">
              #{d.tag || "lead"}
            </span>
          </div>
        )}
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />

      <Handle
        type="source"
        position={Position.Right}
        className="!bg-zinc-950"
      />
    </div>
  );
}

export function DelayNode({ data, selected }: NodeProps) {
  const d = data as DelayNodeData & AnalyticsMeta;

  return (
    <div
      className={`w-[220px] rounded-xl bg-white border transition-all ${nodeFrame(
        selected,
        d.highlighted
      )}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-zinc-950"
      />

      <div className="px-3.5 py-2.5 border-b border-zinc-100 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <StepBadge step={d.stepNumber} />
          <Clock className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          <span className="text-[12px] font-semibold text-zinc-900 truncate">
            {d.label || "Delay"}
          </span>
        </div>
        <span className="text-[10px] font-medium text-zinc-400 shrink-0">
          Wait
        </span>
      </div>

      <div className="p-3.5 text-xs text-zinc-600">
        Wait{" "}
        <span className="font-semibold text-zinc-950 bg-zinc-100 px-2 py-0.5 rounded-md tabular-nums">
          {d.duration || 5} {d.unit || "seconds"}
        </span>
      </div>

      <StatsBar hits={d.statsHits} rate={d.statsRate} />

      <Handle
        type="source"
        position={Position.Right}
        className="!bg-zinc-950"
      />
    </div>
  );
}

export const customNodeTypes = {
  trigger: TriggerNode,
  message: MessageNode,
  condition: ConditionNode,
  ab_split: AbSplitNode,
  ai_reply: AiReplyNode,
  action: ActionNode,
  delay: DelayNode,
};
