import { countDietary } from "./dietary";
import {
  clarifyMail,
  escalationMail,
  finalSubject,
  inviteMail,
  reminderMail,
  waitlistMail,
} from "./emails";
import type {
  Classification,
  EventState,
  FinalLine,
  FinalStatus,
  FinalSummary,
  GuestRow,
  MailKind,
  OutMail,
  ReplyLog,
  StepResult,
} from "./types";

// ─────────────────────────────────────────────────────────────────────────────
// The rules engine. PURE: (state, time, input) -> (new state, emails, logs).
// No AI, no database, no clock. Every brief rule lives here.
// ─────────────────────────────────────────────────────────────────────────────

const MIN = 60_000;

function uid() {
  return crypto.randomUUID();
}
function clone(s: EventState): EventState {
  return { event: { ...s.event, settings: { ...s.event.settings } }, guests: s.guests.map((g) => ({ ...g, dietary: [...g.dietary] })) };
}
function mail(kind: MailKind, g: GuestRow | null, to: string, m: { subject: string; body: string }, at: number): OutMail {
  return { id: uid(), guest_uuid: g?.id ?? null, guest_id: g?.guest_id ?? null, kind, to_email: to, subject: m.subject, body: m.body, virtual_at: new Date(at).toISOString() };
}

/** Times (ms) at which reminder n (1-based) becomes due for a guest. */
export function reminderDueAt(state: EventState, g: GuestRow, n: number): number {
  const first = Date.parse(state.event.first_email_at);
  const gap = state.event.reminder_gap_minutes * MIN;
  const scheduled = first + n * gap;
  // If the timer ran late, still keep a full gap after the previous reminder.
  const afterPrev = g.last_reminder_at ? Date.parse(g.last_reminder_at) + gap : 0;
  return Math.max(scheduled, afterPrev);
}

// RULE 1 — email every guest once at the start.
export function start(state: EventState, now: number): StepResult {
  const s = clone(state);
  const mails = s.guests.map((g) => mail("invite", g, g.email, inviteMail(s.event, g), now));
  return { state: s, mails, replies: [], changed: true };
}

// RULES 2, 7, 9, 10 — reminders, and closing the window.
export function tick(state: EventState, now: number): StepResult {
  const s = clone(state);
  const mails: OutMail[] = [];
  if (s.event.status !== "collecting") return { state: s, mails, replies: [], changed: false };

  const closes = Date.parse(s.event.closes_at);
  const max = s.event.settings.max_reminders;

  for (const g of s.guests) {
    // Only guests who have never replied get reminders. Declined, opted-out and
    // unclear (already got their clarification) guests never do.
    if (g.rsvp !== "pending" || g.opted_out || g.reminders_sent >= max) continue;
    const n = g.reminders_sent + 1;
    const due = reminderDueAt(s, g, n);
    // Only while the window is still open: a late timer must never send a reminder at/after close.
    if (due <= now && due < closes && now < closes) {
      mails.push(mail("reminder", g, g.email, reminderMail(s.event, g, n, max), now));
      g.reminders_sent = n;
      g.last_reminder_at = new Date(now).toISOString();
    }
  }

  if (now >= closes) {
    const fin = finalize(s, now);
    return { state: fin.state, mails: [...mails, ...fin.mails], replies: [], changed: true };
  }
  return { state: s, mails, replies: [], changed: mails.length > 0 };
}

/** The time the next scheduled thing happens (reminder or close), for the dashboard and simulator. */
export function nextDueAt(state: EventState): number | null {
  if (state.event.status !== "collecting") return null;
  const closes = Date.parse(state.event.closes_at);
  let next = closes;
  for (const g of state.guests) {
    if (g.rsvp !== "pending" || g.opted_out || g.reminders_sent >= state.event.settings.max_reminders) continue;
    const due = reminderDueAt(state, g, g.reminders_sent + 1);
    if (due < closes) next = Math.min(next, due);
  }
  return next;
}

// RULES 3, 4 — apply one classified reply.
export function applyReply(
  state: EventState,
  guestUuid: string,
  c: Classification,
  now: number,
  meta: { channel: string; raw_text: string; from_email?: string | null; classifier: string },
): StepResult {
  const s = clone(state);
  const g = s.guests.find((x) => x.id === guestUuid);
  const log = (applied_as: string, note: string | null = null): ReplyLog => ({
    guest_uuid: g?.id ?? null,
    guest_id: g?.guest_id ?? null,
    received_at: new Date(now).toISOString(),
    channel: meta.channel,
    from_email: meta.from_email ?? null,
    raw_text: meta.raw_text,
    classification: c,
    classifier: meta.classifier,
    applied_as,
    note,
  });
  if (!g) return { state: s, mails: [], replies: [], changed: false };

  // After the window closes the host has the list; late replies are logged, not applied.
  if (s.event.status !== "collecting") {
    return { state: s, mails: [], replies: [log("ignored_window_closed", "Reply arrived after the RSVP window closed.")], changed: true };
  }

  const iso = new Date(now).toISOString();
  g.last_reply_at = iso;
  const mails: OutMail[] = [];
  const threshold = s.event.settings.confidence_threshold;
  let status = c.status;
  let note: string | null = null;
  if ((status === "attending" || status === "declined") && c.confidence < threshold) {
    note = `Model confidence ${c.confidence.toFixed(2)} is below ${threshold}; treated as unclear.`;
    status = "unclear";
  }

  switch (status) {
    case "stop_contact": {
      g.opted_out = true;
      if (g.rsvp === "attending") {
        note = "Asked not to be contacted; keeps the earlier 'attending' answer. No more emails.";
      } else {
        g.rsvp = "stop";
        g.plus_ones = 0;
        g.dietary = [];
      }
      if (!g.replied_at) g.replied_at = iso;
      return { state: s, mails, replies: [log(g.rsvp === "attending" ? "stop_contact_keeps_attending" : "stop_contact", note)], changed: true };
    }
    case "declined": {
      g.rsvp = "declined";
      g.plus_ones = 0;
      g.dietary = [];
      if (!g.replied_at) g.replied_at = iso;
      return { state: s, mails, replies: [log("declined", note)], changed: true };
    }
    case "attending": {
      // Queue position = time of the reply that made them attending.
      if (g.rsvp !== "attending") g.replied_at = iso;
      g.rsvp = "attending";
      g.plus_ones = c.plus_ones;
      g.dietary = c.dietary;
      return { state: s, mails, replies: [log("attending", note)], changed: true };
    }
    case "unclear":
    default: {
      if (g.rsvp === "declined" || g.rsvp === "stop" || g.opted_out) {
        // RULE 3 beats RULE 4: never email a guest who declined or opted out.
        return { state: s, mails, replies: [log("unclear_ignored", "Guest already declined or opted out; not contacted again.")], changed: true };
      }
      if (g.rsvp === "attending") {
        // A follow-up like "Thanks!" or "What's the dress code?" must not cost a confirmed guest their seat.
        // Only a clear new answer (yes / no / stop) changes a clear earlier answer.
        return { state: s, mails, replies: [log("unclear_ignored_kept_answer", "Guest had already said yes; this message didn't change that.")], changed: true };
      }
      if (!g.clarification_sent) {
        g.clarification_sent = true;
        g.clarification_sent_at = iso;
        g.rsvp = "unclear";
        g.plus_ones = 0;
        mails.push(mail("clarify", g, g.email, clarifyMail(s.event, g), now));
        return { state: s, mails, replies: [log("unclear_clarification_sent", note)], changed: true };
      }
      // Second unclear reply: exactly one clarification already used -> not attending.
      g.rsvp = "unclear_final";
      g.plus_ones = 0;
      g.dietary = [];
      return { state: s, mails, replies: [log("unclear_final_not_attending", note ?? "Still unclear after the one clarification: counted as not attending.")], changed: true };
    }
  }
}

// RULES 5–10 — close the window: seats, waitlist, escalations, final report.
export function finalize(state: EventState, now: number): { state: EventState; mails: OutMail[] } {
  const s = clone(state);
  const e = s.event;
  const settings = e.settings;
  const mails: OutMail[] = [];
  const statusOf = new Map<string, { status: FinalStatus; seats: number }>();

  // Seat allocation: VIPs first, then everyone else in the order they replied.
  // A party (guest + plus-ones) is never split. If it doesn't fit, it's waitlisted
  // and we keep going: a smaller party later in the queue may still fit.
  const wanting = s.guests
    .filter((g) => g.rsvp === "attending")
    .sort(
      (a, b) =>
        Number(b.vip) - Number(a.vip) ||
        (Date.parse(a.replied_at ?? e.closes_at) - Date.parse(b.replied_at ?? e.closes_at)) ||
        a.row_no - b.row_no,
    );
  let free = e.venue_capacity;
  for (const g of wanting) {
    const party = 1 + g.plus_ones;
    if (party <= free) {
      free -= party;
      statusOf.set(g.id, { status: "ATTENDING", seats: party });
    } else {
      statusOf.set(g.id, { status: "WAITLISTED", seats: 0 });
    }
  }

  for (const g of s.guests) {
    let r = statusOf.get(g.id);
    if (!r) {
      if (g.rsvp === "pending") r = { status: "NO_REPLY", seats: 0 };
      else r = { status: "DECLINED", seats: 0 }; // declined, stop, unclear, unclear_final
    }
    g.final_status = r.status;
    g.final_count = r.status === "ATTENDING" ? (settings.count_meaning === "seats" ? r.seats : g.plus_ones) : 0;
  }

  // RULE 7/10 — VIP with no reply: not counted, host told straight away in its own email.
  for (const g of s.guests) {
    if (g.vip && g.final_status === "NO_REPLY" && !g.escalated) {
      g.escalated = true;
      mails.push(mail("escalation", g, e.host_email, escalationMail(e, g), now));
    }
  }
  // RULE 6 — everyone who doesn't fit is told clearly.
  for (const g of s.guests) {
    if (g.final_status === "WAITLISTED" && !g.waitlist_notified && !g.opted_out) {
      g.waitlist_notified = true;
      mails.push(mail("waitlist", g, g.email, waitlistMail(e, g), now));
    }
  }

  const summary = buildSummary(s);
  mails.push(mail("final", null, e.host_email, { subject: summary.subject, body: summary.body }, now));

  e.status = "closed";
  e.closed_at = new Date(now).toISOString();
  e.summary = summary;
  return { state: s, mails };
}

// RULE 9 — the Final headcount email, built only from code.
export function buildSummary(s: EventState): FinalSummary {
  const e = s.event;
  const lines: FinalLine[] = s.guests
    .slice()
    .sort((a, b) => a.row_no - b.row_no)
    .map((g) => ({ guest_id: g.guest_id, status: g.final_status ?? "NO_REPLY", count: g.final_count ?? 0 }));

  const attending = s.guests.filter((g) => g.final_status === "ATTENDING");
  const total = attending.reduce((n, g) => n + 1 + g.plus_ones, 0);
  const dietary = countDietary(attending.map((g) => g.dietary));
  const counts: Record<FinalStatus, number> = { ATTENDING: 0, DECLINED: 0, WAITLISTED: 0, NO_REPLY: 0 };
  for (const l of lines) counts[l.status]++;
  const escalated = s.guests.filter((g) => g.vip && g.final_status === "NO_REPLY").map((g) => g.guest_id);
  const waitlisted = s.guests.filter((g) => g.final_status === "WAITLISTED").map((g) => g.guest_id);

  const dietLines = Object.keys(dietary).length
    ? Object.entries(dietary).map(([k, v]) => `${k}: ${v}`)
    : ["None reported"];

  const body = [
    ...lines.map((l) => `${l.guest_id} | ${l.status} | ${l.count}`),
    "",
    `Total headcount: ${total}`,
    "",
    "Dietary requirements:",
    ...dietLines,
    "",
    "---",
    `Event: ${e.event_code}${e.event_name ? ` - ${e.event_name}` : ""}`,
    `Venue capacity: ${e.venue_capacity} (seats used: ${total})`,
    `Attending: ${counts.ATTENDING} | Declined: ${counts.DECLINED} | Waitlisted: ${counts.WAITLISTED} | No reply: ${counts.NO_REPLY}`,
    escalated.length ? `VIPs with no reply (not counted, see ESCALATION emails): ${escalated.join(", ")}` : "VIPs with no reply: none",
    `Number after each status = ${e.settings.count_meaning === "seats" ? "seats taken (guest + plus-ones)" : "plus-ones"}.`,
    "Please review before passing numbers to the caterer. This system never contacts the caterer.",
  ].join("\n");

  return {
    lines,
    total_headcount: total,
    capacity: e.venue_capacity,
    dietary,
    counts,
    escalated_vips: escalated,
    waitlisted,
    subject: finalSubject(e.event_code, e.settings),
    body,
  };
}
