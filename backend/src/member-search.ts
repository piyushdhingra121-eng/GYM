// Finding a member from what is typed at the desk: a name (the words in any order, or only some of them), part of a
// phone number, a member ID ("AE-0007", "ae7", "0007", "7") or part of an email address.
//
// One set of rules for every search box in the app: the member lists run it on the server, the pickers in the browser.
// So it only uses plain functions (no database, no browser) and the lists come out best match first.
//
// What it forgives:
//  - capital letters, accents, dots, dashes, extra spaces ("  rahul   SHARMA ", "Sharma, Rahul", "d'souza");
//  - the words in another order, or only the start of them ("sharma rahul", "rah sha");
//  - a surname that was saved as one letter ("Prachi S" is found by "Prachi Sharma") or not saved at all (then "Prachi" is
//    found by "Prachi Sharma", below the others);
//  - a phone number typed with +91, 0, spaces or dashes, or only its last digits ("3210");
//  - an ID typed as "AE-0007", "ae0007", "AE 7" or just "7" (the exact one comes first);
//  - when nothing matches at all: a slip of the fingers or another spelling ("Rahull", "Sarma" for "Sharma").
// Everything the older, plainer search found (the typed text appearing inside the name, member number, email or phone)
// is still found.

export interface Searchable {
  name: string;
  member_no: string;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
}

export interface SearchOutcome<T> {
  /** The members that match, best match first. */
  items: T[];
  /** Nothing matched exactly: these are names that look or sound like what was typed. */
  similar: boolean;
}

/* ---------- plain text helpers ---------- */

/** Lower case, no accents, no punctuation, single spaces: "  D'Souza, José " becomes "dsouza jose". */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’ʼ`´]/g, "")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim()
    .replace(/ {2,}/g, " ");
}

const stripZeros = (d: string) => d.replace(/^0+(?=\d)/, "");
const isDigits = (t: string) => /^\d+$/.test(t);

/** A phone number the way people compare them: digits only, and the last 10 of a number that has a country code or a 0 in front. */
function nationalDigits(raw: string | null | undefined): string {
  const d = (raw ?? "").replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

/** How far apart two words are: letters changed, added, left out or two neighbours swapped. Gives up above `max`. */
function distance(a: string, b: string, max: number): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  let older: number[] = [];
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, older[j - 2]! + 1);
      row.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    older = prev;
    prev = row;
  }
  return prev[m]!;
}

/** Short forms and spellings of the same name that no rule of sound would join. */
const SAME_NAME: Record<string, string> = {
  mohd: "mohammad",
  md: "mohammad",
  mohamad: "mohammad",
  mohamed: "mohammad",
  mohammed: "mohammad",
  muhammad: "mohammad",
  muhammed: "mohammad",
  kr: "kumar",
};

/** Names spelled in different ways sound the same: Sharma / Sarma, Shweta / Sweta, Aarav / Arav, Dhruv / Druv, Pooja / Puja. */
function sound(word: string): string {
  return (SAME_NAME[word] ?? word)
    .replace(/ph/g, "f")
    .replace(/([sctdbgkj])h/g, "$1")
    .replace(/oo/g, "u")
    .replace(/ee/g, "i")
    .replace(/w/g, "v")
    .replace(/q/g, "k")
    .replace(/ck/g, "k")
    .replace(/x/g, "ks")
    .replace(/z/g, "j")
    .replace(/y/g, "i")
    .replace(/(.)\1+/g, "$1");
}

/* ---------- what is known about a member, worked out once ---------- */

interface Prepared {
  words: string[];
  full: string;
  joined: string;
  idLetters: string;
  idDigits: string;
  idNum: string;
  idJoined: string;
  phones: string[];
  email: string;
  // What the older search looked at, so that nothing it found goes missing.
  oldName: string;
  oldNo: string;
  oldEmail: string;
  oldPhones: string[];
}

function prepare(r: Searchable): Prepared {
  const name = r.name ?? "";
  const no = r.member_no ?? "";
  const full = fold(name);
  const split = /^(.*?)(\d+)\D*$/.exec(no); // "AE-0007" -> "AE-" and "0007": the number is the last run of digits
  const idDigits = split?.[2] ?? "";
  return {
    words: full ? full.split(" ") : [],
    full,
    joined: full.replace(/ /g, ""),
    idLetters: fold(split?.[1] ?? no).replace(/ /g, ""),
    idDigits,
    idNum: stripZeros(idDigits),
    idJoined: fold(no).replace(/ /g, ""),
    phones: [...new Set([r.phone, r.whatsapp].map(nationalDigits).filter(Boolean))],
    email: fold(r.email ?? ""),
    oldName: name.toLowerCase(),
    oldNo: no.toLowerCase(),
    oldEmail: (r.email ?? "").toLowerCase(),
    oldPhones: [r.phone, r.whatsapp].map((x) => (x ?? "").replace(/\D/g, "")).filter(Boolean),
  };
}

const prepared = new WeakMap<object, { sig: string; p: Prepared }>();

function preparedFor(item: object, r: Searchable): Prepared {
  const sig = [r.name, r.member_no, r.phone, r.whatsapp, r.email].join("\u0001");
  const hit = prepared.get(item);
  if (hit && hit.sig === sig) return hit.p;
  const p = prepare(r);
  prepared.set(item, { sig, p });
  return p;
}

/* ---------- what was typed ---------- */

interface Query {
  /** As typed, small letters. */
  raw: string;
  /** All the digits in it. */
  digits: string;
  folded: string;
  /** The words (or, for a phone number or ID made of digits only, the one number). */
  tokens: string[];
  /** Only digits and the usual phone-number marks ("+91 98765-43210", "0007"). */
  numeric: boolean;
}

function compile(text: string, cc: string): Query {
  const raw = text.trim().slice(0, 80).toLowerCase();
  const digits = raw.replace(/\D/g, "");
  if (raw !== "" && digits !== "" && /^[\d\s+().-]+$/.test(raw)) {
    let d = digits;
    const international = raw.startsWith("+") || raw.startsWith("00");
    if (raw.startsWith("00")) d = d.slice(2);
    if (international && cc && d.length > cc.length && d.startsWith(cc)) d = d.slice(cc.length);
    if (d.length > 10) d = d.slice(-10);
    if (!d) d = digits;
    return { raw, digits, folded: d, tokens: [d], numeric: true };
  }
  const folded = fold(raw);
  const tokens = folded ? folded.split(" ").slice(0, 6).map((t) => t.slice(0, 30)) : [];
  return { raw, digits, folded, tokens, numeric: false };
}

/* ---------- scoring: 0 means "does not match" ---------- */

const EXACT = 100; // a word of the name is what was typed
const PREFIX = 85; // a word of the name starts with it
const INITIAL = 55; // the name only has a letter ("Prachi S") and the typed word starts with it ("Sharma")
const INSIDE = 45; // it is somewhere inside a word
const SPANS = 40; // it runs across two words of the name
const EMAIL = 30;
const ID_EXACT = 130;
const ID_END = 75;
const ID_PART = 55;
const ID_LETTERS = 60; // the "AE" of "AE-0007"
const PHONE_EXACT = 120;
const PHONE_END = 90;
const PHONE_START = 65;
const PHONE_PART = 60;
const OLD_RULE = 20; // found only by the plain "it appears inside" rule the search used before

function scoreNumber(t: string, p: Prepared): number {
  let best = 0;
  if (p.idDigits) {
    if (stripZeros(t) === p.idNum) best = ID_EXACT; // "7" and "0007" both mean AE-0007
    else if (t.length >= 2 && p.idDigits.endsWith(t)) best = ID_END; // "674" for AE-1674
    else if (t.length >= 2 && p.idDigits.includes(t)) best = ID_PART;
  }
  if (t.length >= 3) {
    for (const ph of p.phones) {
      const s = ph === t ? PHONE_EXACT : ph.endsWith(t) ? PHONE_END : ph.startsWith(t) ? PHONE_START : ph.includes(t) ? PHONE_PART : 0;
      if (s > best) best = s;
    }
  }
  if (best === 0 && t.length >= 2 && (p.email.includes(t) || p.words.some((w) => w.includes(t)))) best = EMAIL;
  return best;
}

function scoreToken(t: string, p: Prepared): number {
  if (isDigits(t)) return scoreNumber(t, p);
  let best = 0;
  for (const w of p.words) {
    if (w === t) {
      best = EXACT;
      break;
    }
    const s = w.startsWith(t) ? PREFIX : t.length >= 2 && w.includes(t) ? INSIDE : 0;
    if (s > best) best = s;
  }
  if (best < SPANS && t.length >= 3 && p.joined.includes(t)) best = SPANS;

  // "ae0007" or "ae-0007" typed as one word
  const mixed = /^([^\d]+)(\d+)$/.exec(t);
  if (mixed && p.idDigits) {
    if (mixed[1] === p.idLetters && stripZeros(mixed[2]!) === p.idNum) best = Math.max(best, ID_EXACT);
    else if (p.idJoined.includes(t)) best = Math.max(best, ID_PART);
  } else if (p.idLetters && best < ID_LETTERS) {
    if (p.idLetters === t) best = ID_LETTERS;
    else if (t.length >= 2 && p.idLetters.startsWith(t)) best = Math.max(best, ID_LETTERS - 20);
  }
  if (best < EMAIL && t.length >= 3 && p.email.includes(t)) best = EMAIL;
  return best;
}

/** The name has a one-letter word ("Prachi S") that the typed word ("Sharma") could stand for. */
function initialOf(t: string, p: Prepared): boolean {
  return !isDigits(t) && t.length >= 2 && p.words.some((w) => w.length === 1 && t.startsWith(w));
}

/** One score for every typed word. A word that matched nothing may still be what a one-letter word stands for, but only
 *  next to words that did match: a lone "sharma" must not find everyone whose name has an "S" in it. */
function tokenScores(q: Query, p: Prepared): number[] {
  const scores = q.tokens.map((t) => scoreToken(t, p));
  if (scores.some((s) => s > 0) && scores.some((s) => s === 0)) {
    q.tokens.forEach((t, i) => {
      if (scores[i] === 0 && initialOf(t, p)) scores[i] = INITIAL;
    });
  }
  return scores;
}

function oldRule(q: Query, p: Prepared): boolean {
  if (!q.raw) return false;
  if (q.numeric && q.digits.length < 2) return false; // "7" means the member with ID 7, not everyone with a 7 somewhere
  return (
    p.oldName.includes(q.raw) ||
    p.oldNo.includes(q.raw) ||
    p.oldEmail.includes(q.raw) ||
    (q.digits.length >= 3 && p.oldPhones.some((d) => d.includes(q.digits)))
  );
}

/** Every typed word is found somewhere in the member's name, ID, phone or email. */
function strictScore(q: Query, p: Prepared): number {
  if (q.tokens.length === 0) return oldRule(q, p) ? OLD_RULE : 0;
  const scores = tokenScores(q, p);
  if (scores.some((s) => s === 0)) return oldRule(q, p) ? OLD_RULE : 0;
  let sum = scores.reduce((a, b) => a + b, 0);
  if (!q.numeric) {
    if (p.full === q.folded) sum += 200; // the whole name, nothing more
    else if (q.folded.length >= 2 && p.full.startsWith(q.folded)) sum += 90;
  }
  return sum;
}

/** The name on file is shorter than what was typed: "Prachi" (no surname saved) for "Prachi Sharma". */
function shorterNameScore(q: Query, p: Prepared): number {
  if (q.numeric || q.tokens.length < 2 || q.tokens.some(isDigits) || p.words.length === 0) return 0;
  let sum = 0;
  for (const w of p.words) {
    let best = 0;
    for (const t of q.tokens) {
      const s = t === w ? 100 : w.length === 1 && t.startsWith(w) ? 55 : t.length >= 2 && w.length >= 3 && w.startsWith(t) ? 70 : 0;
      if (s > best) best = s;
    }
    if (best === 0) return 0;
    sum += best;
  }
  return sum >= 100 ? sum - 40 : 0;
}

/** How close a typed word is to one of the words of a name: a slip of the fingers, or another way to spell it. */
function slipScore(t: string, words: string[]): number {
  const same = SAME_NAME[t];
  if (same && words.some((w) => w === same || SAME_NAME[w] === same)) return 38; // "Mohd" for "Mohammad", "Kr" for "Kumar"
  if (t.length < 4 || !/^\p{L}+$/u.test(t)) return 0;
  const k = t.length >= 8 ? 2 : 1;
  const st = sound(t);
  let best = 0;
  for (const w of words) {
    if (w.length < 3) continue;
    if (distance(t, w, k) <= k) best = Math.max(best, 36);
    const sw = sound(w);
    if (sw === st) best = Math.max(best, 38);
    else if (st.length >= 5 && distance(st, sw, 1) <= 1) best = Math.max(best, 33);
    if (best < 34 && t.length >= 5 && w.length > t.length && distance(t, w.slice(0, t.length), 1) <= 1) best = Math.max(best, 32);
  }
  return best;
}

/** Every word is found, or is nearly a word of the name; at least one only nearly. */
function slipsScore(q: Query, p: Prepared): number {
  if (q.numeric || q.tokens.length === 0) return 0;
  const scores = tokenScores(q, p);
  let sum = 0;
  let slipped = false;
  for (const [i, t] of q.tokens.entries()) {
    const s = scores[i]!;
    if (s > 0) {
      sum += s;
      continue;
    }
    const f = isDigits(t) ? 0 : slipScore(t, p.words);
    if (f === 0) return 0;
    sum += f;
    slipped = true;
  }
  return slipped ? Math.max(1, sum - 20) : 0;
}

/* ---------- the search ---------- */

// Best score first. When a full name was typed and two names score the same, the shorter name comes first ("Rahul Sharma"
// before "Rahul Kumar Sharma" for "sharma rahul"). After that, the order the list came in.
type Scored<T> = { item: T; score: number; words: number; at: number };
const byScore = <T>(a: Scored<T>, b: Scored<T>) => b.score - a.score || a.words - b.words || a.at - b.at;

/**
 * The members that match what was typed, best match first. `read` says which parts of an item are its name, number and so
 * on (the lists in the app call these fields by different names). An empty text matches everyone.
 * `cc` is the club's country code ("91"): a number typed as "+91 98765…" is searched without it.
 */
export function searchMembers<T extends object>(
  list: readonly T[],
  text: string,
  read: (item: T) => Searchable,
  options: { cc?: string } = {},
): SearchOutcome<T> {
  const q = compile(text, options.cc ?? "91");
  if (q.raw === "") return { items: [...list], similar: false };

  // Only a typed full name (two or more words) makes the length of the stored name matter; "ae" or "sharma" keep the list's order.
  const fullName = q.tokens.filter((t) => /\p{L}/u.test(t)).length >= 2;
  const lengthOf = (p: Prepared) => (fullName ? p.words.length : 0);

  const exact: Scored<T>[] = [];
  const shorter: Scored<T>[] = [];
  const rest: { item: T; p: Prepared; at: number }[] = [];
  list.forEach((item, at) => {
    const p = preparedFor(item, read(item));
    const s = strictScore(q, p);
    if (s > 0) {
      exact.push({ item, score: s, words: lengthOf(p), at });
      return;
    }
    const near = shorterNameScore(q, p);
    if (near > 0) shorter.push({ item, score: near, words: lengthOf(p), at });
    else rest.push({ item, p, at });
  });

  // Spelling slips are only looked for when nothing matched in the normal way: next to good matches they would be noise.
  const slips: Scored<T>[] = [];
  if (exact.length === 0) {
    for (const r of rest) {
      const s = slipsScore(q, r.p);
      if (s > 0) slips.push({ item: r.item, score: s, words: lengthOf(r.p), at: r.at });
    }
  }

  // Names that are shorter than what was typed, and names that are only nearly right, come after the real matches, together.
  const close = [...shorter, ...slips];
  exact.sort(byScore);
  close.sort(byScore);
  return {
    items: [...exact, ...close].map((s) => s.item),
    similar: exact.length === 0 && close.length > 0,
  };
}
