import { connection } from "next/server";
import { cors, fail, first, handleError, json, readFields } from "@/lib/http";
import { guestView, receiveReply } from "@/lib/service";

export const maxDuration = 60;
export const OPTIONS = cors;

/**
 * POST /api/reply — a guest's free-text reply (plain HTTP intake).
 * Accepts JSON, form or query fields. Field names are tolerant:
 *   event:  event_id | event | event_code | event_uuid   (e.g. "EV-01"; latest upload with that code)
 *   guest:  guest_id | guest | id   or   email | from | sender
 *   text:   text | reply | body | message | response
 */
export async function POST(req: Request) {
  await connection();
  try {
    const f = await readFields(req);
    const text = first(f, "text", "reply", "body", "message", "response", "reply_text", "content");
    const eventRef = first(f, "event_id", "event", "event_code", "event_uuid", "eventId");
    const guestId = first(f, "guest_id", "guest", "guestId", "id");
    let email = first(f, "email", "from", "sender", "from_email", "guest_email");
    if (email) email = (email.match(/<([^>]+)>/)?.[1] ?? email).trim().toLowerCase();
    let ev = eventRef;
    if (!ev) {
      const subj = first(f, "subject");
      ev = subj?.match(/\[([A-Za-z0-9_-]+)\]/)?.[1] ?? null;
    }

    const missing = [!text && "text", !guestId && !email && "guest_id or email"].filter(Boolean);
    if (missing.length) return fail(400, "missing_fields", `Missing ${missing.join(" and ")}.`, { example: { event_id: "EV-01", guest_id: "G001", text: "Yes, I'll bring my wife. She's vegetarian." } });

    const r = await receiveReply({ eventRef: ev, guestId, email, text: text!, channel: "http" });
    return json({
      ok: true,
      event_id: r.event.event_code,
      event_uuid: r.event.id,
      event_status: r.event.status,
      guest_id: r.guest.guest_id,
      ai: { classification: r.classification, model: r.classifier, error: r.ai_error },
      applied_as: r.applied_as,
      note: r.note,
      guest: guestView(r.guest),
      emails_triggered: r.emails,
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function GET() {
  return json({
    ok: true,
    usage: "POST JSON {event_id, guest_id | email, text}",
    example: { event_id: "EV-01", guest_id: "G001", text: "Yes, will bring my wife. She's vegetarian." },
  });
}
