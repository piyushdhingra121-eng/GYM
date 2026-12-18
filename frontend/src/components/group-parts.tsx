"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { Check, CircleCheck, Copy, ExternalLink, LoaderCircle, MessageCircle, Search, UserMinus, UserRoundPlus } from "lucide-react";
import { addToGroup, removeFromGroup, sendGroupLink, setGroupInvited, setGroupJoined } from "@backend/actions/groups";
import { inviteText, isInviteLink } from "@backend/group-text";
import { searchMembers } from "@backend/member-search";
import { WHATSAPP_GROUP_TEMPLATE_TEXT, fillTemplate, whatsappGroupValues } from "@backend/message-vars";
import { normalizePhone, prettyPhone, waLink } from "@backend/phone";
import type { LinkSendResult } from "@backend/types";
import { DialogButton, useDialog } from "./client";
import { Avatar, Badge, Card, CardHeader, EmptyState, buttonCls, cn, inputCls } from "./ui";

/* The interactive part of a group's page: sending the WhatsApp invite link and the member list. */

export interface GroupMemberRow {
  id: number;
  name: string;
  memberNo: string;
  photoV: number;
  phone: string | null;
  whatsapp: string | null;
  /** When the link counts as sent, as a short date ("11 Dec"); null = not sent yet. */
  sent: string | null;
  /** Who sent it: the website itself ("auto") or the staff in WhatsApp ("manual"). */
  via: "auto" | "manual" | null;
  /** "sending" while the website is sending it; "failed" after a try that didn't go through. */
  state: "sending" | "failed" | null;
  /** Why the last try failed. */
  error: string | null;
  joined: string | null;
}

export interface Candidate {
  id: number;
  name: string;
  memberNo: string;
  photoV: number;
  phone: string | null;
}

/** How the link can be sent: by the website itself (a connected messaging account), or by the staff, in WhatsApp. */
export interface SendSetup {
  mode: "auto" | "manual";
  /** auto: what is connected, such as "Twilio WhatsApp". */
  label: string;
  /** auto: which of a member's numbers is used. Sending by hand always uses WhatsApp. */
  channel: "sms" | "whatsapp";
  /** auto, WhatsApp: the approved template is sent, so the group's own message wording isn't used. */
  template: boolean;
  /** manual: why the website can't send by itself (shown to owners and managers only). */
  problem: string | null;
  /** manual: everything is set up except the WhatsApp group-invite template. */
  needsTemplate: boolean;
  /** Owners and managers may send to many people at once. */
  canBulk: boolean;
}

/** Works on plain http too (phones on the same Wi-Fi), where the modern clipboard is switched off. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the old way */
  }
  try {
    const box = document.createElement("textarea");
    box.value = text;
    box.setAttribute("readonly", "");
    box.style.position = "fixed";
    box.style.opacity = "0";
    document.body.appendChild(box);
    box.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(box);
    return ok;
  } catch {
    return false;
  }
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** How many people one request asks the server to send to (it stops early if the host is slow, and the page asks again). */
const CHUNK = 12;

type Patch = { ids: number[]; sent?: boolean; sending?: boolean; joined?: boolean; remove?: boolean };

/** What the list looks like straight after a tap, before the server has answered. */
function applyPatch(rows: GroupMemberRow[], p: Patch): GroupMemberRow[] {
  const hit = new Set(p.ids);
  if (p.remove) return rows.filter((r) => !hit.has(r.id));
  return rows.map((r) => {
    if (!hit.has(r.id)) return r;
    let next = r;
    if (p.sent !== undefined) {
      next = { ...next, sent: p.sent ? (next.sent ?? "just now") : null, via: p.sent ? "manual" : null, state: null, error: null };
    }
    if (p.sending) next = { ...next, state: "sending", error: null };
    if (p.joined !== undefined) next = { ...next, joined: p.joined ? (next.joined ?? "just now") : null };
    return next;
  });
}

function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      onClick={async () => setDone(await copyText(text))}
      className={buttonCls("secondary", "md", className)}
    >
      {done ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
      {done ? "Copied" : label}
    </button>
  );
}

/* ---------- adding members from inside the group ---------- */

function AddMembersBody({ groupId, cc, candidates }: { groupId: number; cc: string; candidates: Candidate[] }) {
  const dlg = useDialog();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const t = text.trim();
  // Best match first, however the name, number or ID was typed (see backend/src/member-search.ts).
  const matches = t
    ? searchMembers(candidates, t, (c) => ({ name: c.name, member_no: c.memberNo, phone: c.phone }), { cc }).items
    : candidates;
  const shown = matches.slice(0, 100);
  const allPicked = matches.length > 0 && matches.every((c) => picked.has(c.id));

  function toggle(id: number) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  function togglePage(on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const c of matches) {
        if (on) next.add(c.id);
        else next.delete(c.id);
      }
      return next;
    });
  }

  function submit() {
    if (picked.size === 0 || pending) return;
    setError("");
    start(async () => {
      const res = await addToGroup(groupId, [...picked]);
      if (res.ok) dlg?.close();
      else setError(res.error ?? "Could not add them. Try again.");
    });
  }

  if (candidates.length === 0) {
    return <p className="text-sm text-muted">Everyone is already in this group.</p>;
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search by name, phone or member ID"
          aria-label="Search members"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={cn(inputCls, "pl-9")}
        />
      </div>

      <label className="flex w-fit cursor-pointer items-center gap-3 text-sm font-medium text-muted">
        <input
          type="checkbox"
          checked={allPicked}
          disabled={matches.length === 0}
          onChange={(e) => togglePage(e.target.checked)}
          className="size-[18px] cursor-pointer accent-brand"
        />
        Select all {matches.length} {t ? "found" : "who aren’t in the group yet"}
      </label>

      <ul className="max-h-[45dvh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
        {shown.length === 0 && <li className="px-3 py-3 text-sm text-muted">No member found.</li>}
        {shown.map((c) => (
          <li key={c.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-surface-2">
              <input
                type="checkbox"
                checked={picked.has(c.id)}
                onChange={() => toggle(c.id)}
                className="size-[18px] shrink-0 cursor-pointer accent-brand"
              />
              <Avatar id={c.id} name={c.name} photoV={c.photoV} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="block truncate text-sm text-muted">
                  {prettyPhone(c.phone, cc)} · {c.memberNo}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {matches.length > shown.length && (
        <p className="text-xs text-muted">Showing the first {shown.length} of {matches.length}. Search to narrow the list down.</p>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end pt-1">
        <button type="button" onClick={submit} disabled={picked.size === 0 || pending} className={buttonCls("primary", "md")}>
          {pending ? "Adding…" : picked.size > 0 ? `Add ${picked.size} ${picked.size === 1 ? "member" : "members"}` : "Add members"}
        </button>
      </div>
    </div>
  );
}

function AddMembers({ groupId, cc, candidates }: { groupId: number; cc: string; candidates: Candidate[] }) {
  return (
    <DialogButton
      variant="primary"
      label={
        <>
          <UserRoundPlus className="size-5" /> Add members
        </>
      }
      title="Add members"
    >
      <AddMembersBody groupId={groupId} cc={cc} candidates={candidates} />
    </DialogButton>
  );
}

/* ---------- the panel ---------- */

/** Same height and shape for "Send link", "Sending…" and "Sent", so the row doesn't jump when it changes. */
const PILL = "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold";
const SEND_BTN = cn(
  PILL,
  "bg-[#25d366] text-white transition hover:bg-[#1fb857] active:scale-[.98] disabled:pointer-events-none disabled:opacity-60",
);
/** A small underlined action next to a status. The padding makes the tap area bigger without moving anything. */
const TEXT_BTN = "-mx-1.5 -my-2 px-1.5 py-2 text-xs text-muted underline hover:text-text disabled:pointer-events-none disabled:opacity-50";

/** A run that sends the link to many people, one round of a few at a time. */
type Bulk =
  | { phase: "idle" }
  | { phase: "confirm"; ids: number[] }
  | { phase: "running"; total: number; handled: number }
  | { phase: "done"; ok: boolean; text: string };

export function GroupPanel({
  group,
  clubName,
  cc,
  rows,
  candidates,
  send,
  setupButton,
}: {
  group: { id: number; name: string; link: string | null; inviteMessage: string | null };
  clubName: string;
  cc: string;
  rows: GroupMemberRow[];
  candidates: Candidate[];
  send: SendSetup;
  /** Opens the edit form, so the invite link can be pasted (made on the server, because it carries the save action). */
  setupButton: ReactNode;
}) {
  const [view, apply] = useOptimistic(rows, applyPatch);
  const [, start] = useTransition();
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [bulk, setBulk] = useState<Bulk>({ phase: "idle" });
  const alive = useRef(true);
  const stopped = useRef(false);
  const latestRows = useRef(rows);
  const rowsWaiters = useRef<(() => void)[]>([]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false; // leaving the page ends a run for many people after the round that is already on its way
    };
  }, []);

  // The server sends the saved list again after every action. Remember the latest one, and tell anyone waiting for it.
  useEffect(() => {
    latestRows.current = rows;
    const waiting = rowsWaiters.current;
    rowsWaiters.current = [];
    waiting.forEach((wake) => wake());
  }, [rows]);

  /**
   * Waits until the page shows the list the server saved after an action (or a moment, if the page is slow). Without this
   * the next round would start before the page has drawn the last one, and the page would draw them all at the end.
   */
  function pageCaughtUp(listBefore: GroupMemberRow[]): Promise<void> {
    if (latestRows.current !== listBefore) return Promise.resolve();
    return new Promise((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        rowsWaiters.current = rowsWaiters.current.filter((w) => w !== wake);
        resolve();
      };
      const timer = setTimeout(wake, 2500);
      rowsWaiters.current.push(wake);
    });
  }

  const auto = send.mode === "auto";
  const link = group.link && isInviteLink(group.link) ? group.link : null;
  const running = bulk.phase === "running";
  // The number the website sends to is the one the member's WhatsApp/phone choice says; by hand it is always WhatsApp.
  const sendsToWhatsApp = !auto || send.channel === "whatsapp";
  const numberFor = (r: GroupMemberRow) => (sendsToWhatsApp ? r.whatsapp || r.phone : r.phone || r.whatsapp);
  const canSend = (r: GroupMemberRow) => normalizePhone(numberFor(r), cc) !== null;
  const textFor = (r: GroupMemberRow) =>
    link && auto && send.template
      ? fillTemplate(WHATSAPP_GROUP_TEMPLATE_TEXT, whatsappGroupValues(firstName(r.name), group.name, clubName, link))
      : link
        ? inviteText({ name: group.name, wa_link: link, invite_message: group.inviteMessage }, r.name, clubName)
        : "";
  /** The WhatsApp chat for sending by hand, with the message typed in. */
  const waFor = (r: GroupMemberRow) => (link ? waLink(r.whatsapp || r.phone, textFor(r), cc) : null);

  const total = view.length;
  const sentN = view.filter((r) => r.sent).length;
  const joinedN = view.filter((r) => r.joined).length;
  const todo = view.filter((r) => !r.sent && !r.joined && r.state !== "sending" && canSend(r));
  const fresh = todo.filter((r) => r.state !== "failed");
  const failedRows = todo.filter((r) => r.state === "failed");
  const next = todo[0];
  const noNumber = view.filter((r) => !r.sent && !r.joined && !canSend(r)).length;
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : "0%");

  /** Shows the change at once, then asks the server to save it (the list is replaced by the saved one when it answers). */
  function run(patch: Patch, save: () => Promise<unknown>) {
    start(async () => {
      apply(patch);
      await save();
    });
  }

  function markSent(r: GroupMemberRow) {
    run({ ids: [r.id], sent: true }, () => setGroupInvited(group.id, [r.id], true));
  }

  /** Words for a run the server turned down (the messaging account changed, the group was deleted, …). */
  function whyNot(res: LinkSendResult): string {
    switch (res.state) {
      case "no_group":
        return "This group no longer exists. Go back to the Groups page.";
      case "no_link":
        return "This group has no WhatsApp invite link yet. Add it first.";
      case "not_ready":
        return send.canBulk
          ? `The website can’t send the link right now. ${res.problem ?? ""}`.trim()
          : "The website can’t send the link right now. Ask the owner or a manager.";
      case "denied":
        return res.problem ?? "You can’t do that.";
      default:
        return res.error ?? "Something went wrong. Try again.";
    }
  }

  /** The website sends the link to one person. The row shows "Sending…", then "Sent" (or why it didn't work). */
  function sendTo(r: GroupMemberRow, again = false) {
    setNote(null);
    start(async () => {
      apply({ ids: [r.id], sending: true });
      try {
        const res = await sendGroupLink(group.id, [r.id], again);
        if (res.state !== "ok") setNote({ ok: false, text: whyNot(res) });
        else if (res.error) setNote({ ok: false, text: `Couldn’t send to ${r.name}: ${res.error}` });
        else if (res.sent + res.failed === 0) {
          setNote({ ok: false, text: `Nothing was sent to ${r.name}: they already have the link, have joined, or have no usable number.` });
        }
        // A rejected number shows on the row itself, with the reason.
      } catch {
        setNote({ ok: false, text: "Couldn’t reach the website. Check your connection and try again." });
      }
    });
  }

  /** Sends the link to many people, a round at a time, and keeps the page's count moving. */
  async function sendMany(ids: number[]) {
    if (running || ids.length === 0) return;
    setNote(null);
    stopped.current = false;
    const everyone = ids.length;
    const queue = [...ids];
    let sent = 0;
    let failed = 0;
    let handled = 0;
    let skipped = 0;
    let why = "";
    setBulk({ phase: "running", total: everyone, handled });

    while (queue.length > 0 && !stopped.current && alive.current) {
      const part = queue.splice(0, CHUNK);
      const listBefore = latestRows.current;
      let res: LinkSendResult;
      try {
        res = await sendGroupLink(group.id, part, false);
      } catch {
        queue.unshift(...part);
        why = "Lost the connection to the website, so some people may have the link already. Check the list.";
        break;
      }
      if (res.state !== "ok") {
        queue.unshift(...part);
        why = whyNot(res);
        break;
      }
      sent += res.sent;
      failed += res.failed;
      skipped += res.skipped;
      handled += res.sent + res.failed + res.skipped;
      queue.unshift(...res.untried);
      if (res.error) {
        why = res.error;
        break;
      }
      if (res.untried.length === part.length) {
        why = "The website is too slow to send right now. Try again in a minute.";
        break;
      }
      if (alive.current) setBulk({ phase: "running", total: everyone, handled });
      await pageCaughtUp(listBefore); // the names and the count above move round by round
    }
    if (!alive.current) return;

    const left = queue.length;
    const bits = [`Sent to ${people(sent)}.`];
    if (failed) bits.push(`${failed} couldn’t be sent (their rows show why).`);
    if (skipped) bits.push(`${skipped} left out: already sent, joined or no usable number.`);
    if (stopped.current && !why) why = "You stopped it.";
    if (why) bits.push(`Stopped: ${why.replace(/[\s.]+$/, "")}.${left ? ` ${left} not tried yet.` : ""}`);
    setBulk({ phase: "done", ok: !why && failed === 0, text: bits.join(" ") });
  }

  function sendNextByHand() {
    if (!next) return;
    const url = waFor(next);
    if (!url) return;
    // Must open straight from the tap, or the browser treats it as an unwanted pop-up.
    const tab = window.open(url, "_blank");
    if (!tab) {
      setNote({ ok: false, text: "Your browser blocked the WhatsApp tab. Allow pop-ups for this site, then tap again." });
      return;
    }
    try {
      tab.opener = null;
    } catch {
      /* already on another site: nothing to detach */
    }
    setNote(null);
    markSent(next);
  }

  async function copyNumbers() {
    const text = view.map((r) => `${r.name}\t${prettyPhone(r.whatsapp || r.phone, cc)}`).join("\n");
    const ok = await copyText(text);
    setNote(
      ok
        ? { ok: true, text: "Copied the names and numbers. Paste them anywhere, for example into a note." }
        : { ok: false, text: "Couldn’t copy. Try again." },
    );
  }

  const list = query.trim()
    ? searchMembers(view, query, (r) => ({ name: r.name, member_no: r.memberNo, phone: r.phone, whatsapp: r.whatsapp }), { cc }).items
    : view;

  /** The status and buttons under a member's name: "Send link", "Sending…", "Sent 12 Dec", "Joined". */
  function sendArea(r: GroupMemberRow): ReactNode {
    if (r.joined) return <Badge tone="success">Joined</Badge>;
    if (!link) return null;

    const wa = waFor(r);
    const failedNote = r.state === "failed" && r.error && (
      <p role="alert" className="basis-full break-words text-xs text-danger">
        {r.sent ? "Sending it again didn’t work" : "Couldn’t send"}: {r.error}
      </p>
    );

    if (r.state === "sending") {
      return (
        <span className={cn(PILL, "bg-surface-2 text-muted")} role="status">
          <LoaderCircle className="size-4 animate-spin" /> Sending…
        </span>
      );
    }

    if (r.sent) {
      return (
        <>
          <span className={cn(PILL, "bg-success-soft text-success")}>
            <Check className="size-4" strokeWidth={3} /> Sent {r.sent}
          </span>
          <span className="text-xs text-muted">{r.via === "auto" ? "by the website" : "by hand"}</span>
          {auto ? (
            <button type="button" disabled={running} onClick={() => sendTo(r, true)} className={TEXT_BTN}>
              Send again
            </button>
          ) : (
            wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" onClick={() => markSent(r)} className={TEXT_BTN}>
                Send again
              </a>
            )
          )}
          {r.via !== "auto" && (
            <button
              type="button"
              title="Take the Sent mark away, for example if you tapped by mistake"
              onClick={() => run({ ids: [r.id], sent: false }, () => setGroupInvited(group.id, [r.id], false))}
              className={TEXT_BTN}
            >
              Undo
            </button>
          )}
          {failedNote}
        </>
      );
    }

    if (!canSend(r)) return <Badge>{sendsToWhatsApp ? "No WhatsApp number" : "No phone number"}</Badge>;

    if (auto) {
      return (
        <>
          <button
            type="button"
            disabled={running}
            onClick={() => sendTo(r)}
            aria-label={`${r.state === "failed" ? "Try again to send" : "Send"} the group link to ${r.name}`}
            className={SEND_BTN}
          >
            <MessageCircle className="size-[18px]" /> {r.state === "failed" ? "Try again" : "Send link"}
          </button>
          {r.state === "failed" && wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" onClick={() => markSent(r)} className={TEXT_BTN}>
              Send in WhatsApp yourself
            </a>
          )}
          {failedNote}
        </>
      );
    }

    return (
      <>
        <a
          href={wa ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => markSent(r)}
          aria-label={`Send the group link to ${r.name} in WhatsApp`}
          className={SEND_BTN}
        >
          <MessageCircle className="size-[18px]" /> Send link
        </a>
        {failedNote}
      </>
    );
  }

  const confirmRow = bulk.phase === "confirm" ? view.find((r) => r.id === bulk.ids[0]) : undefined;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="WhatsApp group"
          subtitle={
            !link
              ? "Not connected yet."
              : auto
                ? "People join with the group’s invite link, which this website sends for you."
                : "People join with the group’s invite link."
          }
        />
        <div className="space-y-4 p-4 sm:p-5">
          {!link ? (
            <>
              <p className="text-sm">
                WhatsApp doesn’t let any app add people to a group by itself. Everyone joins with the group’s{" "}
                <strong>invite link</strong>. Once you paste it here, each member gets a <strong>Send link</strong> button, which
                sends them the link in a message.
              </p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                <li>In WhatsApp, create the group (or open the one you already have).</li>
                <li>Open Group info, tap “Invite via link”, then “Copy link”.</li>
                <li>Come back here and paste the link.</li>
              </ol>
              <div>{setupButton}</div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-xl bg-surface-2 px-3 py-2.5 text-sm">{link}</code>
                <CopyButton text={link} label="Copy link" />
                <a href={link} target="_blank" rel="noopener noreferrer" className={buttonCls("secondary", "md")}>
                  <ExternalLink className="size-4" /> Open
                </a>
              </div>

              {total > 0 && (
                <div>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>
                      <strong className="tabular">{sentN}</strong> of <span className="tabular">{total}</span> sent the link
                    </span>
                    <span className="text-muted">
                      <span className="tabular">{joinedN}</span> joined
                    </span>
                  </div>
                  <div
                    className="relative mt-2 h-2 overflow-hidden rounded-full bg-surface-2"
                    role="progressbar"
                    aria-label="Members sent the link"
                    aria-valuemin={0}
                    aria-valuemax={total}
                    aria-valuenow={sentN}
                  >
                    <div className="absolute inset-y-0 left-0 bg-brand/35" style={{ width: pct(sentN) }} />
                    <div className="absolute inset-y-0 left-0 bg-brand" style={{ width: pct(joinedN) }} />
                  </div>
                </div>
              )}

              {auto ? (
                <p className="rounded-xl bg-success-soft px-3 py-2.5 text-sm text-success">
                  <strong>Sending from the website is on</strong> ({send.label}). Press <strong>Send link</strong> next to a name and
                  the message goes out by itself. You don’t need to open WhatsApp.
                </p>
              ) : (
                <div className="space-y-2 rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
                  <p>
                    <strong>You send it by hand.</strong> <strong>Send link</strong> opens WhatsApp with the message ready, and you press
                    Send there. The name shows <strong>Sent</strong> as soon as you tap, because WhatsApp doesn’t tell this page whether you
                    pressed Send. Tapped by mistake? Press <strong>Undo</strong>.
                  </p>
                  {send.canBulk && send.problem && (
                    <p className="text-muted">
                      <strong className="text-text">Want the website to send it by itself?</strong> {send.problem} The README explains how
                      (“WhatsApp groups” → “Sending the link from the website”).
                    </p>
                  )}
                  {send.canBulk && send.needsTemplate && (
                    <div className="space-y-2">
                      <p className="text-muted">
                        The group-invite template to create in Twilio (the blanks are first name, group name, gym name and the link):
                      </p>
                      <code className="block break-words rounded-lg bg-surface px-3 py-2 text-xs">{WHATSAPP_GROUP_TEMPLATE_TEXT}</code>
                      <CopyButton text={WHATSAPP_GROUP_TEMPLATE_TEXT} label="Copy template wording" />
                    </div>
                  )}
                </div>
              )}
              {auto && send.template && group.inviteMessage && (
                <p className="text-xs text-muted">
                  WhatsApp only sends templates that Meta has approved, so the message wording below is not used for WhatsApp. The
                  approved template is sent instead.
                </p>
              )}

              {total === 0 ? (
                <p className="text-sm text-muted">Add members to this group first, then send them the link from here.</p>
              ) : bulk.phase === "confirm" ? (
                <div className="space-y-3 rounded-xl border border-border bg-surface-2 p-3.5">
                  <p className="font-semibold">Send the link to {people(bulk.ids.length)}?</p>
                  {confirmRow && (
                    <p className="break-words rounded-lg bg-surface px-3 py-2 text-xs text-muted">
                      <span className="font-medium text-text">Message to {firstName(confirmRow.name)}: </span>
                      {textFor(confirmRow)}
                    </p>
                  )}
                  <p className="text-xs text-muted">
                    It goes out from your {send.label} account. Your messaging account may charge for every message, and a message can’t
                    be taken back once it is sent. People who already have the link are skipped.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => sendMany(bulk.ids)} className={buttonCls("whatsapp", "md")}>
                      <MessageCircle className="size-5" /> Send to {people(bulk.ids.length)}
                    </button>
                    <button type="button" onClick={() => setBulk({ phase: "idle" })} className={buttonCls("secondary", "md")}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : bulk.phase === "running" ? (
                <div className="space-y-2 rounded-xl border border-border bg-surface-2 p-3.5" role="status" aria-live="polite">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <LoaderCircle className="size-4 animate-spin" /> Sending… <span className="tabular">{bulk.handled}</span> of{" "}
                      <span className="tabular">{bulk.total}</span>
                    </span>
                    <button type="button" onClick={() => (stopped.current = true)} className={TEXT_BTN}>
                      Stop
                    </button>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full bg-[#25d366] transition-[width]"
                      style={{ width: `${Math.round((bulk.handled / Math.max(1, bulk.total)) * 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted">
                    Keep this page open until it finishes. Anyone who already got the link keeps it, even if you leave.
                  </p>
                </div>
              ) : (
                <>
                  {bulk.phase === "done" && (
                    <div
                      role={bulk.ok ? "status" : "alert"}
                      className={cn(
                        "flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-sm",
                        bulk.ok ? "bg-success-soft text-success" : "bg-warning-soft text-warning",
                      )}
                    >
                      <span className="min-w-0 break-words">{bulk.text}</span>
                      <button type="button" onClick={() => setBulk({ phase: "idle" })} className={cn(TEXT_BTN, "shrink-0 text-current")}>
                        OK
                      </button>
                    </div>
                  )}

                  {auto ? (
                    <div className="space-y-2">
                      {fresh.length > 0 &&
                        (send.canBulk ? (
                          <button
                            type="button"
                            onClick={() => setBulk({ phase: "confirm", ids: fresh.map((r) => r.id) })}
                            className={buttonCls("whatsapp", "lg", "w-full sm:w-auto")}
                          >
                            <MessageCircle className="size-5" /> Send the link to {people(fresh.length)}
                          </button>
                        ) : (
                          fresh.length > 1 && (
                            <p className="text-sm text-muted">
                              Press <strong>Send link</strong> on each row below. Owners and managers can send it to everyone at once.
                            </p>
                          )
                        ))}
                      {failedRows.length > 0 && send.canBulk && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setBulk({ phase: "confirm", ids: failedRows.map((r) => r.id) })}
                            className="text-sm text-muted underline hover:text-text"
                          >
                            Try the {failedRows.length} that couldn’t be sent again
                          </button>
                        </div>
                      )}
                      {fresh.length === 0 && failedRows.length === 0 && (
                        <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
                          {noNumber > 0
                            ? `Everyone with a usable number has been sent the link. ${noNumber} ${noNumber === 1 ? "member has" : "members have"} no usable number.`
                            : "Everyone has been sent the link."}
                        </p>
                      )}
                    </div>
                  ) : next ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-3">
                        <Avatar id={next.id} name={next.name} photoV={next.photoV} size={44} />
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{next.name}</div>
                          <div className="truncate text-sm text-muted">{prettyPhone(next.whatsapp || next.phone, cc)}</div>
                        </div>
                      </div>
                      <button type="button" onClick={sendNextByHand} className={buttonCls("whatsapp", "lg", "w-full sm:w-auto")}>
                        <MessageCircle className="size-5" /> Send next: {firstName(next.name)}
                      </button>
                      <p className="text-xs text-muted">
                        Opens WhatsApp with the message ready. Press Send there, then come back here and tap again for the next person.
                      </p>
                      <p className="break-words rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
                        <span className="font-medium text-text">Message: </span>
                        {textFor(next)}
                      </p>
                    </div>
                  ) : (
                    <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
                      {noNumber > 0
                        ? `Everyone with a WhatsApp number has been sent the link. ${noNumber} ${noNumber === 1 ? "member has" : "members have"} no usable number.`
                        : "Everyone has been sent the link."}
                    </p>
                  )}
                </>
              )}
            </>
          )}

          {note && (
            <p
              role={note.ok ? "status" : "alert"}
              className={cn("rounded-lg px-3 py-2 text-sm", note.ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger")}
            >
              {note.text}
            </p>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={`Members (${total})`}
          subtitle="Tap a name to open the member."
          action={
            <div className="flex flex-wrap justify-end gap-2">
              {total > 0 && (
                <button type="button" onClick={copyNumbers} className={buttonCls("secondary", "md")}>
                  <Copy className="size-4" /> Copy list
                </button>
              )}
              <AddMembers groupId={group.id} cc={cc} candidates={candidates} />
            </div>
          }
        />
        {total > 8 && (
          <div className="relative mx-4 mt-3 sm:mx-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, phone or member ID"
              aria-label="Search in this group"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={cn(inputCls, "pl-9")}
            />
          </div>
        )}

        {total === 0 ? (
          <EmptyState title="No one in this group yet">
            Use “Add members”, or tick people on the Members list and choose this group there.
          </EmptyState>
        ) : list.length === 0 ? (
          <EmptyState title="No one matches your search" />
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {list.map((r) => {
              const area = sendArea(r);
              return (
                <li key={r.id} className="px-4 py-3 sm:px-5">
                  <div className="flex items-center gap-3">
                    <Avatar id={r.id} name={r.name} photoV={r.photoV} size={40} />
                    <div className="min-w-0 flex-1">
                      {/* The padding makes the tap area taller without moving anything (the negative margin cancels it). */}
                      <Link href={`/staff/members/${r.id}`} prefetch={false} className="-my-1.5 block break-words py-1.5 font-medium leading-snug hover:underline">
                        {r.name}
                      </Link>
                      <div className="break-words text-sm text-muted">
                        {prettyPhone(r.phone, cc)} · {r.memberNo}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={!!r.joined}
                        aria-label={r.joined ? `${r.name} joined: tap to undo` : `Mark ${r.name} as joined`}
                        title={r.joined ? "Joined the WhatsApp group (tap to undo)" : "Mark as joined the WhatsApp group"}
                        onClick={() => run({ ids: [r.id], joined: !r.joined }, () => setGroupJoined(group.id, r.id, !r.joined))}
                        className={cn(buttonCls(r.joined ? "soft" : "ghost", "icon"), r.joined && "text-success")}
                      >
                        <CircleCheck className="size-5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${r.name} from this group`}
                        title="Remove from this group"
                        onClick={() => run({ ids: [r.id], remove: true }, () => removeFromGroup(group.id, [r.id]))}
                        className={buttonCls("ghost", "icon")}
                      >
                        <UserMinus className="size-5" />
                      </button>
                    </div>
                  </div>
                  {area && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 pl-[52px]">{area}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
