import "server-only";
import { after } from "next/server";
import { Resend } from "resend";
import { GOOGLE_MAILER_SECRET, GOOGLE_MAILER_URL, MAIL_FROM, MAIL_REDIRECT_TO, isTestAddress, mailMode } from "./config";
import { db } from "./db";
import { HOST_KINDS, type MailKind } from "./types";

// Decides, per email, where it really goes, then sends it.
// smart (default): real addresses get the real email; dummy/test addresses (example.com, *.test, ...)
//   are redirected to MAIL_REDIRECT_TO with a TEST MODE note, so nothing is lost and nobody random is emailed.
// Transport: the Google Apps Script bridge (sends from the owner's Google account to anyone) when
//   GOOGLE_MAILER_URL is set; otherwise Resend.

interface Row {
  id: string;
  kind: MailKind;
  to_email: string;
  subject: string;
  body: string;
}

/** Where this email should really be delivered, or null to only log it. Exported for tests. */
export function route(kind: MailKind, to: string, mode = mailMode(), redirectTo = MAIL_REDIRECT_TO): { target: string; redirected: boolean } | null {
  if (mode === "outbox") return null;
  if (mode === "live") return { target: to, redirected: false };
  if (mode === "smart") {
    if (!isTestAddress(to)) return { target: to, redirected: false };
    return redirectTo ? { target: redirectTo, redirected: true } : null;
  }
  // redirect: host emails only, to the owner
  return HOST_KINDS.includes(kind) && redirectTo ? { target: redirectTo, redirected: true } : null;
}

export function mailTransport(): "google" | "resend" | "none" {
  if (GOOGLE_MAILER_URL && GOOGLE_MAILER_SECRET) return "google";
  return process.env.RESEND_API_KEY ? "resend" : "none";
}

/** Calls the Google Apps Script bridge. */
export async function googleMailer<T = Record<string, unknown>>(payload: Record<string, unknown>, timeoutMs = 25000): Promise<T & { ok: boolean; error?: string }> {
  const res = await fetch(GOOGLE_MAILER_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, secret: GOOGLE_MAILER_SECRET }),
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { ok: false, error: `Google mailer returned HTTP ${res.status}: ${text.slice(0, 160)}` } as T & { ok: boolean; error?: string };
  }
}

async function sendOne(to: string, subject: string, body: string): Promise<{ id: string | null }> {
  const t = mailTransport();
  if (t === "google") {
    const r = await googleMailer({ action: "send", to, subject, body });
    if (!r.ok) throw new Error(r.error || "Google mailer failed");
    return { id: null };
  }
  if (t === "resend") {
    const { data, error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: MAIL_FROM, to, subject, text: body });
    if (error) throw new Error(error.message);
    return { id: data?.id ?? null };
  }
  throw new Error("No mail transport configured (set GOOGLE_MAILER_URL + GOOGLE_MAILER_SECRET, or RESEND_API_KEY)");
}

async function deliverOne(r: Row) {
  const where = route(r.kind, r.to_email);
  if (!where) return;
  const body = where.redirected ? `[TEST MODE - this email was addressed to ${r.to_email}, a test address; redirected to the project owner.]

${r.body}` : r.body;
  try {
    const { id } = await sendOne(where.target, r.subject, body);
    await db().from("bb_outbox").update({ delivery: "sent", delivered_to: where.target, provider_id: id, error: null }).eq("id", r.id);
  } catch (e) {
    await db()
      .from("bb_outbox")
      .update({ delivery: "failed", delivered_to: where.target, error: e instanceof Error ? e.message : String(e) })
      .eq("id", r.id);
  }
}

export async function deliver(rows: Row[], opts: { simulated?: boolean } = {}) {
  if (opts.simulated || !rows.length) return;
  const queue = [...rows];
  const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) await deliverOne(r);
  });
  await Promise.all(workers);
}

/**
 * Sends after the HTTP response has gone out (next/server `after`), so API calls answer fast and
 * Google's ~1-2 s per email never delays a reply, upload or timer step. Outside a request it just awaits.
 */
export async function deliverSoon(rows: Row[], opts: { simulated?: boolean } = {}) {
  if (opts.simulated || !rows.length) return;
  try {
    after(() => deliver(rows, opts));
  } catch {
    await deliver(rows, opts);
  }
}
