"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getContext, requireManager } from "../auth";
import { sendGroupLinks } from "../group-invites";
import { parseIds, parseInviteLink } from "../group-text";
import {
  addMembers,
  createGroup,
  deleteGroup,
  loadGroup,
  removeMembers,
  setInvited,
  setJoined,
  updateGroup,
  type GroupInput,
} from "../groups";
import { can, type FormState, type GroupResult, type LinkSendResult } from "../types";
import { done, fail, orNull, str } from "./helpers";

// Everything here runs for the signed-in club only (getContext), and every query in ../groups is scoped to that club.

const refresh = () => revalidatePath("/staff", "layout");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const isId = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

function checkName(name: string): string | undefined {
  if (name.length < 2) return "Give the group a name (at least 2 letters).";
  if (name.length > 60) return "Keep the group name under 60 characters.";
}

function parseGroupForm(fd: FormData): { value: GroupInput } | { error: string } {
  const name = str(fd, "name");
  const bad = checkName(name);
  if (bad) return { error: bad };
  const link = parseInviteLink(str(fd, "wa_link"));
  if ("error" in link) return { error: link.error };
  const message = str(fd, "invite_message");
  if (message.length > 500) return { error: "Keep the invite message under 500 characters." };
  if (message && !message.includes("{link}")) {
    return { error: "Your invite message needs {link} in it, so the group's invite link is sent." };
  }
  return {
    value: {
      name,
      description: orNull(str(fd, "description").slice(0, 200)),
      wa_link: link.link,
      invite_message: orNull(message),
    },
  };
}

/** Create (no id) or update (id) a group. A new group opens its own page. */
export async function saveGroup(id: number | null, fd: FormData): Promise<FormState> {
  const { club } = await getContext();
  const parsed = parseGroupForm(fd);
  if ("error" in parsed) return fail(parsed.error);

  if (id !== null) {
    if (!isId(id)) return fail("Group not found.");
    const r = await updateGroup(club.id, id, parsed.value);
    if ("error" in r) return fail(r.error);
    refresh();
    return done("Group saved");
  }
  const r = await createGroup(club.id, parsed.value);
  if ("error" in r) return fail(r.error);
  refresh();
  redirect(`/staff/groups/${r.id}`);
}

/** Deletes a group and its list (the members stay). Owners and managers only. */
export async function removeGroup(id: number): Promise<void> {
  const { club } = await requireManager("settings");
  if (isId(id)) await deleteGroup(club.id, id);
  refresh();
  redirect("/staff/groups");
}

/** Puts the ticked members into an existing group. */
export async function addToGroup(groupId: number, memberIds: number[]): Promise<GroupResult> {
  const { club } = await getContext();
  if (!isId(groupId)) return fail("Choose a group first.");
  const ids = parseIds(memberIds);
  if ("error" in ids) return fail(ids.error);
  const r = await addMembers(club.id, groupId, ids.ids);
  if ("error" in r) return fail(r.error);
  const group = await loadGroup(club.id, groupId);
  refresh();

  const name = group?.name ?? "the group";
  const notes = [
    r.already ? `${plural(r.already, "member")} already in it` : "",
    r.skipped ? `${plural(r.skipped, "member")} not found` : "",
  ].filter(Boolean);
  const head = r.added
    ? `Added ${plural(r.added, "member")} to “${name}”`
    : `Nobody new was added to “${name}”`;
  return { ok: true, message: `${head}${notes.length ? ` (${notes.join(", ")})` : ""}.`, groupId, groupName: name };
}

/** Makes a new group from the ticked members (the Members list uses this for "New group"). */
export async function createGroupWithMembers(name: string, memberIds: number[]): Promise<GroupResult> {
  const { club } = await getContext();
  const clean = String(name ?? "").trim();
  const bad = checkName(clean);
  if (bad) return fail(bad);
  const ids = parseIds(memberIds);
  if ("error" in ids) return fail(ids.error);

  const made = await createGroup(club.id, { name: clean, description: null, wa_link: null, invite_message: null });
  if ("error" in made) return fail(made.error);
  const r = await addMembers(club.id, made.id, ids.ids);
  refresh();
  if ("error" in r) return { ...fail(r.error), groupId: made.id, groupName: clean };
  const missing = r.skipped ? ` (${plural(r.skipped, "member")} not found)` : "";
  return { ok: true, message: `Created “${clean}” with ${plural(r.added, "member")}${missing}.`, groupId: made.id, groupName: clean };
}

export async function removeFromGroup(groupId: number, memberIds: number[]): Promise<void> {
  const { club } = await getContext();
  const ids = parseIds(memberIds);
  if (!isId(groupId) || "error" in ids) return;
  await removeMembers(club.id, groupId, ids.ids);
  refresh();
}

/** Anyone on the staff may send the link to a person or two; sending to many at once costs money, so it is for owners and managers. */
const FEW_PEOPLE = 3;
/** The most people one request may name (the page sends a big group a few at a time). */
const MOST_PEOPLE = 25;

/**
 * Sends the group's WhatsApp invite link from the website itself, through the connected messaging account. People who
 * already have it, have joined or have no usable number are left alone. `again` sends it once more to someone who
 * already has it (only for up to three people).
 */
export async function sendGroupLink(groupId: number, memberIds: number[], again = false): Promise<LinkSendResult> {
  const { user, club } = await getContext();
  const none: LinkSendResult = { state: "denied", sent: 0, failed: 0, skipped: 0, untried: [] };
  if (!isId(groupId)) return { ...none, state: "no_group" };
  const ids = parseIds(memberIds, MOST_PEOPLE);
  if ("error" in ids) return { ...none, problem: ids.error };
  if (ids.ids.length > FEW_PEOPLE && !can(user.role, "settings")) {
    return { ...none, problem: "Sending to many people at once is for owners and managers. You can send the link to one person at a time." };
  }
  const result = await sendGroupLinks(club, groupId, ids.ids, !!again && ids.ids.length <= FEW_PEOPLE);
  refresh();
  return result;
}

/** Notes that the WhatsApp invite was opened for these members (or, with invited = false, takes that note back). */
export async function setGroupInvited(groupId: number, memberIds: number[], invited = true): Promise<void> {
  const { club } = await getContext();
  const ids = parseIds(memberIds);
  if (!isId(groupId) || "error" in ids) return;
  await setInvited(club.id, groupId, ids.ids, !!invited);
  refresh();
}

/** The staff tick "joined" after they see the person in the WhatsApp group (the app can't see inside WhatsApp). */
export async function setGroupJoined(groupId: number, memberId: number, joined: boolean): Promise<void> {
  const { club } = await getContext();
  if (!isId(groupId) || !isId(memberId)) return;
  await setJoined(club.id, groupId, memberId, !!joined);
  refresh();
}
