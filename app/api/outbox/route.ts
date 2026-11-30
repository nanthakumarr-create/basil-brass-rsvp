import { connection } from "next/server";
import { handleError, json } from "@/lib/http";
import { db } from "@/lib/db";
import { resolveEventId } from "@/lib/service";

/** GET /api/outbox — every email the system has sent or logged. ?event=EV-01|uuid &kind=final &limit=200 */
export async function GET(req: Request) {
  await connection();
  try {
    const p = new URL(req.url).searchParams;
    const limit = Math.min(1000, Math.max(1, Number(p.get("limit") ?? 200) || 200));
    let q = db().from("bb_outbox").select("id,seq,event_id,guest_id,kind,to_email,subject,body,created_at,virtual_at,delivery,delivered_to,error").order("seq", { ascending: false }).limit(limit);
    const ev = p.get("event") ?? p.get("event_id");
    if (ev) {
      const uuid = await resolveEventId(ev);
      if (!uuid) return json({ ok: true, emails: [] });
      q = q.eq("event_id", uuid);
    }
    const kind = p.get("kind");
    if (kind) q = q.eq("kind", kind);
    const { data, error } = await q;
    if (error) throw error;
    return json({ ok: true, count: data?.length ?? 0, emails: data ?? [] });
  } catch (e) {
    return handleError(e);
  }
}
