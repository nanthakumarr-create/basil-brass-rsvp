import "server-only";
import { db } from "./db";
import type { EventRow, FinalSummary, GuestRow, Rsvp } from "./types";

export interface EventListItem {
  id: string;
  event_code: string;
  event_name: string | null;
  venue_capacity: number;
  status: "collecting" | "closed";
  simulated: boolean;
  first_email_at: string;
  closes_at: string;
  closed_at: string | null;
  clock_offset_ms: number;
  created_at: string;
  summary: FinalSummary | null;
  guests: number;
  vips: number;
  replied: number;
  seats_requested: number;
  counts: Record<Rsvp, number>;
}

export async function listEvents(limit = 60): Promise<EventListItem[]> {
  const { data: events, error } = await db()
    .from("bb_events")
    .select("id,event_code,event_name,venue_capacity,status,first_email_at,closes_at,closed_at,clock_offset_ms,created_at,settings,summary")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  if (!events?.length) return [];
  const ids = events.map((e) => e.id);
  const { data: guests, error: gErr } = await db().from("bb_guests").select("event_id,rsvp,plus_ones,vip").in("event_id", ids).limit(20000);
  if (gErr) throw gErr;
  const by = new Map<string, { rsvp: Rsvp; plus_ones: number; vip: boolean }[]>();
  for (const g of guests ?? []) {
    const arr = by.get(g.event_id) ?? [];
    arr.push(g as { rsvp: Rsvp; plus_ones: number; vip: boolean });
    by.set(g.event_id, arr);
  }
  return events.map((e) => {
    const gs = by.get(e.id) ?? [];
    const counts = { pending: 0, attending: 0, declined: 0, unclear: 0, unclear_final: 0, stop: 0 } as Record<Rsvp, number>;
    for (const g of gs) counts[g.rsvp]++;
    return {
      id: e.id,
      event_code: e.event_code,
      event_name: e.event_name,
      venue_capacity: Number(e.venue_capacity),
      status: e.status,
      simulated: !!(e.settings as { simulated?: boolean })?.simulated,
      first_email_at: e.first_email_at,
      closes_at: e.closes_at,
      closed_at: e.closed_at,
      clock_offset_ms: Number(e.clock_offset_ms ?? 0),
      created_at: e.created_at,
      summary: e.summary as FinalSummary | null,
      guests: gs.length,
      vips: gs.filter((g) => g.vip).length,
      replied: gs.filter((g) => g.rsvp !== "pending").length,
      seats_requested: gs.filter((g) => g.rsvp === "attending").reduce((n, g) => n + 1 + g.plus_ones, 0),
      counts,
    };
  });
}

export async function recentRejected(limit = 6) {
  const { data } = await db().from("bb_uploads").select("id,created_at,filename,event_code,host_email,errors").eq("ok", false).order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as { id: string; created_at: string; filename: string | null; event_code: string | null; host_email: string | null; errors: { message: string }[] }[];
}

export async function outboxCount() {
  const { count } = await db().from("bb_outbox").select("id", { count: "exact", head: true });
  return count ?? 0;
}

export interface ReplyRow {
  id: string;
  guest_uuid: string | null;
  guest_id: string | null;
  received_at: string;
  channel: string;
  raw_text: string | null;
  classification: { status: string; plus_ones: number; dietary: string[]; confidence: number } | null;
  classifier: string | null;
  applied_as: string | null;
  note: string | null;
}
export interface MailRow {
  id: string;
  seq: number;
  event_id: string | null;
  guest_id: string | null;
  kind: string;
  to_email: string;
  subject: string;
  body: string;
  created_at: string;
  virtual_at: string | null;
  delivery: string;
  delivered_to: string | null;
  error: string | null;
}

export async function eventDetail(id: string) {
  const [{ data: replies }, { data: mails }] = await Promise.all([
    db().from("bb_replies").select("*").eq("event_id", id).order("received_at", { ascending: true }),
    db().from("bb_outbox").select("*").eq("event_id", id).order("seq", { ascending: true }),
  ]);
  return { replies: (replies ?? []) as ReplyRow[], mails: (mails ?? []) as MailRow[] };
}

export async function outbox(opts: { event?: string | null; kind?: string | null; q?: string | null; limit?: number }) {
  let q = db().from("bb_outbox").select("*").order("seq", { ascending: false }).limit(opts.limit ?? 300);
  if (opts.event) q = q.eq("event_id", opts.event);
  if (opts.kind) q = q.eq("kind", opts.kind);
  if (opts.q) q = q.or(`subject.ilike.%${opts.q.replace(/[%,()]/g, "")}%,to_email.ilike.%${opts.q.replace(/[%,()]/g, "")}%`);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as MailRow[];
}

export async function eventCodes() {
  const { data } = await db().from("bb_events").select("id,event_code,event_name,created_at").order("created_at", { ascending: false }).limit(60);
  return (data ?? []) as { id: string; event_code: string; event_name: string | null; created_at: string }[];
}

export type { EventRow, GuestRow };
