import { connection } from "next/server";
import { NextResponse } from "next/server";
import { fail, handleError, json } from "@/lib/http";
import { resolveEventId, runTick } from "@/lib/service";

/**
 * GET /api/events/:id/report — the Final headcount email for an event.
 * 200 with subject/body once the window has closed; 202 with closes_at while still collecting.
 * ?format=text returns just the email body as text/plain.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/events/[id]/report">) {
  await connection();
  try {
    const { id } = await ctx.params;
    const uuid = await resolveEventId(decodeURIComponent(id));
    if (!uuid) return fail(404, "not_found", `No event found for "${id}".`);
    const { state } = await runTick(uuid);
    const e = state.event;
    const s = e.summary;
    if (!s) {
      return json({ ok: true, ready: false, status: e.status, event_id: e.event_code, closes_at: e.closes_at, message: "The RSVP window is still open; the Final headcount is sent when it closes." }, 202);
    }
    if (new URL(req.url).searchParams.get("format") === "text") {
      return new NextResponse(`Subject: ${s.subject}\nTo: ${e.host_email}\n\n${s.body}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    }
    return json({ ok: true, ready: true, event_id: e.event_code, to: e.host_email, subject: s.subject, body: s.body, lines: s.lines, total_headcount: s.total_headcount, dietary: s.dietary, counts: s.counts, escalated_vips: s.escalated_vips, waitlisted: s.waitlisted, closed_at: e.closed_at });
  } catch (e) {
    return handleError(e);
  }
}
