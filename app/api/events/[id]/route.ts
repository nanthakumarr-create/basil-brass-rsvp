import { connection } from "next/server";
import { fail, handleError, json } from "@/lib/http";
import { eventView, guestView, resolveEventId, runTick } from "@/lib/service";
import { db } from "@/lib/db";

/** GET /api/events/:id — live state of one event. :id = uuid or event code (EV-01). Runs the timer first. */
export async function GET(_req: Request, ctx: RouteContext<"/api/events/[id]">) {
  await connection();
  try {
    const { id } = await ctx.params;
    const uuid = await resolveEventId(decodeURIComponent(id));
    if (!uuid) return fail(404, "not_found", `No event found for "${id}".`);
    const { state } = await runTick(uuid);
    const { data: mails } = await db().from("bb_outbox").select("kind,guest_id,to_email,subject,created_at,virtual_at,delivery").eq("event_id", uuid).order("seq");
    return json({ ok: true, event: eventView(state), guests: state.guests.map(guestView), emails: mails ?? [] });
  } catch (e) {
    return handleError(e);
  }
}
