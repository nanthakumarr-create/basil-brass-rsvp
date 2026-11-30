import "server-only";
import { Resend } from "resend";
import { MAIL_FROM, MAIL_REDIRECT_TO, mailMode } from "./config";
import { db } from "./db";
import { HOST_KINDS, type MailKind } from "./types";

// Decides, per email, whether it is only logged to the Outbox or really delivered.
// Test mode ("redirect", default): guest emails (dummy addresses) are logged only;
// host emails are really delivered, but to MAIL_REDIRECT_TO (the student's own inbox).

interface Row {
  id: string;
  kind: MailKind;
  to_email: string;
  subject: string;
  body: string;
}

export async function deliver(rows: Row[], opts: { simulated?: boolean } = {}) {
  const mode = mailMode();
  if (mode === "outbox" || opts.simulated || !rows.length) return;
  const key = process.env.RESEND_API_KEY;
  const resend = key ? new Resend(key) : null;

  for (const r of rows) {
    let target: string | null = null;
    let body = r.body;
    if (mode === "live") target = r.to_email;
    else if (HOST_KINDS.includes(r.kind) && MAIL_REDIRECT_TO) {
      target = MAIL_REDIRECT_TO;
      body = `[TEST MODE - this email was addressed to ${r.to_email}; redirected to the project owner.]\n\n${body}`;
    }
    if (!target) continue;
    if (!resend) {
      await db().from("bb_outbox").update({ delivery: "failed", error: "RESEND_API_KEY not set" }).eq("id", r.id);
      continue;
    }
    try {
      const { data, error } = await resend.emails.send({ from: MAIL_FROM, to: target, subject: r.subject, text: body });
      await db()
        .from("bb_outbox")
        .update(error ? { delivery: "failed", delivered_to: target, error: error.message } : { delivery: "sent", delivered_to: target, provider_id: data?.id ?? null })
        .eq("id", r.id);
    } catch (e) {
      await db().from("bb_outbox").update({ delivery: "failed", delivered_to: target, error: e instanceof Error ? e.message : String(e) }).eq("id", r.id);
    }
  }
}
