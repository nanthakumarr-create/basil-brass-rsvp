import { connection } from "next/server";
import { cors, fail, first, handleError, json, readFields } from "@/lib/http";
import { receiveReply } from "@/lib/service";

export const maxDuration = 60;
export const OPTIONS = cors;

/**
 * POST /api/inbound — inbound-email webhook (the email channel).
 * Works with:
 *  - Resend "email.received" webhooks ({type, data:{email_id, from, subject}}): body fetched from Resend's API
 *  - generic parsers (SendGrid / Mailgun / Postmark style): from|sender|From, subject|Subject, text|plain|TextBody|body-plain
 * The event is read from the [EV-xx] tag in the subject; the guest from the sender address.
 */
export async function POST(req: Request) {
  await connection();
  try {
    const raw = await req.clone().text().catch(() => "");
    let payload: Record<string, unknown> | null = null;
    try {
      payload = raw.trim().startsWith("{") ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    let from: string | null = null;
    let subject: string | null = null;
    let text: string | null = null;

    const data = (payload?.data ?? null) as Record<string, unknown> | null;
    if (payload?.type === "email.received" && data) {
      from = typeof data.from === "string" ? data.from : null;
      subject = typeof data.subject === "string" ? data.subject : null;
      text = typeof data.text === "string" ? data.text : null;
      if (!text && typeof data.email_id === "string" && process.env.RESEND_API_KEY) {
        const res = await fetch(`https://api.resend.com/emails/receiving/${data.email_id}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
        if (res.ok) {
          const full = (await res.json()) as { text?: string; html?: string };
          text = full.text ?? (full.html ? full.html.replace(/<[^>]+>/g, " ") : null);
        }
      }
    } else {
      const f = await readFields(req);
      from = first(f, "from", "From", "sender", "envelope.from", "FromFull.Email");
      subject = first(f, "subject", "Subject");
      text = first(f, "text", "plain", "TextBody", "body-plain", "stripped-text", "body", "StrippedTextReply");
    }

    const email = from ? (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase() : null;
    if (!email) return fail(400, "missing_sender", "Could not find the sender's email address in the webhook.");
    if (!text) return fail(400, "missing_text", "The email has no text body.");
    const eventRef = subject?.match(/\[([A-Za-z0-9_-]+)\]/)?.[1] ?? null;

    const r = await receiveReply({ eventRef, email, text, channel: "email" });
    return json({ ok: true, channel: "email", event_id: r.event.event_code, guest_id: r.guest.guest_id, ai: r.classification, applied_as: r.applied_as, emails_triggered: r.emails });
  } catch (e) {
    return handleError(e);
  }
}
