import { getSession } from "@backend/auth";
import { exec, q1 } from "@backend/db";
import { nowIso } from "@backend/time";

// Records that staff tapped WhatsApp or Call for a member/enquiry, so "last contacted" stays accurate.
export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return Response.json({ ok: false }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    memberId?: number;
    leadId?: number;
    channel?: string;
    template?: string;
  } | null;
  if (!body || (body.channel !== "whatsapp" && body.channel !== "call")) {
    return Response.json({ ok: false }, { status: 400 });
  }

  const memberId = Number(body.memberId) || null;
  const leadId = Number(body.leadId) || null;
  if (memberId && !(await q1("SELECT 1 AS ok FROM members WHERE id = ? AND club_id = ?", [memberId, s.clubId]))) {
    return Response.json({ ok: false }, { status: 404 });
  }
  if (leadId && !(await q1("SELECT 1 AS ok FROM leads WHERE id = ? AND club_id = ?", [leadId, s.clubId]))) {
    return Response.json({ ok: false }, { status: 404 });
  }
  if (!memberId && !leadId) return Response.json({ ok: false }, { status: 400 });

  await exec(
    "INSERT INTO contact_log (club_id, member_id, lead_id, channel, note, staff_id, created_at) VALUES (?,?,?,?,?,?,?)",
    [s.clubId, memberId, leadId, body.channel, body.template ? `Template: ${String(body.template).slice(0, 40)}` : null, s.staffId, nowIso()],
  );
  return Response.json({ ok: true });
}
