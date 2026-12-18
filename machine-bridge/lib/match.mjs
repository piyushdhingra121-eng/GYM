// Which member is "ID 7" on the machine? The rule (the website uses the same one): the machine ID is the number at the
// end of the member number, without leading zeros: AE-0007 -> 7, AE-0142 -> 142.
import { normalizeId } from "./zk-records.mjs";

/** The machine ID a member number stands for, or null when it has no number at the end. */
export function machineNumberOf(memberNo) {
  const m = /(\d+)\s*$/.exec(String(memberNo ?? ""));
  if (!m) return null;
  const id = normalizeId(m[1]);
  return id === "0" ? null : id;
}

const plainName = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Compares the people saved on the machine with the members in the database.
 * people: [{ userId, name }]   members: [{ memberNo, name }]
 */
export function matchPeople(people, members) {
  const byNumber = new Map();
  for (const m of members) {
    const id = machineNumberOf(m.memberNo);
    if (id == null) continue;
    byNumber.set(id, [...(byNumber.get(id) ?? []), m]);
  }
  const sameId = [];
  const sharedId = [];
  const nameOnly = [];
  const none = [];
  for (const p of people) {
    const found = byNumber.get(p.userId);
    if (found && found.length === 1) {
      sameId.push({ person: p, member: found[0] });
      continue;
    }
    if (found && found.length > 1) {
      sharedId.push({ person: p, members: found });
      continue;
    }
    const wanted = plainName(p.name);
    const candidates = wanted.length >= 3 ? members.filter((m) => {
      const n = plainName(m.name);
      return n === wanted || n.startsWith(wanted);
    }) : [];
    if (candidates.length === 1) nameOnly.push({ person: p, member: candidates[0] });
    else none.push({ person: p });
  }
  return { sameId, sharedId, nameOnly, none, membersWithNumber: byNumber.size };
}
