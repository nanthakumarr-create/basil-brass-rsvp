import { applyReply, nextDueAt, start, tick } from "./engine";
import type { ClassifyResult } from "./classify";
import type { EventSettings, EventState, GuestRow, OutMail, ReplyLog } from "./types";
import type { ParsedEvent, ParsedGuest, ParsedReply } from "./validate";

// Runs a whole event on a virtual clock, in memory, using the SAME engine as the live app.
// Used by automated test runs (one request in, Final headcount out) and by unit tests.

const MIN = 60_000;

export function newState(ev: ParsedEvent, guests: ParsedGuest[], settings: EventSettings, t0: number, extra: Partial<EventState["event"]> = {}): EventState {
  const id = crypto.randomUUID();
  return {
    event: {
      id,
      event_code: ev.event_code,
      event_name: ev.event_name,
      venue_capacity: ev.venue_capacity,
      host_email: ev.host_email,
      reminder_gap_minutes: ev.reminder_gap_minutes,
      rsvp_window_minutes: ev.rsvp_window_minutes,
      first_email_at: new Date(t0).toISOString(),
      closes_at: new Date(t0 + ev.rsvp_window_minutes * MIN).toISOString(),
      status: "collecting",
      closed_at: null,
      clock_offset_ms: 0,
      version: 0,
      settings,
      warnings: [],
      summary: null,
      source_filename: null,
      created_at: new Date(t0).toISOString(),
      ...extra,
    },
    guests: guests.map(
      (g): GuestRow => ({
        id: crypto.randomUUID(),
        event_id: id,
        row_no: g.row_no,
        guest_id: g.guest_id,
        name: g.name,
        email: g.email,
        vip: g.vip,
        rsvp: "pending",
        plus_ones: 0,
        dietary: [],
        replied_at: null,
        last_reply_at: null,
        reminders_sent: 0,
        last_reminder_at: null,
        clarification_sent: false,
        clarification_sent_at: null,
        opted_out: false,
        final_status: null,
        final_count: null,
        escalated: false,
        waitlist_notified: false,
      }),
    ),
  };
}

export function findGuest(state: EventState, ref: { guest_id?: string | null; email?: string | null }): GuestRow | undefined {
  const gid = ref.guest_id?.trim().toUpperCase();
  const em = ref.email?.trim().toLowerCase();
  return state.guests.find((g) => (gid && g.guest_id.toUpperCase() === gid) || (em && g.email === em));
}

export interface SimResult {
  state: EventState;
  mails: OutMail[];
  replies: ReplyLog[];
  unmatched: { row_no: number; guest_id: string | null; email: string | null; reason: string }[];
}

/**
 * replies: in the order given. `minute` = minutes after the first email; if missing,
 * replies arrive in order, a few seconds apart, right after the invitations.
 */
export async function runSimulation(
  initial: EventState,
  replies: ParsedReply[],
  classify: (text: string) => Promise<ClassifyResult>,
): Promise<SimResult> {
  const t0 = Date.parse(initial.event.first_email_at);
  const closes = Date.parse(initial.event.closes_at);
  const mails: OutMail[] = [];
  const logs: ReplyLog[] = [];
  const unmatched: SimResult["unmatched"] = [];

  let state = initial;
  const s0 = start(state, t0);
  state = s0.state;
  mails.push(...s0.mails);

  // Classify all replies up front (in parallel, max 6 at a time). AI never sees the schedule.
  const results: ClassifyResult[] = new Array(replies.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, replies.length) }, async () => {
      while (next < replies.length) {
        const i = next++;
        results[i] = await classify(replies[i].text);
      }
    }),
  );

  const timed = replies
    .map((r, i) => ({ r, i, at: r.minute !== null && r.minute !== undefined ? t0 + r.minute * MIN : t0 + (i + 1) * 1000 }))
    .sort((a, b) => a.at - b.at || a.i - b.i);

  const runTicksUntil = (until: number) => {
    for (let guard = 0; guard < 10_000; guard++) {
      const due = nextDueAt(state);
      if (due === null || due > until) return;
      const step = tick(state, due);
      state = step.state;
      mails.push(...step.mails);
      if (!step.changed) return;
    }
  };

  for (const { r, i, at } of timed) {
    runTicksUntil(at);
    const g = findGuest(state, r);
    if (!g) {
      unmatched.push({ row_no: r.row_no, guest_id: r.guest_id, email: r.email, reason: "No guest with that guest_id or email." });
      continue;
    }
    const res = results[i];
    const step = applyReply(state, g.id, res.classification, at, { channel: "simulation", raw_text: r.text, from_email: g.email, classifier: res.classifier });
    state = step.state;
    mails.push(...step.mails);
    logs.push(...step.replies);
  }
  runTicksUntil(closes);
  if (state.event.status === "collecting") {
    const step = tick(state, closes);
    state = step.state;
    mails.push(...step.mails);
  }
  return { state, mails, replies: logs, unmatched };
}
