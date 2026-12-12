import type { Client, InStatement } from "@libsql/client";
import bcrypt from "bcryptjs";
import { addDaysStr, diffDays, fmtShort, todayStr } from "./time";

import { DEMO_CLUB_SLUG, DEMO_OWNER_EMAIL, DEMO_PASSWORD } from "./demo";

/**
 * Demo data. Everything is generated relative to "today" so the dashboard always looks current.
 * Demo phone numbers are deliberately invalid (they start with 0) so WhatsApp/call buttons can
 * never reach a real person. Edit a member's number to your own to try the buttons.
 */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MALE = ["Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Karan", "Rahul", "Siddharth", "Vikram", "Kabir", "Nikhil", "Manish", "Harsh", "Yash", "Deepak", "Amit", "Gaurav", "Pranav", "Rajat", "Sahil", "Tushar", "Varun", "Mohit", "Ishaan", "Ankit"];
const FEMALE = ["Ananya", "Diya", "Priya", "Neha", "Riya", "Sneha", "Pooja", "Kavya", "Meera", "Isha", "Tanvi", "Aditi", "Shruti", "Nisha", "Simran", "Anjali", "Divya", "Kritika", "Radhika", "Sanya", "Aisha", "Naina", "Tara", "Mansi", "Jhanvi"];
const LAST = ["Sharma", "Verma", "Gupta", "Singh", "Mehta", "Kapoor", "Iyer", "Nair", "Reddy", "Patel", "Joshi", "Khan", "Malhotra", "Bansal", "Chopra", "Desai", "Bhat", "Menon", "Agarwal", "Saxena", "Kulkarni", "Rao", "Mishra", "Pandey", "Sinha"];
const NOTES = ["Prefers morning slots", "Knee injury, avoid heavy squats", "Usually pays by UPI on the 1st", "Interested in personal training", "Referred by a current member", "Travels often, may freeze"];
const SOURCES: [string, number][] = [["walk-in", 30], ["instagram", 25], ["referral", 20], ["website", 10], ["justdial", 10], ["google", 5]];
const INTERESTS = ["Weight loss", "Muscle gain", "Yoga", "Personal training", "Cardio", "Strength training"];
const OUTCOMES = ["Spoke to them, will renew this week", "Renewed in person at the desk", "Asked to call back after salary day", "Switching to a quarterly plan", "No answer, left a WhatsApp message"];

const PLAN_DEFS = [
  { name: "Monthly", days: 30, price: 1500, w: 45, desc: "Full gym access for 30 days" },
  { name: "Quarterly", days: 90, price: 4000, w: 25, desc: "Full gym access for 3 months" },
  { name: "Half-yearly", days: 180, price: 7000, w: 15, desc: "Full gym access for 6 months" },
  { name: "Yearly", days: 365, price: 12000, w: 10, desc: "Full gym access for 12 months" },
  { name: "Personal training (monthly)", days: 30, price: 6000, w: 5, desc: "Gym access plus one-to-one coaching" },
];

export const DEFAULT_TEMPLATES: [string, string, string][] = [
  ["renewal", "Renewal reminder", "Hi {first_name}, this is {club}. Your {plan} membership ends on {end_date} ({days_left}). Renew now to keep your routine going! 💪"],
  ["expired", "We miss you", "Hi {first_name}, we miss you at {club}! Your membership ended on {end_date}. Come back this week and we'll help you restart. Just reply to this message."],
  ["welcome", "Welcome", "Welcome to {club}, {first_name}! Your {plan} membership is active until {end_date}. See you at the gym! 🏋️"],
  ["followup", "General check-in", "Hi {first_name}, {club} here. Just checking in. Is there anything we can help you with?"],
  ["enquiry", "Enquiry follow-up", "Hi {first_name}, thanks for your interest in {club}! Would you like to book a free trial session this week?"],
];

interface ClubCfg {
  slug: string;
  name: string;
  prefix: string;
  phone: string;
  address: string;
  brand: string;
  members: number;
  leads: number;
  seed: number;
  staff: { name: string; email: string; role: "owner" | "manager" | "staff" }[];
}

export async function seedDemo(db: Client) {
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 8);
  await seedClub(db, hash, {
    slug: DEMO_CLUB_SLUG,
    name: "Alpha Elite Gym",
    prefix: "AE",
    phone: "0000000000",
    address: "12 Station Road, Sample City",
    brand: "#0f9d8a",
    members: 150,
    leads: 24,
    seed: 7,
    staff: [
      { name: "Noor", email: DEMO_OWNER_EMAIL, role: "owner" },
      { name: "Neha Kapoor", email: "manager@alphaelite.test", role: "manager" },
      { name: "Sana Khan", email: "desk@alphaelite.test", role: "staff" },
    ],
  });
  await seedClub(db, hash, {
    slug: "zenith-studio",
    name: "Zenith Yoga Studio",
    prefix: "ZY",
    phone: "0000000001",
    address: "4 Lake View, Sample City",
    brand: "#e11d48",
    members: 28,
    leads: 8,
    seed: 11,
    staff: [{ name: "Meera Iyer", email: "owner@zenith.test", role: "owner" }],
  });
}

async function flush(db: Client, stmts: InStatement[]) {
  for (let i = 0; i < stmts.length; i += 250) await db.batch(stmts.slice(i, i + 250), "write");
}

async function maxId(db: Client, table: string) {
  const r = await db.execute(`SELECT COALESCE(MAX(id),0) AS n FROM ${table}`);
  return Number(r.rows[0][0]);
}

async function seedClub(db: Client, hash: string, cfg: ClubCfg) {
  const rnd = mulberry32(cfg.seed);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const weighted = (ws: number[]) => {
    const total = ws.reduce((a, b) => a + b, 0);
    let r = rnd() * total;
    for (let i = 0; i < ws.length; i++) {
      r -= ws[i];
      if (r <= 0) return i;
    }
    return ws.length - 1;
  };
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const today = todayStr();
  const nowMs = Date.now();
  const isoAgo = (days: number, hoursOffset = 0) => new Date(nowMs - days * 86400000 - hoursOffset * 3600000).toISOString();
  const createdAt = new Date(nowMs).toISOString();

  const club = await db.execute({
    sql: "INSERT INTO clubs (slug, name, phone, address, brand_color, created_at) VALUES (?,?,?,?,?,?)",
    args: [cfg.slug, cfg.name, cfg.phone, cfg.address, cfg.brand, createdAt],
  });
  const clubId = Number(club.lastInsertRowid);

  const staffIds: number[] = [];
  for (const s of cfg.staff) {
    const r = await db.execute({
      sql: "INSERT INTO staff (club_id, name, email, password_hash, role, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, s.name, s.email, hash, s.role, createdAt],
    });
    staffIds.push(Number(r.lastInsertRowid));
  }

  await flush(
    db,
    DEFAULT_TEMPLATES.map(([key, label, body]) => ({
      sql: "INSERT INTO templates (club_id, key, label, body) VALUES (?,?,?,?)",
      args: [clubId, key, label, body],
    })),
  );

  const planIds: number[] = [];
  for (const p of PLAN_DEFS) {
    const r = await db.execute({
      sql: "INSERT INTO plans (club_id, name, description, price, duration_days, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, p.name, p.desc, p.price * 100, p.days, createdAt],
    });
    planIds.push(Number(r.lastInsertRowid));
  }

  let mid = await maxId(db, "members");
  let msid = await maxId(db, "memberships");
  let pid = await maxId(db, "payments");
  let lid = await maxId(db, "leads");

  const stmts: InStatement[] = [];
  const memberInfo: { id: number; first: string; target: string; end: string | null; planName: string | null }[] = [];

  for (let i = 0; i < cfg.members; i++) {
    const female = rnd() < 0.45;
    const first = pick(female ? FEMALE : MALE);
    const last = pick(LAST);
    const r = rnd();
    const target = r < 0.58 ? "active" : r < 0.71 ? "expiring" : r < 0.92 ? "expired" : r < 0.97 ? "frozen" : "noplan";

    type Period = { start: string; end: string; planIdx: number; price: number; status: "active" | "paused"; pausedOn: string | null };
    const periods: Period[] = [];
    const priceFor = (planIdx: number) => {
      const base = PLAN_DEFS[planIdx].price;
      return (rnd() < 0.1 ? Math.round((base * 0.9) / 100) * 100 : base) * 100;
    };

    if (target !== "noplan") {
      const planIdx = weighted(PLAN_DEFS.map((p) => p.w));
      const dur = PLAN_DEFS[planIdx].days;
      let start: string;
      let end: string;
      if (target === "active" || target === "frozen") {
        const into = Math.floor(rnd() * Math.max(1, dur - 9));
        start = addDaysStr(today, -into);
        end = addDaysStr(start, dur - 1);
      } else if (target === "expiring") {
        end = addDaysStr(today, Math.floor(rnd() * 8));
        start = addDaysStr(end, -(dur - 1));
      } else {
        end = addDaysStr(today, -(1 + Math.floor(rnd() * rnd() * 170)));
        start = addDaysStr(end, -(dur - 1));
      }
      periods.push({
        start,
        end,
        planIdx,
        price: priceFor(planIdx),
        status: target === "frozen" ? "paused" : "active",
        pausedOn: target === "frozen" ? addDaysStr(today, -(1 + Math.floor(rnd() * 12))) : null,
      });
      // Earlier periods (renewal history), built backwards from the current one.
      const prevCount = Math.floor(rnd() * rnd() * 13);
      let curStart = start;
      for (let k = 0; k < prevCount; k++) {
        const ppi = rnd() < 0.7 ? planIdx : weighted(PLAN_DEFS.map((p) => p.w));
        const gap = rnd() < 0.2 ? Math.floor(rnd() * 14) : 0;
        const pend = addDaysStr(curStart, -(1 + gap));
        const pstart = addDaysStr(pend, -(PLAN_DEFS[ppi].days - 1));
        if (diffDays(today, pstart) > 420) break;
        periods.unshift({ start: pstart, end: pend, planIdx: ppi, price: priceFor(ppi), status: "active", pausedOn: null });
        curStart = pstart;
      }
    }

    const id = ++mid;
    const joined = periods.length ? periods[0].start : addDaysStr(today, -(1 + Math.floor(rnd() * 25)));
    const phone = `0${1 + Math.floor(rnd() * 9)}${String(Math.floor(rnd() * 1e8)).padStart(8, "0")}`;
    const email = rnd() < 0.55 ? `${first}.${last}${i}@example.test`.toLowerCase() : null;
    stmts.push({
      sql: "INSERT INTO members (id, club_id, member_no, name, phone, whatsapp, email, gender, notes, joined_on, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      args: [
        id, clubId, `${cfg.prefix}-${pad(i + 1, 4)}`, `${first} ${last}`, phone,
        rnd() < 0.2 ? `0${1 + Math.floor(rnd() * 9)}${String(Math.floor(rnd() * 1e8)).padStart(8, "0")}` : null,
        email, female ? "female" : "male", rnd() < 0.1 ? pick(NOTES) : null, joined, `${joined}T08:00:00.000Z`,
      ],
    });

    periods.forEach((p, idx) => {
      const mId = ++msid;
      stmts.push({
        sql: "INSERT INTO memberships (id, club_id, member_id, plan_id, plan_name, status, start_date, end_date, price, paused_on, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        args: [mId, clubId, id, planIds[p.planIdx], PLAN_DEFS[p.planIdx].name, p.status, p.start, p.end, p.price, p.pausedOn, `${p.start}T08:00:00.000Z`],
      });
      const method = ["upi", "upi", "upi", "upi", "cash", "cash", "cash", "card", "card"][Math.floor(rnd() * 9)];
      stmts.push({
        sql: "INSERT INTO payments (id, club_id, member_id, membership_id, amount, kind, method, status, paid_on, created_at) VALUES (?,?,?,?,?,?,?,'paid',?,?)",
        args: [++pid, clubId, id, mId, p.price, idx === 0 ? "new" : "renewal", method, p.start, `${p.start}T09:00:00.000Z`],
      });
    });

    const cur = periods[periods.length - 1];
    memberInfo.push({ id, first, target, end: cur?.end ?? null, planName: cur ? PLAN_DEFS[cur.planIdx].name : null });
  }
  await flush(db, stmts);

  // Follow-ups and contact history
  const fu: InStatement[] = [];
  const expiring = memberInfo.filter((m) => m.target === "expiring");
  const expiredRecent = memberInfo.filter((m) => m.target === "expired" && m.end && diffDays(today, m.end) <= 25);
  const doneCandidates = memberInfo.filter((m) => m.target === "active");

  expiring.slice(0, 9).forEach((m, i) => {
    fu.push({
      sql: "INSERT INTO followups (club_id, member_id, reason, note, due_on, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, m.id, "renewal", `Renewal due ${fmtShort(m.end)}`, addDaysStr(today, i % 3), isoAgo(2)],
    });
  });
  expiredRecent.slice(0, 7).forEach((m, i) => {
    fu.push({
      sql: "INSERT INTO followups (club_id, member_id, reason, note, due_on, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, m.id, "expired", "Ask if they want to restart", addDaysStr(today, -(i % 4)), isoAgo(5)],
    });
  });
  doneCandidates.slice(0, 5).forEach((m, i) => {
    fu.push({
      sql: "INSERT INTO followups (club_id, member_id, reason, note, due_on, status, outcome, created_at, done_at) VALUES (?,?,?,?,?,'done',?,?,?)",
      args: [clubId, m.id, "renewal", "Renewal reminder", addDaysStr(today, -(3 + i)), OUTCOMES[i % OUTCOMES.length], isoAgo(8 + i), isoAgo(3 + i)],
    });
  });
  [...expiring, ...expiredRecent].slice(0, 14).forEach((m, i) => {
    fu.push({
      sql: "INSERT INTO contact_log (club_id, member_id, channel, note, staff_id, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, m.id, i % 3 === 0 ? "call" : "whatsapp", i % 3 === 0 ? "Called, no answer" : null, staffIds[i % staffIds.length], isoAgo(1 + (i % 5), i)],
    });
  });

  // Enquiries
  const leadStatuses = ["new", "new", "new", "new", "new", "new", "contacted", "contacted", "contacted", "contacted", "contacted", "contacted", "trial", "trial", "trial", "trial", "joined", "joined", "joined", "joined", "lost", "lost", "lost"];
  const leadIds: number[] = [];
  for (let i = 0; i < cfg.leads; i++) {
    const female = rnd() < 0.5;
    const status = leadStatuses[i % leadStatuses.length];
    const created = isoAgo(Math.floor(rnd() * 75));
    const id = ++lid;
    leadIds.push(id);
    fu.push({
      sql: "INSERT INTO leads (id, club_id, name, phone, source, interest, status, notes, member_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      args: [
        id, clubId, `${pick(female ? FEMALE : MALE)} ${pick(LAST)}`,
        `0${1 + Math.floor(rnd() * 9)}${String(Math.floor(rnd() * 1e8)).padStart(8, "0")}`,
        SOURCES[weighted(SOURCES.map((s) => s[1]))][0], pick(INTERESTS), status,
        status === "lost" ? "Found a gym closer to home" : null,
        status === "joined" ? memberInfo[Math.floor(rnd() * memberInfo.length)].id : null,
        created, created,
      ],
    });
  }
  leadIds.slice(0, 12).forEach((id, i) => {
    const st = leadStatuses[i % leadStatuses.length];
    if (st === "joined" || st === "lost") return;
    fu.push({
      sql: "INSERT INTO followups (club_id, lead_id, reason, note, due_on, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, id, "enquiry", st === "trial" ? "Check how the trial went" : "Invite for a free trial", addDaysStr(today, (i % 5) - 1), isoAgo(3)],
    });
  });
  await flush(db, fu);

  if (cfg.slug === DEMO_CLUB_SLUG) await seedDemoGroups(db, clubId);
}

/**
 * Two sample groups for the demo gym, so the Groups page isn't empty on a fresh install. "Morning batch" has a made-up
 * WhatsApp link (it leads nowhere) and some members already invited or joined; the other one has no link yet, which
 * shows the set-up steps. Does nothing when the club already has groups.
 */
export async function seedDemoGroups(db: Client, clubId: number) {
  const have = await db.execute({ sql: "SELECT COUNT(*) FROM member_groups WHERE club_id = ?", args: [clubId] });
  if (Number(have.rows[0][0]) > 0) return;

  const today = todayStr();
  const now = Date.now();
  const ago = (days: number) => new Date(now - days * 86400000).toISOString();
  const running = "EXISTS (SELECT 1 FROM memberships ms WHERE ms.member_id = m.id AND ms.status = 'active' AND ms.end_date >= ?)";
  const pickMembers = async (extra: string, n: number) =>
    (
      await db.execute({
        sql: `SELECT m.id FROM members m WHERE m.club_id = ? AND ${running} ${extra} ORDER BY m.id LIMIT ?`,
        args: [clubId, today, n],
      })
    ).rows.map((r) => Number(r[0]));
  const addGroup = async (name: string, description: string, link: string | null, createdDaysAgo: number) =>
    Number(
      (
        await db.execute({
          sql: "INSERT INTO member_groups (club_id, name, description, wa_link, invite_message, created_at) VALUES (?,?,?,?,?,?)",
          args: [clubId, name, description, link, null, ago(createdDaysAgo)],
        })
      ).lastInsertRowid,
    );

  const morning = await pickMembers("", 14);
  // Every fifth running member (by member number); a person may be in both sample groups.
  const challenge = await pickMembers("AND m.id % 5 = 2", 9);
  const morningId = await addGroup(
    "Morning batch",
    "6 to 8 am regulars. Timing changes and class reminders go here.",
    "https://chat.whatsapp.com/DemoMorningBatch2026x",
    6,
  );
  const challengeId = await addGroup("Weight-loss challenge", "8-week challenge. Add the invite link once the WhatsApp group is ready.", null, 2);

  const link = "INSERT INTO member_group_members (group_id, member_id, added_at, invited_at, joined_at) VALUES (?,?,?,?,?)";
  const stmts: InStatement[] = [
    // The first 6 of the morning batch were invited 5 days ago, and the first 3 of those have joined.
    ...morning.map((id, i) => ({ sql: link, args: [morningId, id, ago(6), i < 6 ? ago(5) : null, i < 3 ? ago(4) : null] })),
    ...challenge.map((id) => ({ sql: link, args: [challengeId, id, ago(2), null, null] })),
  ];
  await flush(db, stmts);
}
