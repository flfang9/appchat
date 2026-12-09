"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Workflow,
  Users,
  MessageSquare,
  Smartphone,
  Settings,
  Search,
  Command,
  ArrowRight,
  X,
  BarChart3,
  Brain,
  FolderKanban,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { AppChatLogo } from "./AppChatLogo";
import { InstagramIcon } from "./InstagramIcon";
import {
  ACTIVE_PROJECT_EVENT,
  getActiveProjectId,
  setActiveProjectId,
} from "@/lib/active-project";
import type { ContactRecord, FlowRecord } from "@/lib/types";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard, group: "Workspace" },
  { href: "/flows", label: "Automations", icon: Workflow, group: "Workspace" },
  { href: "/attribution", label: "Attribution", icon: BarChart3, group: "Workspace" },
  { href: "/learning", label: "Learning", icon: Brain, group: "Workspace" },
  { href: "/contacts", label: "Contacts", icon: Users, group: "Audience" },
  { href: "/inbox", label: "Live Chat", icon: MessageSquare, group: "Audience" },
  { href: "/simulator", label: "Simulator", icon: Smartphone, group: "Channels" },
  { href: "/settings", label: "Channels & API", icon: Settings, group: "Channels" },
];

export function AppShell({
  children,
  fullBleed = false,
}: {
  children: React.ReactNode;
  fullBleed?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [igStatus, setIgStatus] = useState<{
    connected: boolean;
    username: string;
    accountCount: number;
  }>({ connected: false, username: "", accountCount: 0 });
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdFlows, setCmdFlows] = useState<FlowRecord[]>([]);
  const [cmdContacts, setCmdContacts] = useState<ContactRecord[]>([]);
  const [projectsList, setProjectsList] = useState<
    { id: string; name: string; mode: "creator" | "app_campaign" }[]
  >([]);
  const [activeProject, setActiveProject] = useState<string>("");
  const [creatingProj, setCreatingProj] = useState(false);
  const [newProjName, setNewProjName] = useState("");
  const [newProjMode, setNewProjMode] = useState<"creator" | "app_campaign">(
    "app_campaign"
  );

  useEffect(() => {
    let cancelled = false;
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        setActiveProject(getActiveProjectId());
        if (Array.isArray(d?.projects)) setProjectsList(d.projects);
      })
      .catch(() => {});
    const onProjChange = () => setActiveProject(getActiveProjectId());
    window.addEventListener(ACTIVE_PROJECT_EVENT, onProjChange);
    return () => {
      cancelled = true;
      window.removeEventListener(ACTIVE_PROJECT_EVENT, onProjChange);
    };
  }, []);

  useEffect(() => {
    Promise.all([
      fetch("/api/settings/instagram").then((r) => (r.ok ? r.json() : null)),
      fetch("/api/settings/accounts").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([d, acc]) => {
        const list = acc?.accounts || [];
        const connectedList = list.filter(
          (a: { status: string }) => a.status === "connected"
        );
        setIgStatus({
          connected: Boolean(d?.connected || connectedList.length > 0),
          username: connectedList[0]?.username || d?.username || "",
          accountCount: connectedList.length || (d?.connected ? 1 : 0),
        });
      })
      .catch(() => {});
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdQuery("");
        setCmdOpen((v) => !v);
      } else if (e.key === "[" && !isTyping && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setCollapsed((v) => !v);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!cmdOpen) return;
    Promise.all([
      fetch("/api/flows").then((r) => (r.ok ? r.json() : [])),
      fetch("/api/contacts").then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([f, c]) => {
        setCmdFlows(f);
        setCmdContacts(c);
      })
      .catch(() => {});
  }, [cmdOpen]);

  const q = cmdQuery.trim().toLowerCase();
  const matchedNav = NAV_ITEMS.filter((i) =>
    i.label.toLowerCase().includes(q)
  );
  const matchedFlows = cmdFlows
    .filter((f) => f.name.toLowerCase().includes(q))
    .slice(0, 5);
  const matchedContacts = cmdContacts
    .filter((c) =>
      `${c.firstName} ${c.lastName} ${c.username}`.toLowerCase().includes(q)
    )
    .slice(0, 4);

  const navigate = (href: string) => {
    setCmdOpen(false);
    router.push(href);
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white text-zinc-950">
      {/* Collapsible Quiet Monochrome Sidebar */}
      <aside
        className={`${
          collapsed ? "w-[60px]" : "w-[228px]"
        } shrink-0 bg-[#FAFAFA] border-r border-zinc-200/80 flex flex-col justify-between h-full select-none transition-[width] duration-150`}
      >
        <div>
          {/* Brand + Collapse Toggle ([) */}
          <div className="h-14 px-3.5 flex items-center justify-between">
            <Link
              href="/"
              className={`flex items-center gap-2.5 min-w-0 ${
                collapsed ? "justify-center w-full" : ""
              }`}
              title="AppChat"
            >
              <AppChatLogo size={24} />
              {!collapsed && (
                <span className="font-semibold text-zinc-950 tracking-[-0.03em] text-[15px] truncate">
                  AppChat
                </span>
              )}
            </Link>
            {!collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/50 transition-colors"
                title="Collapse sidebar ([)"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Project / Campaign Switcher */}
          {!collapsed && (
            <div className="px-2.5 pb-2">
              <div className="flex items-center gap-1">
                <div className="relative flex-1 min-w-0">
                  <FolderKanban className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
                  <select
                    value={activeProject}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActiveProject(val);
                      setActiveProjectId(val);
                    }}
                    title="Filter workspace by Project / Campaign"
                    className="w-full appearance-none rounded-lg border border-zinc-200/80 bg-white pl-7 pr-2 py-1.5 text-[12px] font-medium text-zinc-800 focus:border-zinc-900 focus:outline-none truncate"
                  >
                    <option value="">All Projects</option>
                    {projectsList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.mode === "creator" ? "Creator" : "App"})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setCreatingProj((v) => !v)}
                  title="New Project / Campaign"
                  className="p-1.5 rounded-lg border border-zinc-200/80 bg-white text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {creatingProj && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newProjName.trim()) return;
                    const res = await fetch("/api/projects", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        name: newProjName.trim(),
                        mode: newProjMode,
                      }),
                    });
                    if (res.ok) {
                      const created = await res.json();
                      setProjectsList((prev) => [created, ...prev]);
                      setActiveProject(created.id);
                      setActiveProjectId(created.id);
                      setNewProjName("");
                      setCreatingProj(false);
                    }
                  }}
                  className="mt-2 space-y-1.5 rounded-lg border border-zinc-200 bg-white p-2 shadow-xs"
                >
                  <input
                    value={newProjName}
                    onChange={(e) => setNewProjName(e.target.value)}
                    placeholder="Project name..."
                    className="w-full rounded border border-zinc-200 px-2 py-1 text-xs focus:border-zinc-900 focus:outline-none"
                    autoFocus
                  />
                  <select
                    value={newProjMode}
                    onChange={(e) =>
                      setNewProjMode(
                        e.target.value === "creator" ? "creator" : "app_campaign"
                      )
                    }
                    className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px]"
                  >
                    <option value="creator">Creator Distribution (Links/CTR)</option>
                    <option value="app_campaign">App Campaign (Fleet → MRR)</option>
                  </select>
                  <div className="flex justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setCreatingProj(false)}
                      className="px-2 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-zinc-800"
                    >
                      Create
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Search Trigger */}
          <div className="px-2.5 pb-2">
            {collapsed ? (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="w-full flex items-center justify-center p-2 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/50 transition-colors"
                title="Expand sidebar ([)"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCmdQuery("");
                  setCmdOpen(true);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white hover:bg-zinc-50 border border-zinc-200/80 text-[12px] text-zinc-500 shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-zinc-400" />
                  Search…
                </span>
                <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100 text-[10px] font-medium text-zinc-500">
                  <Command className="w-2.5 h-2.5" />K
                </kbd>
              </button>
            )}
          </div>

          {/* Navigation with Floating White Active Pill */}
          <nav className="px-2.5 py-1 space-y-4">
            {(["Workspace", "Audience", "Channels"] as const).map((group) => (
              <div key={group} className="space-y-0.5">
                {!collapsed && (
                  <div className="px-2.5 pb-1 text-[10px] font-medium text-zinc-400">
                    {group}
                  </div>
                )}
                {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.href === "/"
                      ? pathname === "/"
                      : pathname.startsWith(item.href);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      className={`flex items-center ${
                        collapsed ? "justify-center px-0 py-2" : "gap-2.5 px-2.5 py-1.5"
                      } rounded-lg text-[13px] transition-all ${
                        isActive
                          ? "bg-white text-zinc-950 font-medium border border-zinc-200/90 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                          : "text-zinc-600 hover:bg-zinc-200/40 hover:text-zinc-950 border border-transparent"
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-zinc-950" : "text-zinc-400"
                        }`}
                      />
                      {!collapsed && item.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Connected Channels Footer */}
        <div className="p-2.5 border-t border-zinc-200/70">
          <Link
            href="/settings"
            title={
              igStatus.connected
                ? igStatus.username || "Instagram Live"
                : "Connect Instagram"
            }
            className={`flex items-center ${
              collapsed ? "justify-center p-2" : "gap-2.5 px-2.5 py-2"
            } rounded-lg bg-white hover:bg-zinc-50 border border-zinc-200/80 transition-colors group`}
          >
            <div className="relative w-6 h-6 rounded-md bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0">
              <InstagramIcon className="w-3.5 h-3.5" />
              <span
                className={`w-2 h-2 rounded-full ring-2 ring-white absolute -top-0.5 -right-0.5 ${
                  igStatus.connected ? "bg-emerald-500" : "bg-zinc-300"
                }`}
              />
            </div>
            {!collapsed && (
              <>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-zinc-900 truncate">
                    {igStatus.connected
                      ? igStatus.accountCount > 1
                        ? `${igStatus.accountCount} IG Accounts`
                        : igStatus.username || "Instagram Live"
                      : "Connect Instagram"}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {igStatus.connected ? "Live" : "Simulator"}
                  </div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-zinc-300 group-hover:text-zinc-600 transition-colors shrink-0" />
              </>
            )}
          </Link>
        </div>
      </aside>

      {/* Pure White Main Workspace */}
      <main
        className={`flex-1 min-w-0 h-full bg-white ${
          fullBleed ? "overflow-hidden" : "overflow-y-auto px-8 py-8 lg:px-12"
        }`}
      >
        {children}
      </main>

      {/* Command Palette (Cmd+K) */}
      {cmdOpen && (
        <div
          onClick={() => setCmdOpen(false)}
          className="fixed inset-0 z-50 bg-zinc-950/25 backdrop-blur-[2px] flex items-start justify-center pt-[14vh] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl bg-white border border-zinc-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-zinc-100">
              <Search className="w-4 h-4 text-zinc-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Jump to flows, contacts, or pages…"
                className="flex-1 text-sm bg-transparent focus:outline-none text-zinc-950 placeholder:text-zinc-400"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="p-1 rounded-md text-zinc-400 hover:bg-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-1.5 space-y-2">
              {matchedNav.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Navigation
                  </div>
                  {matchedNav.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.href}
                        type="button"
                        onClick={() => navigate(item.href)}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-3.5 h-3.5 text-zinc-400" />
                          {item.label}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-zinc-300" />
                      </button>
                    );
                  })}
                </div>
              )}

              {matchedFlows.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Automations
                  </div>
                  {matchedFlows.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => navigate(`/flows/${f.id}`)}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition-colors"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Workflow className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span className="truncate">{f.name}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            f.status === "active"
                              ? "bg-emerald-500"
                              : "bg-zinc-300"
                          }`}
                        />
                        {f.status === "active" ? "Live" : "Draft"}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {matchedContacts.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    Contacts
                  </div>
                  {matchedContacts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => navigate(`/inbox?contact=${c.id}`)}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 transition-colors"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span className="w-5 h-5 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-700 text-[10px] font-semibold flex items-center justify-center shrink-0">
                          {c.firstName[0]}
                        </span>
                        <span className="truncate">
                          {c.firstName} {c.lastName}
                        </span>
                        <span className="text-zinc-400">{c.username}</span>
                      </span>
                      <span className="text-[11px] text-zinc-400">Chat →</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
