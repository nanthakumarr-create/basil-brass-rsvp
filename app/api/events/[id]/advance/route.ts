import { connection } from "next/server";
import { ALLOW_TIME_TRAVEL } from "@/lib/config";
import { fail, first, handleError, json, readFields } from "@/lib/http";
import { advanceClock, eventView, resolveEventId } from "@/lib/service";

/**
 * POST /api/events/:id/advance — DEMO/TEST ONLY: move this event's clock forward.
 * {minutes: 15} | {to: "next"} (next reminder or close) | {to: "close"}.
 * Only this event's clock moves; the real timer keeps running for every other event.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/events/[id]/advance">) {
  await connection();
  if (!ALLOW_TIME_TRAVEL) return fail(403, "disabled", "Time travel is disabled on this deployment.");
  try {
    const { id } = await ctx.params;
    const uuid = await resolveEventId(decodeURIComponent(id));
    if (!uuid) return fail(404, "not_found", `No event found for "${id}".`);
    const f = await readFields(req);
    const to = (first(f, "to") ?? "").toLowerCase();
    const minutes = Number(first(f, "minutes") ?? 0);
    if (to !== "next" && to !== "close" && !(minutes > 0)) return fail(400, "missing_fields", 'Send {"minutes": 15}, {"to": "next"} or {"to": "close"}.');
    const r = await advanceClock(uuid, { minutes, toNext: to === "next", toClose: to === "close" });
    return json({
      ok: true,
      advanced_minutes: Math.round((r.advanced_ms / 60000) * 100) / 100,
      emails_sent: r.mails.map((m) => ({ kind: m.kind, guest_id: m.guest_id, to: m.to_email, subject: m.subject })),
      event: eventView(r.state),
    });
  } catch (e) {
    return handleError(e);
  }
}
