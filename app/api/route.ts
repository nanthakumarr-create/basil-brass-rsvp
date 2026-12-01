import { appUrl, defaultSettings } from "@/lib/config";
import { json } from "@/lib/http";

/** GET /api — machine-readable index of every endpoint (for test scripts). */
export function GET() {
  const b = appUrl();
  return json({
    ok: true,
    app: "Basil & Brass RSVP Desk",
    docs: `${b}/docs`,
    settings: defaultSettings(),
    endpoints: {
      upload: { method: "POST", url: `${b}/api/events`, body: "multipart/form-data with the .xlsx in any field (e.g. file), OR the raw .xlsx bytes, OR JSON {event:{...}, guests:[...], replies?:[...]}", query: "mode=live (default) | simulate", notes: "Invalid file -> 422 with errors[] and emails_sent_to_guests: 0. A 'Replies' sheet (guest_id | reply | minute) runs the whole window instantly and returns final_headcount." },
      reply: { method: "POST", url: `${b}/api/reply`, body: "JSON or form: event_id (e.g. EV-01) + guest_id or email + text|reply|body|message" },
      inbound_email: { method: "POST", url: `${b}/api/inbound`, body: "Inbound-email webhook (Resend email.received, SendGrid/Mailgun/Postmark fields). Event from [EV-xx] in subject, guest from sender." },
      report: { method: "GET", url: `${b}/api/events/{event_id}/report`, notes: "202 while the window is open; 200 with subject/body/lines/total_headcount/dietary when closed. ?format=text for the raw email." },
      event: { method: "GET", url: `${b}/api/events/{event_id}` },
      advance_clock: { method: "POST", url: `${b}/api/events/{event_id}/advance`, body: '{"minutes":15} | {"to":"next"} | {"to":"close"}' },
      outbox: { method: "GET", url: `${b}/api/outbox?event={event_id}&kind=final` },
      tick: { method: "GET", url: `${b}/api/tick` },
      health: { method: "GET", url: `${b}/api/health` },
    },
  });
}
