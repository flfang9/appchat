"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Search,
  Plus,
  Tag,
  MessageSquare,
  X,
  Trash2,
} from "lucide-react";
import { InstagramIcon } from "@/components/InstagramIcon";
import { TikTokIcon } from "@/components/TikTokIcon";
import { AppShell } from "@/components/AppShell";
import { formatRelativeTime, getInitials } from "@/lib/format";
import type { ContactRecord } from "@/lib/types";

export default function ContactsPage() {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [selected, setSelected] = useState<ContactRecord | null>(null);
  const [newTag, setNewTag] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [fieldVal, setFieldVal] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [newContact, setNewContact] = useState({
    firstName: "",
    lastName: "",
    username: "",
  });

  const loadContacts = () => {
    fetch("/api/contacts")
      .then((r) => r.json())
      .then((list: ContactRecord[]) => {
        setContacts(list);
        if (selected) {
          const refreshed = list.find((c) => c.id === selected.id);
          if (refreshed) setSelected(refreshed);
        }
      });
  };

  useEffect(() => {
    loadContacts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allTags = Array.from(new Set(contacts.flatMap((c) => c.tags))).sort();

  const filtered = contacts.filter((c) => {
    const matchesQuery =
      `${c.firstName} ${c.lastName} ${c.username}`
        .toLowerCase()
        .includes(query.toLowerCase());
    const matchesTag = tagFilter === "all" || c.tags.includes(tagFilter);
    return matchesQuery && matchesTag;
  });

  const patchSelected = async (patch: Partial<ContactRecord>) => {
    if (!selected) return;
    const res = await fetch(`/api/contacts/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const updated: ContactRecord = await res.json();
    const merged = { ...selected, ...updated };
    setSelected(merged);
    setContacts((prev) =>
      prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
    );
  };

  const addTagToSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !newTag.trim()) return;
    const clean = newTag.trim().toLowerCase().replace(/^#/, "");
    const nextTags = Array.from(new Set([...selected.tags, clean]));
    setNewTag("");
    await patchSelected({ tags: nextTags });
  };

  const removeTagFromSelected = async (tag: string) => {
    if (!selected) return;
    await patchSelected({ tags: selected.tags.filter((t) => t !== tag) });
  };

  const addCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !fieldKey.trim()) return;
    const nextFields = {
      ...selected.customFields,
      [fieldKey.trim()]: fieldVal.trim(),
    };
    setFieldKey("");
    setFieldVal("");
    await patchSelected({ customFields: nextFields });
  };

  const removeCustomField = async (key: string) => {
    if (!selected) return;
    const nextFields = { ...selected.customFields };
    delete nextFields[key];
    await patchSelected({ customFields: nextFields });
  };

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContact.firstName.trim()) return;
    await fetch("/api/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newContact),
    });
    setNewContact({ firstName: "", lastName: "", username: "" });
    setShowAddModal(false);
    loadContacts();
  };

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-zinc-200/80">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950">
              Contacts
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              Subscribers, tags, and custom fields captured across channels.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Contact
          </button>
        </div>

        {/* Search & Tag Filter */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or @handle…"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setTagFilter("all")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                tagFilter === "all"
                  ? "bg-zinc-950 text-white"
                  : "bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              All ({contacts.length})
            </button>
            {allTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(tag)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tagFilter === tag
                    ? "bg-zinc-950 text-white"
                    : "bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                #{tag}
              </button>
            ))}
          </div>
        </div>

        {/* Table + Drawer */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div
            className={`${
              selected ? "lg:col-span-8" : "lg:col-span-12"
            } rounded-2xl bg-white border border-slate-200/90 shadow-2xs overflow-hidden`}
          >
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Tags</th>
                  <th className="py-3 px-4 text-right">Messages</th>
                  <th className="py-3 px-4 text-right">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelected(c)}
                    className={`cursor-pointer transition-colors ${
                      selected?.id === c.id
                        ? "bg-zinc-100/80"
                        : "hover:bg-zinc-50"
                    }`}
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-zinc-100 border border-zinc-200/90 text-zinc-700 font-semibold text-[11px] flex items-center justify-center shrink-0">
                          {getInitials(c.firstName, c.lastName, c.username)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-950 truncate">
                            {c.firstName} {c.lastName}
                          </div>
                          <div className="text-xs text-zinc-500 flex items-center gap-1">
                            {c.channel === "tiktok" ? (
                              <TikTokIcon className="w-3 h-3 text-zinc-600" />
                            ) : (
                              <InstagramIcon className="w-3 h-3 text-zinc-500" />
                            )}
                            {c.username}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1">
                        {c.tags.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 text-[11px] font-medium"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium text-zinc-700 text-right tabular-nums">
                      {c.messageCount ?? 0}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-zinc-500 text-right tabular-nums">
                      {formatRelativeTime(c.lastActiveAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Detail Panel */}
          {selected && (
            <div className="lg:col-span-4 rounded-2xl bg-white border border-slate-200/90 p-5 space-y-5 shadow-sm">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-800 font-semibold text-xs flex items-center justify-center">
                    {getInitials(selected.firstName, selected.lastName, selected.username)}
                  </div>
                  <div>
                    <div className="font-bold text-slate-900">
                      {selected.firstName} {selected.lastName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {selected.username}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setSelected(null)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <Link
                href={`/inbox?contact=${selected.id}`}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Open Live Chat
              </Link>

              {/* Tags */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-indigo-500" />
                  Contact Tags
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selected.tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => removeTagFromSelected(t)}
                        className="hover:text-rose-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <form onSubmit={addTagToSelected} className="flex gap-1.5">
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Add tag (e.g. vip)…"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold"
                  >
                    Add
                  </button>
                </form>
              </div>

              {/* Custom Fields */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100">
                <div className="text-xs font-bold text-slate-700">
                  Custom Fields
                </div>
                {Object.keys(selected.customFields).length === 0 ? (
                  <div className="text-xs text-slate-400">
                    No custom fields set yet.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {Object.entries(selected.customFields).map(([k, v]) => (
                      <div
                        key={k}
                        className="flex items-center justify-between gap-2 text-xs bg-slate-50 rounded-xl px-3 py-2"
                      >
                        <span className="font-mono text-slate-500 truncate">
                          {k}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-semibold text-slate-900">
                            {v}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeCustomField(k)}
                            className="text-slate-300 hover:text-rose-500"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <form onSubmit={addCustomField} className="grid grid-cols-2 gap-1.5 pt-1">
                  <input
                    type="text"
                    value={fieldKey}
                    onChange={(e) => setFieldKey(e.target.value)}
                    placeholder="key (e.g. plan)"
                    className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={fieldVal}
                    onChange={(e) => setFieldVal(e.target.value)}
                    placeholder="value (e.g. pro)"
                    className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="col-span-2 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
                  >
                    + Set Custom Field
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>

        {/* Add Contact Modal */}
        {showAddModal && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
            <form
              onSubmit={handleCreateContact}
              className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-slate-900">New Test Contact</h2>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    First Name
                  </label>
                  <input
                    required
                    type="text"
                    value={newContact.firstName}
                    onChange={(e) =>
                      setNewContact({ ...newContact, firstName: e.target.value })
                    }
                    placeholder="Jordan"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={newContact.lastName}
                    onChange={(e) =>
                      setNewContact({ ...newContact, lastName: e.target.value })
                    }
                    placeholder="Lee"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Handle
                </label>
                <input
                  required
                  type="text"
                  value={newContact.username}
                  onChange={(e) =>
                    setNewContact({ ...newContact, username: e.target.value })
                  }
                  placeholder="@jordan.creates"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-medium"
                >
                  Create Contact
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
