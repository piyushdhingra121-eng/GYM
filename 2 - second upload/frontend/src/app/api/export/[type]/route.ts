import { getContext } from "@backend/auth";
import { q } from "@backend/db";
import { loadMembers } from "@backend/queries";
import { can } from "@backend/types";
import { todayStr } from "@backend/time";

// CSV downloads for owners and managers: /api/export/members and /api/export/payments

function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  // Spreadsheet apps run cells that start with these characters as formulas, so neutralise them.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const toCsv = (rows: unknown[][]) => "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export async function GET(_req: Request, ctx: { params: Promise<{ type: string }> }) {
  const { type } = await ctx.params;
  const { user, club } = await getContext();
  if (!can(user.role, "export")) return new Response("Not allowed", { status: 403 });
  const today = todayStr(club.timezone);

  let rows: unknown[][];
  if (type === "members") {
    const members = await loadMembers(club.id, today);
    rows = [
      ["Member no", "Name", "Phone", "WhatsApp", "Email", "Status", "Plan", "Start date", "End date", "Days left", "Joined on"],
      ...members.map((m) => [m.member_no, m.name, m.phone, m.whatsapp, m.email, m.state, m.plan_name, m.start_date, m.end_date, m.days_left, m.joined_on]),
    ];
  } else if (type === "payments") {
    const pays = await q<{ paid_on: string; member_no: string; name: string; amount: number; method: string; kind: string; status: string }>(
      `SELECT p.paid_on, m.member_no, m.name, p.amount, p.method, p.kind, p.status
       FROM payments p JOIN members m ON m.id = p.member_id
       WHERE p.club_id = ? ORDER BY p.paid_on DESC, p.id DESC`,
      [club.id],
    );
    rows = [
      ["Date", "Member no", "Member", `Amount (${club.currency})`, "Method", "Type", "Status"],
      ...pays.map((p) => [p.paid_on, p.member_no, p.name, (Number(p.amount) / 100).toFixed(2), p.method, p.kind, p.status]),
    ];
  } else {
    return new Response("Unknown export", { status: 404 });
  }

  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${type}-${today}.csv"`,
      "cache-control": "no-store",
    },
  });
}
