"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
  BackgroundVariant,
} from "@xyflow/react";
import {
  ArrowLeft,
  Save,
  Play,
  Zap,
  MessageCircle,
  GitBranch,
  Sparkles,
  Clock,
  Check,
  LayoutGrid,
  Split,
  Bot,
  SlidersHorizontal,
  Workflow,
} from "lucide-react";
import { customNodeTypes } from "./CustomNodes";
import { NodeInspector } from "./NodeInspector";
import { SimpleFlowEditor, isAdvancedFlow } from "./SimpleFlowEditor";
import { InstagramSimulator } from "../simulator/InstagramSimulator";
import type {
  AnyNodeData,
  FlowNode,
  FlowNodeType,
  FlowRecord,
} from "@/lib/types";

interface FlowBuilderProps {
  initialFlow: FlowRecord;
  initialMode?: "simple" | "canvas";
}

const PALETTE_ITEMS: {
  type: FlowNodeType;
  label: string;
  desc: string;
  icon: typeof Zap;
}[] = [
  {
    type: "trigger",
    label: "Trigger",
    desc: "Comment or DM",
    icon: Zap,
  },
  {
    type: "message",
    label: "Send DM",
    desc: "Text & buttons",
    icon: MessageCircle,
  },
  {
    type: "condition",
    label: "Condition",
    desc: "Yes / No branch",
    icon: GitBranch,
  },
  {
    type: "ab_split",
    label: "A/B Split",
    desc: "Test 2 hooks",
    icon: Split,
  },
  {
    type: "ai_reply",
    label: "AI Reply",
    desc: "Smart Q&A",
    icon: Bot,
  },
  {
    type: "action",
    label: "CRM / Webhook",
    desc: "Tag, field, HTTP",
    icon: Sparkles,
  },
  {
    type: "delay",
    label: "Delay",
    desc: "Wait step",
    icon: Clock,
  },
];

export function FlowBuilder({ initialFlow, initialMode }: FlowBuilderProps) {
  const [flowName, setFlowName] = useState(initialFlow.name);
  const [status, setStatus] = useState<"active" | "draft">(initialFlow.status);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(
    initialFlow.nodes as unknown as Node[]
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    initialFlow.edges as unknown as Edge[]
  );
  const [editorMode, setEditorMode] = useState<"simple" | "canvas">(() => {
    if (initialMode) return initialMode;
    return isAdvancedFlow(
      initialFlow.nodes as unknown as Node[],
      initialFlow.edges as unknown as Edge[]
    )
      ? "canvas"
      : "simple";
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [showSimulator, setShowSimulator] = useState(false);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [nodeStats, setNodeStats] = useState<{
    nodeHits: Record<string, number>;
    nodeRates: Record<string, number>;
  }>({ nodeHits: {}, nodeRates: {} });

  useEffect(() => {
    fetch(`/api/flows/${initialFlow.id}/stats`)
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (s) setNodeStats({ nodeHits: s.nodeHits || {}, nodeRates: s.nodeRates || {} });
      })
      .catch(() => {});
  }, [initialFlow.id]);

  const onConnect = useCallback(
    (connection: Connection) => {
      setDirty(true);
      const autoLabel =
        connection.sourceHandle === "true"
          ? "Yes"
          : connection.sourceHandle === "false"
            ? "No"
            : connection.sourceHandle === "variantA"
              ? "A"
              : connection.sourceHandle === "variantB"
                ? "B"
                : undefined;
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            animated: true,
            ...(autoLabel ? { label: autoLabel } : {}),
          },
          eds
        )
      );
    },
    [setEdges]
  );

  const displayNodes = useMemo(() => {
    const set = new Set(highlightedIds);
    // Compute topological step order so Canvas nodes show clear Step 1, Step 2, ... badges
    const stepOrder = new Map<string, number>();
    const visited = new Set<string>();
    const queue: string[] = [];
    nodes.forEach((n) => {
      if (n.type === "trigger") {
        visited.add(n.id);
        queue.push(n.id);
      }
    });
    let step = 1;
    while (queue.length > 0) {
      const curr = queue.shift()!;
      stepOrder.set(curr, step++);
      edges
        .filter((e) => e.source === curr)
        .forEach((e) => {
          if (!visited.has(e.target)) {
            visited.add(e.target);
            queue.push(e.target);
          }
        });
    }
    nodes.forEach((n) => {
      if (!stepOrder.has(n.id)) {
        stepOrder.set(n.id, step++);
      }
    });

    return nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        highlighted: set.has(n.id),
        statsHits: nodeStats.nodeHits[n.id],
        statsRate: nodeStats.nodeRates[n.id],
        stepNumber: stepOrder.get(n.id),
      },
    }));
  }, [nodes, edges, highlightedIds, nodeStats]);

  const displayEdges = useMemo(() => {
    return edges.map((e) => {
      if (e.sourceHandle === "true") {
        return {
          ...e,
          label: e.label || "Yes",
          style: { stroke: "#10b981", strokeWidth: 2 },
          labelStyle: { fill: "#047857", fontWeight: 600, fontSize: 11 },
          labelBgStyle: { fill: "#ecfdf5", stroke: "#a7f3d0", strokeWidth: 1 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
        };
      }
      if (e.sourceHandle === "false") {
        return {
          ...e,
          label: e.label || "No",
          style: { stroke: "#71717a", strokeWidth: 2 },
          labelStyle: { fill: "#3f3f46", fontWeight: 600, fontSize: 11 },
          labelBgStyle: { fill: "#f4f4f5", stroke: "#d4d4d8", strokeWidth: 1 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
        };
      }
      if (e.label) {
        return {
          ...e,
          style: { stroke: "#52525b", strokeWidth: 1.75 },
          labelStyle: { fill: "#27272a", fontWeight: 500, fontSize: 11 },
          labelBgStyle: { fill: "#ffffff", stroke: "#e4e4e7", strokeWidth: 1 },
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
        };
      }
      return e;
    });
  }, [edges]);

  const handleSimpleGraphChange = useCallback(
    (nextNodes: Node[], nextEdges: Edge[]) => {
      setDirty(true);
      setNodes(nextNodes);
      setEdges(nextEdges);
    },
    [setNodes, setEdges]
  );

  const selectedNode = useMemo(() => {
    const found = nodes.find((n) => n.id === selectedNodeId);
    return found as unknown as FlowNode | undefined;
  }, [nodes, selectedNodeId]);

  const handleNodeDataChange = useCallback(
    (nodeId: string, newData: AnyNodeData) => {
      setDirty(true);
      setNodes((nds) =>
        nds.map((n) => (n.id === nodeId ? { ...n, data: newData } : n))
      );
    },
    [setNodes]
  );

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      const source = nodes.find((n) => n.id === nodeId);
      if (!source) return;
      const copyId = `${source.type}-${Math.random().toString(36).slice(2, 7)}`;
      const cloned: Node = {
        ...source,
        id: copyId,
        position: { x: source.position.x + 60, y: source.position.y + 80 },
        data: JSON.parse(JSON.stringify(source.data)),
      };
      setDirty(true);
      setNodes((nds) => [...nds, cloned]);
      setSelectedNodeId(copyId);
    },
    [nodes, setNodes]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      setDirty(true);
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) =>
        eds.filter((e) => e.source !== nodeId && e.target !== nodeId)
      );
      setSelectedNodeId(null);
    },
    [setNodes, setEdges]
  );

  const addNewNode = useCallback(
    (type: FlowNodeType) => {
      const id = `${type}-${crypto.randomUUID().slice(0, 6)}`;
      const maxX = nodes.reduce((m, n) => Math.max(m, n.position.x), 40);
      const position = { x: maxX + 340, y: 140 };

    const defaults: Record<FlowNodeType, AnyNodeData> = {
      trigger: {
        label: "New Trigger",
        triggerType: initialFlow.channel === "tiktok" ? "tt_comment" : "dm_keyword",
        keywords: ["INFO"],
        matchMode: "contains",
      },
      message: {
        label: "Send DM",
        text: "Hey {{first_name}}! Here is what you asked for 👇",
        buttons: [],
      },
      condition: {
        label: "Check Tag",
        field: "tag",
        operator: "has",
        value: "vip",
      },
      ab_split: {
        label: "A/B Test Hook",
        splitPercentA: 50,
        labelA: "Variant A",
        labelB: "Variant B",
      },
      ai_reply: {
        label: "AI Smart Reply",
        systemPrompt:
          "Answer the follower's question concisely and guide them to the link.",
        fallbackText:
          "Hey {{first_name}}! Here's everything you need to get started:",
        ctaLabel: "Open Link",
        ctaUrl: "https://example.com",
      },
      action: {
        label: "Add Tag",
        actionType: "add_tag",
        tag: "engaged",
      },
      delay: {
        label: "Smart Delay",
        duration: 3,
        unit: "seconds",
      },
    };

    const newNode: Node = {
      id,
      type,
      position,
      data: defaults[type],
    };

      setDirty(true);
      setNodes((nds) => [...nds, newNode]);
      setSelectedNodeId(id);
    },
    [initialFlow.channel, nodes, setNodes]
  );

  // Topological Left-to-Right Auto-Layout
  const handleAutoLayout = () => {
    const incomingCount = new Map<string, number>();
    nodes.forEach((n) => incomingCount.set(n.id, 0));
    edges.forEach((e) => {
      incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
    });

    const depth = new Map<string, number>();
    const queue: string[] = [];

    nodes.forEach((n) => {
      if ((incomingCount.get(n.id) ?? 0) === 0 || n.type === "trigger") {
        depth.set(n.id, 0);
        queue.push(n.id);
      }
    });

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currDepth = depth.get(curr) ?? 0;
      edges
        .filter((e) => e.source === curr)
        .forEach((e) => {
          const nextD = currDepth + 1;
          if ((depth.get(e.target) ?? -1) < nextD && nextD < 20) {
            depth.set(e.target, nextD);
            queue.push(e.target);
          }
        });
    }

    const columns = new Map<number, Node[]>();
    nodes.forEach((n) => {
      const col = depth.get(n.id) ?? 0;
      const list = columns.get(col) ?? [];
      list.push(n);
      columns.set(col, list);
    });

    const nextNodes = nodes.map((n) => {
      const col = depth.get(n.id) ?? 0;
      const list = columns.get(col) ?? [];
      const rowIdx = list.findIndex((item) => item.id === n.id);
      return {
        ...n,
        position: {
          x: 60 + col * 360,
          y: 60 + rowIdx * 250,
        },
      };
    });

    setDirty(true);
    setNodes(nextNodes);
  };

  const handleSave = useCallback(
    async (overrideStatus?: "active" | "draft") => {
      setSaving(true);
      try {
        const nextStatus = overrideStatus ?? status;
        const cleanNodes = nodes.map((n) => {
          const rest = { ...(n.data as Record<string, unknown>) };
          delete rest.highlighted;
          delete rest.statsHits;
          delete rest.statsRate;
          delete rest.stepNumber;
          return {
            id: n.id,
            type: n.type,
            position: n.position,
            data: rest,
          };
        });

        const res = await fetch(`/api/flows/${initialFlow.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: flowName,
            status: nextStatus,
            nodes: cleanNodes,
            edges,
          }),
        });
        if (res.ok) {
          setDirty(false);
          setSavedToast(true);
          setTimeout(() => setSavedToast(false), 2000);
        }
      } finally {
        setSaving(false);
      }
    },
    [edges, flowName, initialFlow.id, nodes, status]
  );

  // Cmd+S / Ctrl+S shortcut to save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const toggleStatus = async () => {
    const next = status === "active" ? "draft" : "active";
    setStatus(next);
    await handleSave(next);
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#FAFAFA] overflow-hidden">
      {/* Top Toolbar */}
      <header className="h-14 shrink-0 bg-white border-b border-zinc-200/80 px-4 flex items-center justify-between gap-4 z-10">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Link
            href="/flows"
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition-colors shrink-0"
            title="Back to Automations"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <input
            type="text"
            value={flowName}
            onChange={(e) => {
              setFlowName(e.target.value);
              setDirty(true);
            }}
            className="font-semibold text-zinc-950 text-sm bg-transparent border border-transparent hover:border-zinc-200 focus:border-zinc-950 focus:bg-white rounded-lg px-2 py-1 focus:outline-none w-full max-w-sm"
          />
          <button
            type="button"
            onClick={toggleStatus}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors shrink-0 ${
              status === "active"
                ? "bg-white text-zinc-900 border-zinc-200 hover:bg-zinc-50"
                : "bg-zinc-100 text-zinc-500 border-zinc-200 hover:bg-zinc-200/70"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status === "active" ? "bg-emerald-500" : "bg-zinc-400"
              }`}
            />
            {status === "active" ? "Live" : "Draft"}
          </button>
        </div>

        {/* Center Mode Switcher: Simple vs Canvas */}
        <div className="inline-flex items-center p-0.5 rounded-lg bg-zinc-100 border border-zinc-200/80 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSelectedNodeId(null);
              setEditorMode("simple");
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              editorMode === "simple"
                ? "bg-white text-zinc-950 shadow-2xs"
                : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Simple
          </button>
          <button
            type="button"
            onClick={() => setEditorMode("canvas")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
              editorMode === "canvas"
                ? "bg-white text-zinc-950 shadow-2xs"
                : "text-zinc-500 hover:text-zinc-900"
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
            Canvas
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {editorMode === "canvas" && (
            <button
              type="button"
              onClick={handleAutoLayout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 transition-colors"
              title="Neatly arrange nodes left-to-right"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-zinc-500" />
              Auto-Layout
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSelectedNodeId(null);
              setShowSimulator((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              showSimulator
                ? "bg-zinc-950 text-white border-zinc-950"
                : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {showSimulator ? "Hide Simulator" : "Preview"}
          </button>

          <button
            type="button"
            onClick={() => handleSave()}
            disabled={saving}
            className="relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-medium transition-colors"
          >
            {dirty && !savedToast && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 absolute -top-0.5 -right-0.5 ring-2 ring-white" />
            )}
            {savedToast ? (
              <>
                <Check className="w-3.5 h-3.5" /> Saved
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />{" "}
                {saving ? "Saving…" : "Save"}
              </>
            )}
          </button>
        </div>
      </header>

      {/* Body: Simple Mode OR Canvas Mode + Optional Simulator */}
      <div className="flex-1 flex min-h-0 w-full">
        {editorMode === "simple" ? (
          <SimpleFlowEditor
            channel={initialFlow.channel}
            nodes={nodes}
            edges={edges}
            onGraphChange={handleSimpleGraphChange}
            onSwitchToCanvas={() => setEditorMode("canvas")}
          />
        ) : (
          <>
            {/* Docked Left Step Rail (never overlaps nodes) */}
            <div className="w-44 shrink-0 bg-white border-r border-zinc-200/80 p-2.5 space-y-1 overflow-y-auto">
              <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                Add Step
              </div>
              {PALETTE_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => addNewNode(item.type)}
                    className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-zinc-100 text-left transition-colors group"
                  >
                    <div className="w-7 h-7 rounded-md bg-zinc-100 group-hover:bg-white border border-zinc-200/70 text-zinc-700 flex items-center justify-center shrink-0 transition-colors">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-900 leading-tight">
                        {item.label}
                      </div>
                      <div className="text-[10px] text-zinc-400 leading-tight">
                        {item.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 relative bg-[#FAFAFA]">
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 pointer-events-none hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-white/95 border border-zinc-200 text-[11px] text-zinc-500">
                <span>Click a card to edit</span>
                <span className="text-zinc-300">·</span>
                <span>Drag dots to connect</span>
                <span className="text-zinc-300">·</span>
                <span>⌘S to save</span>
              </div>

              <ReactFlow
                style={{ backgroundColor: "#fafafa" }}
                className="!bg-[#FAFAFA]"
                nodes={displayNodes}
                edges={displayEdges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeDragStop={() => setDirty(true)}
                onNodesDelete={() => setDirty(true)}
                onEdgesDelete={() => setDirty(true)}
                onConnect={onConnect}
                nodeTypes={customNodeTypes}
                onNodeClick={(_, node) => {
                  setShowSimulator(false);
                  setSelectedNodeId(node.id);
                }}
                onPaneClick={() => setSelectedNodeId(null)}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                proOptions={{ hideAttribution: true }}
                deleteKeyCode={["Backspace", "Delete"]}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={1}
                  color="#d4d4d8"
                />
                <Controls className="!bg-white !border-zinc-200 !rounded-lg !shadow-none" />
                <MiniMap
                  className="!bg-white !border-zinc-200 !rounded-lg !shadow-none"
                  nodeColor="#e4e4e7"
                  maskColor="rgba(250, 250, 250, 0.7)"
                  nodeStrokeWidth={2}
                />
              </ReactFlow>
            </div>

            {selectedNode && !showSimulator && (
              <NodeInspector
                node={selectedNode}
                onChange={handleNodeDataChange}
                onDuplicate={handleDuplicateNode}
                onDelete={handleDeleteNode}
                onClose={() => setSelectedNodeId(null)}
              />
            )}
          </>
        )}

        {showSimulator && (
          <InstagramSimulator
            flowId={initialFlow.id}
            compact
            onHighlightNodes={(ids) => {
              setHighlightedIds(ids);
              setTimeout(() => setHighlightedIds([]), 4000);
            }}
            onClose={() => setShowSimulator(false)}
          />
        )}
      </div>
    </div>
  );
}
