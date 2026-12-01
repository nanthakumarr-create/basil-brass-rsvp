import "server-only";
import { classifyReply, cleanReplyText } from "./classify";
import { appUrl, defaultSettings } from "./config";
import { db } from "./db";
import { validationMail } from "./emails";
import { applyReply, nextDueAt, start, tick } from "./engine";
import { deliverSoon } from "./mailer";
import { findGuest, newState, runSimulation } from "./simulate";
import type { EventRow, EventState, GuestRow, OutMail, ReplyLog, StepResult } from "./types";
import type { ParseResult, ParsedReply } from "./validate";

// Glue between the pure engine and the outside world (database, AI, email).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class NotFound extends Error {}
export class Conflict extends Error {}

/* ───────────── reading ───────────── */

export async function loadState(eventUuid: string): Promise<EventState | null> {
  const { data: ev, error } = await db().from("bb_events").select("*").eq("id", eventUuid).maybeSingle();
  if (error) throw error;
  if (!ev) return null;
  const { data: guests, error: gErr } = await db().from("bb_guests").select("*").eq("event_id", eventUuid).order("row_no");
  if (gErr) throw gErr;
  return { event: normaliseEvent(ev), guests: (guests ?? []) as GuestRow[] };
}

function normaliseEvent(ev: Record<string, unknown>): EventRow {
  return {
    ...(ev as unknown as EventRow),
    venue_capacity: Number(ev.venue_capacity),
    reminder_gap_minutes: Number(ev.reminder_gap_minutes),
    rsvp_window_minutes: Number(ev.rsvp_window_minutes),
    clock_offset_ms: Number(ev.clock_offset_ms ?? 0),
    settings: { ...defaultSettings(), ...((ev.settings as object) ?? {}) },
  };
}

/** Accepts the event's uuid, or an event code like "EV-01" (latest upload with that code wins). */
export async function resolveEventId(ref: string | null | undefined): Promise<string | null> {
  const r = (ref ?? "").trim();
  if (!r) return null;
  if (UUID_RE.test(r)) return r;
  const code = r.replace(/^\[|\]$/g, "");
  // Exact, case-insensitive match (escape LIKE wildcards). The NEWEST upload with that code wins,
  // so a script that reuses EV-01 across test cases always talks to the event it just uploaded.
  const pattern = code.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data } = await db()
    .from("bb_events")
    .select("id")
    .ilike("event_code", pattern)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0]?.id as string) ?? null;
}

export function virtualNow(ev: EventRow): number {
  return Date.now() + Number(ev.clock_offset_ms || 0);
}

/* ───────────── writing ───────────── */

function changedGuests(prev: EventState, next: EventState): GuestRow[] {
  const before = new Map(prev.guests.map((g) => [g.id, JSON.stringify(g)]));
  return next.guests.filter((g) => before.get(g.id) !== JSON.stringify(g));
}

async function commit(prev: EventState, step: { state: EventState; mails: OutMail[]; replies: ReplyLog[] }): Promise<boolean> {
  const e = step.state.event;
  const { data, error } = await db().rpc("bb_commit", {
    p_event_id: e.id,
    p_expected_version: prev.event.version,
    p_event: { status: e.status, closed_at: e.closed_at, clock_offset_ms: e.clock_offset_ms, summary: e.summary },
    p_guests: changedGuests(prev, step.state),
    p_outbox: step.mails,
    p_replies: step.replies,
  });
  if (error) throw error;
  return data === true;
}

/** Load → compute → commit, retrying if someone else changed the event in between. */
async function withEvent<T>(
  eventUuid: string,
  fn: (s: EventState) => { step: StepResult | { state: EventState; mails: OutMail[]; replies: ReplyLog[]; changed: boolean }; result: T },
): Promise<{ result: T; state: EventState; mails: OutMail[] }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const s = await loadState(eventUuid);
    if (!s) throw new NotFound("Event not found");
    const { step, result } = fn(s);
    if (!step.changed && !step.mails.length && !step.replies.length) return { result, state: s, mails: [] };
    if (await commit(s, step)) {
      await deliverSoon(step.mails, { simulated: !!s.event.settings.simulated });
      return { result, state: { ...step.state, event: { ...step.state.event, version: s.event.version + 1 } }, mails: step.mails };
    }
    await new Promise((r) => setTimeout(r, 60 + Math.random() * 120));
  }
  throw new Conflict("The event is busy; please retry.");
}

/* ───────────── uploads ───────────── */

export async function recordRejectedUpload(parsed: ParseResult, filename: string | null) {
  const problems = parsed.errors.map((e) => e.message);
  let hostEmailed = false;
  const { data: up } = await db()
    .from("bb_uploads")
    .insert({ filename, ok: false, event_code: parsed.hint.event_code, host_email: parsed.hint.host_email, errors: parsed.errors, warnings: parsed.warnings })
    .select("id")
    .single();
  // Tell the host by email when we have a usable host address. Never email guests.
  if (parsed.hint.host_email) {
    const m = validationMail(parsed.hint.event_code, problems, filename);
    const { data: row } = await db()
      .from("bb_outbox")
      .insert({ event_id: null, kind: "validation", to_email: parsed.hint.host_email, subject: m.subject, body: m.body, virtual_at: new Date().toISOString() })
      .select("id,kind,to_email,subject,body")
      .single();
    if (row) {
      await deliverSoon([row]);
      hostEmailed = true;
    }
  }
  return { upload_id: (up?.id as string) ?? null, host_emailed: hostEmailed };
}

async function insertEvent(s: EventState) {
  const e = s.event;
  const { error } = await db().from("bb_events").insert({
    id: e.id,
    event_code: e.event_code,
    event_name: e.event_name,
    venue_capacity: e.venue_capacity,
    host_email: e.host_email,
    reminder_gap_minutes: e.reminder_gap_minutes,
    rsvp_window_minutes: e.rsvp_window_minutes,
    first_email_at: e.first_email_at,
    closes_at: e.closes_at,
    status: "collecting",
    settings: e.settings,
    warnings: e.warnings,
    source_filename: e.source_filename,
  });
  if (error) throw error;
  for (let i = 0; i < s.guests.length; i += 500) {
    const chunk = s.guests.slice(i, i + 500).map((g) => ({
      id: g.id, event_id: e.id, row_no: g.row_no, guest_id: g.guest_id, name: g.name, email: g.email, vip: g.vip,
    }));
    const { error: gErr } = await db().from("bb_guests").insert(chunk);
    if (gErr) throw gErr;
  }
}

/** Valid upload, live mode: create the event and send every guest the first email. */
export async function createLiveEvent(parsed: ParseResult, filename: string | null) {
  if (!parsed.ok || !parsed.event) throw new Error("createLiveEvent called with invalid input");
  const now = Date.now();
  const s = newState(parsed.event, parsed.guests, defaultSettings(), now, { warnings: parsed.warnings, source_filename: filename });
  await insertEvent(s);
  await db().from("bb_uploads").insert({ filename, ok: true, event_id: s.event.id, event_code: s.event.event_code, host_email: s.event.host_email, warnings: parsed.warnings });
  const { state, mails } = await withEvent(s.event.id, (cur) => ({ step: start(cur, now), result: null }));
  return { state, mails };
}

/** Valid upload with replies (or mode=simulate): run the whole window instantly on a virtual clock. */
export async function createSimulatedEvent(parsed: ParseResult, filename: string | null, replies: ParsedReply[]) {
  if (!parsed.ok || !parsed.event) throw new Error("createSimulatedEvent called with invalid input");
  const now = Date.now();
  const s = newState(parsed.event, parsed.guests, { ...defaultSettings(), simulated: true }, now, { warnings: parsed.warnings, source_filename: filename });
  const sim = await runSimulation(s, replies, classifyReply);
  await insertEvent(s);
  await db().from("bb_uploads").insert({ filename, ok: true, event_id: s.event.id, event_code: s.event.event_code, host_email: s.event.host_email, warnings: parsed.warnings });
  const finalState = { ...sim.state, event: { ...sim.state.event, clock_offset_ms: s.event.rsvp_window_minutes * 60_000 } };
  const ok = await commit(s, { state: finalState, mails: sim.mails, replies: sim.replies });
  if (!ok) throw new Conflict("Could not save the simulation.");
  return { state: finalState, mails: sim.mails, replies: sim.replies, unmatched: sim.unmatched };
}

/* ───────────── timer ───────────── */

export async function runTick(eventUuid: string) {
  return withEvent(eventUuid, (s) => ({ step: tick(s, virtualNow(s.event)), result: null }));
}

/** Called every minute by pg_cron (and on page loads). Idempotent. */
export async function tickAll() {
  const { data, error } = await db().from("bb_events").select("id").eq("status", "collecting").limit(200);
  if (error) throw error;
  const out: { id: string; mails: number; closed: boolean; error?: string }[] = [];
  for (const { id } of data ?? []) {
    try {
      const r = await runTick(id as string);
      out.push({ id: id as string, mails: r.mails.length, closed: r.state.event.status === "closed" });
    } catch (e) {
      out.push({ id: id as string, mails: 0, closed: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** Demo / test only: move this event's clock forward. */
export async function advanceClock(eventUuid: string, opts: { minutes?: number; toNext?: boolean; toClose?: boolean }) {
  const s0 = await loadState(eventUuid);
  if (!s0) throw new NotFound("Event not found");
  if (s0.event.status !== "collecting") return { state: s0, mails: [] as OutMail[], advanced_ms: 0 };
  const now = virtualNow(s0.event);
  let target = now;
  if (opts.toClose) target = Date.parse(s0.event.closes_at);
  else if (opts.toNext) target = Math.max(now, nextDueAt(s0) ?? now);
  else target = now + Math.max(0, Math.min(24 * 60, Number(opts.minutes) || 0)) * 60_000;
  const delta = Math.max(0, target - now);
  const r = await withEvent(eventUuid, (s) => {
    const shifted: EventState = { ...s, event: { ...s.event, clock_offset_ms: Number(s.event.clock_offset_ms) + delta } };
    const step = tick(shifted, virtualNow(shifted.event));
    return { step: { ...step, changed: true }, result: null };
  });
  return { ...r, advanced_ms: delta };
}

/* ───────────── replies ───────────── */

export interface ReplyInput {
  eventRef?: string | null;
  guestId?: string | null;
  email?: string | null;
  text: string;
  channel: "http" | "email" | "dashboard";
}

export async function receiveReply(input: ReplyInput) {
  let eventUuid = await resolveEventId(input.eventRef);
  if (!eventUuid && input.eventRef) throw new NotFound(`No event found for "${input.eventRef}".`);
  if (!eventUuid && input.email) {
    // No event given: the latest open event that has this guest email.
    const { data } = await db()
      .from("bb_guests")
      .select("event_id, bb_events!inner(status, created_at)")
      .eq("email", input.email.toLowerCase())
      .eq("bb_events.status", "collecting")
      .limit(1);
    eventUuid = (data?.[0]?.event_id as string) ?? null;
  }
  if (!eventUuid) throw new NotFound("Could not tell which event this reply is for. Send event_id (e.g. EV-01).");

  const pre = await loadState(eventUuid);
  if (!pre) throw new NotFound("Event not found");
  const guest = findGuest(pre, { guest_id: input.guestId, email: input.email });
  if (!guest) throw new NotFound(`No guest ${input.guestId ?? input.email ?? ""} in event ${pre.event.event_code}.`);

  const text = cleanReplyText(input.text);
  // Window already closed? Don't spend an AI call; just log it.
  const closedAlready = pre.event.status !== "collecting" || virtualNow(pre.event) >= Date.parse(pre.event.closes_at);
  const ai = closedAlready
    ? { classification: { status: "unclear" as const, plus_ones: 0, dietary: [], confidence: 0 }, classifier: "not-run (window closed)" }
    : await classifyReply(text);

  const r = await withEvent(eventUuid, (s) => {
    const now = virtualNow(s.event);
    const t = tick(s, now); // reminders / close first, so late replies are caught
    const g = s.guests.find((x) => x.id === guest.id)!;
    const a = applyReply(t.state, g.id, ai.classification, now, { channel: input.channel, raw_text: text, from_email: input.email ?? g.email, classifier: ai.classifier });
    return {
      step: { state: a.state, mails: [...t.mails, ...a.mails], replies: a.replies, changed: true },
      result: { applied_as: a.replies[0]?.applied_as ?? "ignored", note: a.replies[0]?.note ?? null },
    };
  });
  const g = r.state.guests.find((x) => x.id === guest.id)!;
  return {
    event: r.state.event,
    guest: g,
    classification: ai.classification,
    classifier: ai.classifier,
    ai_error: "error" in ai ? (ai as { error?: string }).error ?? null : null,
    applied_as: r.result.applied_as,
    note: r.result.note,
    emails: r.mails.filter((m) => m.guest_uuid === g.id || m.kind === "final" || m.kind === "escalation").map((m) => ({ kind: m.kind, to: m.to_email, subject: m.subject })),
  };
}

/* ───────────── API views ───────────── */

export function eventView(s: EventState) {
  const e = s.event;
  const counts = { pending: 0, attending: 0, declined: 0, unclear: 0, unclear_final: 0, stop: 0 } as Record<string, number>;
  for (const g of s.guests) counts[g.rsvp] = (counts[g.rsvp] ?? 0) + 1;
  const wanting = s.guests.filter((g) => g.rsvp === "attending").reduce((n, g) => n + 1 + g.plus_ones, 0);
  return {
    id: e.id,
    event_id: e.event_code,
    event_name: e.event_name,
    venue_capacity: e.venue_capacity,
    host_email: e.host_email,
    reminder_gap_minutes: e.reminder_gap_minutes,
    rsvp_window_minutes: e.rsvp_window_minutes,
    first_email_at: e.first_email_at,
    closes_at: e.closes_at,
    status: e.status,
    closed_at: e.closed_at,
    simulated: !!e.settings.simulated,
    settings: e.settings,
    warnings: e.warnings,
    virtual_now: new Date(virtualNow(e)).toISOString(),
    clock_offset_minutes: Math.round((Number(e.clock_offset_ms) / 60000) * 100) / 100,
    progress: { guests: s.guests.length, ...counts, seats_requested: wanting },
    final_headcount: e.summary ? { subject: e.summary.subject, total_headcount: e.summary.total_headcount, body: e.summary.body } : null,
    links: { dashboard: `${appUrl()}/events/${e.id}`, api: `${appUrl()}/api/events/${e.id}`, report: `${appUrl()}/api/events/${e.id}/report` },
  };
}

export function guestView(g: GuestRow) {
  return {
    guest_id: g.guest_id,
    name: g.name,
    email: g.email,
    vip: g.vip,
    rsvp: g.rsvp,
    plus_ones: g.plus_ones,
    dietary: g.dietary,
    replied_at: g.replied_at,
    reminders_sent: g.reminders_sent,
    clarification_sent: g.clarification_sent,
    opted_out: g.opted_out,
    final_status: g.final_status,
    final_count: g.final_count,
  };
}

export function mailView(m: OutMail) {
  return { kind: m.kind, guest_id: m.guest_id, to: m.to_email, subject: m.subject, body: m.body, at: m.virtual_at };
}
