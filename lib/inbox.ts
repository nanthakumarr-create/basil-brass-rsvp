import "server-only";
import { googleMailer, mailTransport } from "./mailer";
import { receiveReply } from "./service";

interface InboxMessage {
  id: string;
  from: string;
  subject: string;
  text: string;
  date: string;
}

export interface InboxResult {
  id: string;
  from: string;
  event?: string;
  guest?: string;
  applied_as?: string;
  error?: string;
}

/**
 * Real email replies: asks the Google mail bridge for unread guest replies (threads the app started,
 * [EV-xx] subjects) and records each one exactly like POST /api/inbound would.
 * Runs on every /api/tick (pg_cron, every 30 s). No-op when the Google bridge isn't configured.
 */
export async function pollInbox(): Promise<{ enabled: boolean; results: InboxResult[]; error?: string }> {
  if (mailTransport() !== "google") return { enabled: false, results: [] };
  let r: { ok: boolean; error?: string; messages?: InboxMessage[] };
  try {
    r = await googleMailer<{ messages?: InboxMessage[] }>({ action: "poll" }, 30000);
  } catch (e) {
    return { enabled: true, results: [], error: e instanceof Error ? e.message : String(e) };
  }
  if (!r.ok) return { enabled: true, results: [], error: r.error };

  const results: InboxResult[] = [];
  for (const m of r.messages ?? []) {
    const email = (m.from.match(/<([^>]+)>/)?.[1] ?? m.from).trim().toLowerCase();
    const eventRef = m.subject.match(/\[([A-Za-z0-9_-]+)\]/)?.[1] ?? null;
    try {
      const out = await receiveReply({ eventRef, email, text: m.text, channel: "email" });
      results.push({ id: m.id, from: email, event: out.event.event_code, guest: out.guest.guest_id, applied_as: out.applied_as });
    } catch (e) {
      results.push({ id: m.id, from: email, event: eventRef ?? undefined, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { enabled: true, results };
}
