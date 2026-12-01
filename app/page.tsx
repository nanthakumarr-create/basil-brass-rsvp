import Link from "next/link";
import { connection } from "next/server";
import { CapacityBar } from "@/components/capacity-bar";
import { UploadForm } from "@/components/upload-form";
import { Btn, Card, CardHead, Empty, ErrorNote, PageHead, Pill, Stat } from "@/components/ui";
import { fmtDateTime, fmtDuration, serverNow } from "@/lib/format";
import { listEvents, outboxCount, recentRejected, type EventListItem } from "@/lib/queries";
import { tickAll } from "@/lib/service";

export default async function EventsPage() {
  await connection();
  let events: EventListItem[] = [];
  let rejected: Awaited<ReturnType<typeof recentRejected>> = [];
  let mails = 0;
  let loadError: string | null = null;
  try {
    await tickAll().catch(() => null); // catch up any due reminders/closes before showing numbers
    [events, rejected, mails] = await Promise.all([listEvents(), recentRejected(), outboxCount()]);
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
  }

  const open = events.filter((e) => e.status === "collecting");
  const guestsOpen = open.reduce((n, e) => n + e.guests, 0);
  const awaiting = open.reduce((n, e) => n + e.counts.pending + e.counts.unclear, 0);
  const vipEsc = events.reduce((n, e) => n + (e.summary?.escalated_vips.length ?? 0), 0);

  return (
    <div>
      <PageHead
        eyebrow={<><span className="rule-brass" /> Host desk</>}
        title="Events"
        right={<><Btn href="/docs" variant="ghost">How it works</Btn><Btn href="/upload">Upload guest list</Btn></>}
      >
        Upload one Excel guest list per event. The desk emails guests, chases replies and sends you one Final headcount when the window closes.
      </PageHead>

      {loadError && (
        <div className="mb-6">
          <ErrorNote title="Couldn't load events">{loadError} The rest of the app still works; try again in a moment.</ErrorNote>
        </div>
      )}

      <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open RSVP windows" value={open.length} sub={open.length ? `${guestsOpen} ${guestsOpen === 1 ? "guest" : "guests"} being contacted` : "Nothing collecting right now"} tone={open.length ? "basil" : undefined} />
        <Stat label="Waiting on guests" value={awaiting} sub="No reply yet, or being clarified" />
        <Stat label="VIP escalations" value={vipEsc} sub="VIPs who never replied" tone={vipEsc ? "brick" : undefined} />
        <Stat label="Emails handled" value={mails} sub={<Link className="underline decoration-line-2 underline-offset-2 hover:text-ink" href="/outbox">Open the Outbox</Link>} />
      </div>

      <div className="mb-7 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHead title="Upload a guest list" hint="Excel file with a “Guests” sheet and an “Event” sheet. Checked first; if anything is wrong, nothing is sent." />
          <UploadForm compact />
        </Card>
        <Card>
          <CardHead title="What happens next" />
          <ol className="space-y-3 text-[13px] text-ink-2">
            {[
              ["Invitations", "Every guest gets one email with three questions: coming? bringing anyone? dietary needs?"],
              ["Replies read", "AI reads each free-text reply. Unclear ones get one clarifying email."],
              ["Chasing", "No reply after the gap → a reminder. Two at most. Declined or “leave me alone” → never emailed again."],
              ["Close", "Seats go to VIPs first, then reply order. Waitlist told. Silent VIPs escalated to you."],
              ["Final headcount", "One email to the host. You decide what goes to the caterer."],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="display tnum grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line-2 bg-paper text-[12px] text-brass">{i + 1}</span>
                <span><span className="font-medium text-ink">{t}.</span> {d}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <Card pad={false} className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">All events</h2>
          <span className="text-[12.5px] text-muted">{events.length} {events.length === 1 ? "event" : "events"}</span>
        </div>
        {events.length === 0 && !loadError ? (
          <div className="p-5">
            <Empty title="No events yet" action={<Btn href="/upload">Upload your first guest list</Btn>}>
              Start with the Basil &amp; Brass template, or one of the ready-made sample files on the upload page.
            </Empty>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-line text-[11.5px] uppercase tracking-[0.08em] text-muted">
                  <th className="px-5 py-2.5 font-medium">Event</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Replies</th>
                  <th className="px-3 py-2.5 font-medium w-[220px]">Seats</th>
                  <th className="px-3 py-2.5 font-medium">Window</th>
                  <th className="px-5 py-2.5 text-right font-medium">Headcount</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => {
                  const used = e.summary ? e.summary.total_headcount : e.seats_requested;
                  const now = serverNow() + e.clock_offset_ms;
                  return (
                    <tr key={e.id} className="group border-b border-line last:border-0 hover:bg-paper/60">
                      <td className="px-5 py-3">
                        <Link href={`/events/${e.id}`} className="focus-ring block rounded">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12px] text-muted">{e.event_code}</span>
                            {e.simulated && <Pill tone="stone">Instant run</Pill>}
                          </div>
                          <div className="font-medium text-ink group-hover:underline decoration-line-2 underline-offset-2">{e.event_name || "Untitled event"}</div>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        {e.status === "collecting" ? (
                          <Pill tone="basil">
                            <span className="live-dot h-1.5 w-1.5 rounded-full bg-current" /> Collecting
                          </Pill>
                        ) : (
                          <Pill tone="stone">Closed</Pill>
                        )}
                      </td>
                      <td className="tnum px-3 py-3 text-ink-2">
                        {e.replied}/{e.guests}
                        {e.vips > 0 && <span className="ml-1.5 text-[12px] text-muted">· {e.vips} VIP</span>}
                      </td>
                      <td className="px-3 py-3">
                        <div className="tnum mb-1.5 text-[12.5px] text-ink-2">
                          {used} of {e.venue_capacity}
                          {!e.summary && <span className="text-muted"> requested</span>}
                        </div>
                        <CapacityBar used={used} capacity={e.venue_capacity} />
                      </td>
                      <td className="px-3 py-3 text-[12.5px] text-ink-2">
                        {e.status === "collecting" ? (
                          <>closes in <span className="tnum font-medium text-ink">{fmtDuration(Date.parse(e.closes_at) - now)}</span></>
                        ) : (
                          <>closed {fmtDateTime(e.closed_at)}</>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {e.summary ? <span className="display tnum text-[22px]">{e.summary.total_headcount}</span> : <span className="text-[12.5px] text-muted">pending</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {rejected.length > 0 && (
        <Card className="mt-6">
          <CardHead title="Rejected uploads" hint="Files that were refused. Nothing was sent to any guest." />
          <ul className="divide-y divide-line">
            {rejected.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 py-2.5 md:flex-row md:items-baseline md:gap-4">
                <span className="w-[130px] shrink-0 text-[12.5px] text-muted">{fmtDateTime(r.created_at)}</span>
                <span className="min-w-0 truncate font-mono text-[12.5px] text-ink-2 md:w-[220px]">{r.filename ?? "upload"}</span>
                <span className="min-w-0 flex-1 text-[13px] text-brick">{r.errors[0]?.message}{r.errors.length > 1 && <span className="text-muted"> (+{r.errors.length - 1} more)</span>}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
