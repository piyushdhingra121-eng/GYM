import { getSession } from "@backend/auth";
import { q1 } from "@backend/db";

// Member photos are private to the club: only signed-in staff of the same club can load them.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const row = await q1<{ mime: string; data: string }>(
    `SELECT p.mime, p.data FROM member_photos p
     JOIN members m ON m.id = p.member_id WHERE p.member_id = ? AND m.club_id = ?`,
    [Number(id), s.clubId],
  );
  if (!row) return new Response("Not found", { status: 404 });
  const bytes = new Uint8Array(Buffer.from(row.data, "base64"));
  return new Response(bytes, {
    headers: {
      "content-type": row.mime,
      // The URL carries ?v=<version>, so a changed photo gets a new URL.
      "cache-control": "private, max-age=31536000, immutable",
    },
  });
}
