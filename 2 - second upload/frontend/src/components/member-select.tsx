"use client";

import Link from "next/link";
import { createContext, useContext, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { UsersRound, X } from "lucide-react";
import { addToGroup, createGroupWithMembers } from "@backend/actions/groups";
import type { GroupResult } from "@backend/types";
import { buttonCls, cn, inputCls } from "./ui";

/* Ticking members on the Members list, and adding the ticked ones to a group. */

interface Selection {
  selected: ReadonlySet<number>;
  /** The members shown on this page, for the "select all on this page" box. */
  pageIds: number[];
  /** Every member the current search/filter matches (null when there are too many to offer "select all"). */
  allIds: number[] | null;
  toggle: (id: number) => void;
  setMany: (ids: number[], on: boolean) => void;
  clear: () => void;
}

const Ctx = createContext<Selection | null>(null);

function useSelection(): Selection {
  const c = useContext(Ctx);
  if (!c) throw new Error("Selection parts must be inside <SelectionProvider>.");
  return c;
}

export function SelectionProvider({
  pageIds,
  allIds,
  children,
}: {
  pageIds: number[];
  allIds: number[] | null;
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const value: Selection = {
    selected,
    pageIds,
    allIds,
    toggle: (id) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    setMany: (ids, on) =>
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of ids) {
          if (on) next.add(id);
          else next.delete(id);
        }
        return next;
      }),
    clear: () => setSelected(new Set()),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The tick-box at the start of a member row. */
export function SelectBox({ id, name }: { id: number; name: string }) {
  const { selected, toggle } = useSelection();
  return (
    <label className="-ml-2 grid size-10 shrink-0 cursor-pointer place-items-center">
      <input
        type="checkbox"
        checked={selected.has(id)}
        onChange={() => toggle(id)}
        aria-label={`Select ${name}`}
        className="size-[18px] cursor-pointer accent-brand"
      />
    </label>
  );
}

/** "Select all on this page", above the list. */
export function SelectHeader() {
  const { selected, pageIds, setMany } = useSelection();
  const onPage = pageIds.reduce((n, id) => n + (selected.has(id) ? 1 : 0), 0);
  const all = pageIds.length > 0 && onPage === pageIds.length;
  return (
    <div className="border-b border-border px-4 py-0.5 sm:px-5">
      <label className="flex w-fit cursor-pointer items-center text-sm font-medium text-muted">
        <span className="-ml-2 grid size-10 shrink-0 place-items-center">
          <input
            type="checkbox"
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = onPage > 0 && !all;
            }}
            onChange={(e) => setMany(pageIds, e.target.checked)}
            className="size-[18px] cursor-pointer accent-brand"
          />
        </span>
        <span className="ml-3">Select all on this page</span>
      </label>
    </div>
  );
}

type Group = { id: number; name: string };

/** Appears once someone is ticked: choose a group (or start a new one) and add everyone ticked. */
export function BulkBar({ groups }: { groups: Group[] }) {
  const { selected, allIds, setMany, clear } = useSelection();
  const [target, setTarget] = useState(""); // "" = not chosen yet, "new", or a group id
  const [name, setName] = useState("");
  const [result, setResult] = useState<GroupResult | null>(null);
  const [pending, start] = useTransition();

  const count = selected.size;
  const chosen = groups.length === 0 ? "new" : target === "new" || groups.some((g) => String(g.id) === target) ? target : "";
  const ready = chosen === "new" ? name.trim().length >= 2 : chosen !== "";

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || pending || count === 0) return;
    const ids = [...selected];
    setResult(null);
    start(async () => {
      const res = chosen === "new" ? await createGroupWithMembers(name, ids) : await addToGroup(Number(chosen), ids);
      setResult(res);
      if (res.ok) {
        clear();
        if (chosen === "new") {
          setName("");
          if (res.groupId) setTarget(String(res.groupId));
        }
      }
    });
  }

  // A success note only stays while nothing is ticked; an error stays so the staff can fix it and try again.
  const note = result && (!result.ok || count === 0) ? result : null;
  if (count === 0 && !note) return null;

  return (
    // Held above the bottom edge on phones, so it never sits under something floating over the corner of the page
    // (for example Netlify's small badge).
    <div className="sticky bottom-20 z-20 mt-4 lg:bottom-4">
      <div className="rounded-2xl border border-border bg-surface p-3 shadow-xl sm:p-4">
        {note && (
          <div
            role={note.ok ? "status" : "alert"}
            className={cn(
              "flex items-start justify-between gap-3 rounded-xl px-3 py-2 text-sm",
              note.ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
              count > 0 && "mb-3",
            )}
          >
            <span className="min-w-0">
              {note.ok ? note.message : note.error}{" "}
              {note.ok && note.groupId ? (
                <Link href={`/staff/groups/${note.groupId}`} className="font-semibold underline">
                  Open group
                </Link>
              ) : null}
            </span>
            <button type="button" aria-label="Dismiss" onClick={() => setResult(null)} className="shrink-0 rounded-md p-0.5 hover:bg-black/10">
              <X className="size-4" />
            </button>
          </div>
        )}

        {count > 0 && (
          <form onSubmit={submit} className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <strong className="tabular">{count} selected</strong>
              {allIds && allIds.length > count && (
                <button type="button" onClick={() => setMany(allIds, true)} className="font-medium text-brand hover:underline">
                  Select all {allIds.length}
                </button>
              )}
              <button type="button" onClick={clear} className="text-muted hover:text-text hover:underline">
                Clear
              </button>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {groups.length > 0 && (
                <select
                  aria-label="Group to add them to"
                  value={chosen}
                  onChange={(e) => setTarget(e.target.value)}
                  className="h-11 min-w-0 rounded-xl border border-border bg-surface px-3 text-base outline-none focus:border-brand sm:flex-1 sm:text-[15px]"
                >
                  <option value="">Choose a group…</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                  <option value="new">＋ New group…</option>
                </select>
              )}
              {chosen === "new" && (
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="Name of the new group"
                  aria-label="Name of the new group"
                  autoFocus={groups.length > 0}
                  className={cn(inputCls, "h-11 min-w-0 sm:flex-1")}
                />
              )}
              <button type="submit" disabled={!ready || pending} className={buttonCls("primary", "md")}>
                <UsersRound className="size-5" />
                {pending ? "Adding…" : chosen === "new" ? "Create group" : "Add to group"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
