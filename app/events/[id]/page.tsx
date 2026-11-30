import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CapacityBar } from "@/components/capacity-bar";
import { AutoRefresh, Countdown, DemoClock } from "@/components/event-controls";
import { GuestTable, type GuestItem } from "@/components/guest-table";
import { ReplyBox } from "@/components/reply-box";
import { Card, CardHead, ErrorNote, KIND_META, PageHead, Pill, Stat, cx } from "@/components/ui";
import { ALLOW_TIME_TRAVEL } from "@/lib/config";
import { countDietary } from "@/lib/dietary";
import { reminderDueAt } from "@/lib/engine";
import { fmtDateTime, fmtMinutes, fmtTime, serverNow } from "@/lib/format";
import { eventDetail } from "@/lib/queries";
import { loadState, resolveEventId, runTick } from "@/lib/service";
import type { EventState, MailKind } from "@/lib/types";

export const metadata: Metadata = { title: "Event" };

function Timeline({ s, now }: { s: EventState; now: number }) {
  const e = s.event;
  const t0 = Date.parse(e.first_email_at);
  const end = Date.parse(e.closes_at);
  const span = Math.max(1, end - t0);
  const gap = e.reminder_gap_minutes * 60_000;
  const marks: { at: number; label: string; sub: string; kind: "invite" | "reminder" | "close" }[] = [
    { at: t0, label: "Invitations", sub: fmtTime(e.first_email_at), kind: "invite" },
  ];
  for (let n = 1; n <= e.settings.max_reminders; n++) if (t0 + n * gap < end) marks.push({ at: t0 + n * gap, label: `Reminder ${n}`, sub: `+${fmtMinutes(e.reminder_gap_minutes * n)}`, kind: "reminder" });
  marks.push({ at: end, label: "Window closes", sub: fmtTime(e.closes_at), kind: "close" });
  const pos = (t: number) => `${Math.min(100, Math.max(0, ((t - t0) / span) * 100))}%`;
  const nowPct = Math.min(100, Math.max(0, ((now - t0) / span) * 100));
  const pendingRem = s.guests.filter((g) => g.rsvp === "pending" && !g.opted_out && g.reminders_sent < e.settings.max_reminders);
  const nextRem = pendingRem.length ? Math.min(...pendingRem.map((g) => reminderDueAt(s, g, g.reminders_sent + 1))) : null;

  return (
    <div>
      <div className="relative mx-2 mb-10 mt-8 h-[3px] rounded-full bg-line">
        <div className="absolute inset-y-0 left-0 rounded-full bg-basil" style={{ width: `${nowPct}%` }} />
        {marks.map((m, i) => {
          const done = now >= m.at;
          return (
            <div key={i} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: pos(m.at) }}>
              <div className={cx("h-3 w-3 rounded-full border-2", done ? (m.kind === "close" ? "border-ink bg-ink" : "border-basil bg-basil") : "border-line-2 bg-card")} />
              <div
                className={cx(
                  "absolute top-4 w-max text-[11.5px] leading-tight",
                  i === 0 ? "left-0" : i === marks.length - 1 ? "right-0 text-right" : "left-1/2 hidden -translate-x-1/2 text-center sm:block",
                )}
              >
                <div className={cx("font-medium", done ? "text-ink" : "text-muted")}>{m.label}</div>
                <div className="tnum text-muted">{m.sub}</div>
              </div>
            </div>
          );
        })}
        {e.status === "collecting" && (
          <div className="absolute -top-7 -translate-x-1/2" style={{ left: `${nowPct}%` }}>
            <div className="rounded bg-ink px-1.5 py-0.5 text-[10.5px] font-medium text-paper">now</div>
            <div className="mx-auto h-3 w-px bg-ink" />
          </div>
        )}
      </div>
      {marks.length > 2 && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px] text-muted sm:hidden">
          {marks.slice(1, -1).map((m) => (
            <li key={m.label}>
              <span className={cx("font-medium", now >= m.at ? "text-ink" : "")}>{m.label}</span> {m.sub}
            </li>
          ))}
        </ul>
      )}
      {e.status === "collecting" && (
        <div className="text-[12.5px] text-muted">
          {nextRem && nextRem < end ? (
            <>Next reminder goes to {pendingRem.filter((g) => reminderDueAt(s, g, g.reminders_sent + 1) === nextRem).length} guest(s) at <span className="tnum text-ink-2">{fmtTime(new Date(nextRem).toISOString())}</span>.</>
          ) : (
            <>No more reminders due. The Final headcount goes to the host at <span className="tnum text-ink-2">{fmtTime(e.closes_at)}</span>.</>
          )}
        </div>
      )}
    </div>
  );
}

function MailBody({ subject, to, body }: { subject: string; to: string; body: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line">
      <div className="space-y-0.5 border-b border-line bg-paper px-4 py-2.5 text-[12.5px]">
        <div><span className="inline-block w-14 text-muted">To</span><span className="font-mono text-[12px]">{to}</span></div>
        <div><span className="inline-block w-14 text-muted">Subject</span><span className="font-semibold">{subject}</span></div>
      </div>
      <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap bg-card px-4 py-3 font-mono text-[12.5px] leading-[1.65] text-ink">{body}</pre>
    </div>
  );
}

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
  await connection();
  const { id: raw } = await params;
  let s: EventState | null = null;
  let tickError: string | null = null;
  const id = await resolveEventId(decodeURIComponent(raw)).catch(() => null);
  if (!id) notFound();
  try {
    s = (await runTick(id)).state;
  } catch (e) {
    tickError = e instanceof Error ? e.message : String(e);
    s = await loadState(id).catch(() => null);
  }
  if (!s) notFound();
  const { replies, mails } = await eventDetail(id);
  const e = s.event;
  const now = serverNow() + Number(e.clock_offset_ms);
  const closed = e.status === "closed";
  const summary = e.summary;
  const simulated = !!e.settings.simulated;

  const attending = s.guests.filter((g) => g.rsvp === "attending");
  const seatsWanted = attending.reduce((n, g) => n + 1 + g.plus_ones, 0);
  const vipSeats = attending.filter((g) => g.vip).reduce((n, g) => n + 1 + g.plus_ones, 0);
  const seatsShown = summary ? summary.total_headcount : seatsWanted;
  const cnt = (r: string) => s!.guests.filter((g) => g.rsvp === r).length;
  const vipsPending = s.guests.filter((g) => g.vip && g.rsvp === "pending").length;
  const dietary = summary ? summary.dietary : countDietary(attending.map((g) => g.dietary));
  const dietMax = Math.max(1, ...Object.values(dietary));

  const byGuest = new Map<string, GuestItem["replies"]>();
  for (const r of replies) {
    if (!r.guest_uuid) continue;
    const arr = byGuest.get(r.guest_uuid) ?? [];
    arr.push({ at: r.received_at, text: r.raw_text ?? "", status: r.classification?.status ?? null, plus_ones: r.classification?.plus_ones ?? null, dietary: r.classification?.dietary ?? [], confidence: r.classification?.confidence ?? null, applied_as: r.applied_as, classifier: r.classifier, channel: r.channel });
    byGuest.set(r.guest_uuid, arr);
  }
  const mailsByGuest = new Map<string, GuestItem["emails"]>();
  for (const m of mails) {
    if (!m.guest_id) continue;
    const arr = mailsByGuest.get(m.guest_id) ?? [];
    arr.push({ kind: m.kind, subject: m.subject, at: m.virtual_at ?? m.created_at });
    mailsByGuest.set(m.guest_id, arr);
  }
  const guestItems: GuestItem[] = s.guests.map((g) => ({
    id: g.id, guest_id: g.guest_id, name: g.name, email: g.email, vip: g.vip, rsvp: g.rsvp, plus_ones: g.plus_ones, dietary: g.dietary,
    reminders_sent: g.reminders_sent, clarification_sent: g.clarification_sent, opted_out: g.opted_out, replied_at: g.replied_at,
    final_status: g.final_status, final_count: g.final_count, replies: byGuest.get(g.id) ?? [], emails: mailsByGuest.get(g.guest_id) ?? [],
  }));
  const escalations = mails.filter((m) => m.kind === "escalation");
  const finalMail = mails.find((m) => m.kind === "final");
  const kindCounts = mails.reduce<Record<string, number>>((a, m) => ((a[m.kind] = (a[m.kind] ?? 0) + 1), a), {});

  return (
    <div>
      <AutoRefresh active={!closed} />
      <PageHead
        eyebrow={
          <>
            <Link href="/" className="hover:text-ink">Events</Link> <span>/</span> <span className="font-mono normal-case tracking-normal">{e.event_code}</span>
          </>
        }
        title={e.event_name || e.event_code}
        right={
          closed ? (
            <Pill tone="stone" className="h-8 px-3 text-[12.5px]">Closed {fmtDateTime(e.closed_at)}</Pill>
          ) : (
            <Pill tone="basil" className="h-8 px-3 text-[12.5px]">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-current" /> Collecting · closes in <Countdown closesAt={e.closes_at} offsetMs={Number(e.clock_offset_ms)} />
            </Pill>
          )
        }
      >
        <span className="tnum">Capacity {e.venue_capacity}</span> · Host <span className="font-mono text-[13px]">{e.host_email}</span> · Reminder every {fmtMinutes(e.reminder_gap_minutes)} · Window {fmtMinutes(e.rsvp_window_minutes)}
        {simulated && <> · <Pill tone="stone">Instant run on a virtual clock</Pill></>}
      </PageHead>

      {tickError && <div className="mb-5"><ErrorNote title="The timer couldn't run just now">{tickError} Showing the last saved state.</ErrorNote></div>}
      {e.warnings?.length > 0 && (
        <div className="mb-5 rounded-xl border border-brass/30 bg-brass-soft px-4 py-3 text-[13px] text-[#6b4f19]">
          <div className="font-semibold">Accepted with warnings</div>
          <ul className="mt-1 list-disc pl-5">{e.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}

      <Card className="mb-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="eyebrow">RSVP window</div>
            <Timeline s={s} now={now} />
          </div>
          {!closed && ALLOW_TIME_TRAVEL && <DemoClock eventId={e.id} />}
        </div>
      </Card>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <div className="col-span-2 rounded-xl border border-line bg-card px-4 py-3.5 md:col-span-3 xl:col-span-2">
          <div className="eyebrow">{summary ? "Final headcount" : "Seats requested"}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className={cx("display tnum text-[34px] leading-none", seatsShown > e.venue_capacity ? "text-[#7d5d1f]" : "text-ink")}>{seatsShown}</span>
            <span className="tnum text-[14px] text-muted">of {e.venue_capacity} seats</span>
          </div>
          <CapacityBar className="mt-3" used={summary ? summary.total_headcount : seatsWanted} capacity={e.venue_capacity} vip={summary ? 0 : vipSeats} />
          <div className="mt-2 text-[12px] text-muted">
            {summary
              ? `${summary.counts.WAITLISTED} party(ies) waitlisted · guests + plus-ones`
              : seatsWanted > e.venue_capacity
                ? `${seatsWanted - e.venue_capacity} more than the venue holds: VIPs first, then reply order, at close.`
                : "Guests + plus-ones who said yes. Seats are confirmed at close."}
          </div>
        </div>
        <Stat label="Attending" value={summary ? summary.counts.ATTENDING : cnt("attending")} sub={summary ? "seated parties" : "said yes"} tone="basil" />
        <Stat label="Awaiting reply" value={summary ? summary.counts.NO_REPLY : cnt("pending")} sub={vipsPending ? `${vipsPending} VIP${vipsPending > 1 ? "s" : ""} among them` : "no VIPs waiting"} tone={vipsPending ? "brick" : undefined} />
        <Stat label="Unclear" value={cnt("unclear") + cnt("unclear_final")} sub={`${cnt("unclear")} being clarified`} tone="plum" />
        <Stat label="Declined" value={cnt("declined") + cnt("stop")} sub={`${cnt("stop")} asked to be left alone`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-5">
          <Card pad={false} className="overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-4">
              <h2 className="text-[15px] font-semibold">Guests</h2>
              <span className="text-[12.5px] text-muted">click a row for replies and emails</span>
            </div>
            <GuestTable guests={guestItems} closed={closed} />
          </Card>

          {closed && summary && (
            <Card>
              <CardHead
                title="Final headcount email"
                hint="Sent once to the host when the window closed. The host reviews it and decides what to tell the caterer."
                right={finalMail && <Pill tone={finalMail.delivery === "sent" ? "basil" : finalMail.delivery === "failed" ? "brick" : "stone"}>{finalMail.delivery === "sent" ? "Delivered" : finalMail.delivery === "failed" ? "Delivery failed" : "Logged"}</Pill>}
              />
              <MailBody subject={summary.subject} to={e.host_email} body={summary.body} />
            </Card>
          )}
        </div>

        <div className="space-y-5">
          {closed ? (
            <Card>
              <CardHead title="Host review" hint="The human gate: nothing goes to the caterer automatically." />
              <ul className="space-y-2.5 text-[13px]">
                <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-basil" /> {summary?.total_headcount} seats confirmed of {e.venue_capacity}.</li>
                <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brass" /> {summary?.waitlisted.length ? `${summary.waitlisted.join(", ")} told they're on the waitlist.` : "Nobody waitlisted."}</li>
                <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brick" /> {summary?.escalated_vips.length ? `${summary.escalated_vips.join(", ")}: VIP never replied, not counted. Your call.` : "Every VIP replied."}</li>
              </ul>
              {escalations.length > 0 && (
                <div className="mt-4 space-y-2">
                  {escalations.map((m) => (
                    <details key={m.id} className="group rounded-lg border border-brick/25 bg-brick-soft/50">
                      <summary className="cursor-pointer list-none px-3 py-2 text-[13px] font-semibold text-brick">{m.subject}</summary>
                      <pre className="whitespace-pre-wrap border-t border-brick/20 px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink-2">{m.body}</pre>
                    </details>
                  ))}
                </div>
              )}
            </Card>
          ) : (
            <Card>
              <CardHead title="Reply as a guest" hint={<>Demo stand-in for an email reply. Same path as <span className="font-mono text-[12px]">POST /api/reply</span>.</>} />
              <ReplyBox eventId={e.id} guests={s.guests.map((g) => ({ guest_id: g.guest_id, name: g.name, vip: g.vip, rsvp: g.rsvp }))} />
            </Card>
          )}

          <Card>
            <CardHead title="Dietary requirements" hint={summary ? "Seated guests and their plus-ones" : "From guests who said yes so far"} />
            {Object.keys(dietary).length === 0 ? (
              <div className="text-[13px] text-muted">None reported yet.</div>
            ) : (
              <ul className="space-y-2">
                {Object.entries(dietary).map(([k, v]) => (
                  <li key={k} className="grid grid-cols-[110px_1fr_28px] items-center gap-2 text-[13px]">
                    <span className="truncate text-ink-2">{k}</span>
                    <span className="h-2 rounded-full bg-paper-2"><span className="block h-2 rounded-full bg-brass" style={{ width: `${(v / dietMax) * 100}%` }} /></span>
                    <span className="tnum text-right font-medium">{v}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHead title="Emails for this event" right={<Link href={`/outbox?event=${e.id}`} className="text-[12.5px] text-basil hover:underline">Open in Outbox</Link>} />
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(KIND_META) as MailKind[]).filter((k) => kindCounts[k]).map((k) => (
                <Pill key={k} tone={KIND_META[k].tone}>{KIND_META[k].label} <span className="tnum opacity-70">{kindCounts[k]}</span></Pill>
              ))}
              {mails.length === 0 && <span className="text-[13px] text-muted">No emails yet.</span>}
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-muted">Every subject starts with [{e.event_code}]. Guests and the host only; the caterer is never contacted.</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
