import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Card, Empty, ErrorNote, KIND_META, PageHead, Pill, cx } from "@/components/ui";
import { MAIL_REDIRECT_TO, mailMode } from "@/lib/config";
import { fmtDateTime } from "@/lib/format";
import { eventCodes, outbox, type MailRow } from "@/lib/queries";
import type { MailKind } from "@/lib/types";

export const metadata: Metadata = { title: "Outbox" };

function maskEmail(e: string) {
  const [u, d] = e.split("@");
  return d ? `${u.slice(0, 2)}…@${d}` : e;
}

function DeliveryPill({ m }: { m: MailRow }) {
  if (m.delivery === "sent") return <Pill tone="basil">Delivered to {maskEmail(m.delivered_to ?? "")}</Pill>;
  if (m.delivery === "failed") return <Pill tone="brick">Delivery failed</Pill>;
  return <Pill tone="stone">Logged (test mode)</Pill>;
}

export default async function OutboxPage({ searchParams }: PageProps<"/outbox">) {
  await connection();
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const event = str(sp.event);
  const kind = str(sp.kind);
  const q = str(sp.q);
  const sel = str(sp.id);

  let mails: MailRow[] = [];
  let events: Awaited<ReturnType<typeof eventCodes>> = [];
  let err: string | null = null;
  try {
    [mails, events] = await Promise.all([outbox({ event, kind, q }), eventCodes()]);
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  }
  const evName = new Map(events.map((e) => [e.id, e.event_code]));
  const current = mails.find((m) => m.id === sel) ?? mails[0] ?? null;
  const qs = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const base = { event, kind, q, id: sel, ...patch };
    for (const [k, v] of Object.entries(base)) if (v) p.set(k, v);
    return `/outbox?${p.toString()}`;
  };
  const mode = mailMode();

  return (
    <div>
      <PageHead eyebrow={<><span className="rule-brass" /> Every email, in order</>} title="Outbox">
        {mode === "smart"
          ? `Live delivery: every email goes to its real recipient. Test addresses (example.com, *.test and similar) are redirected to ${MAIL_REDIRECT_TO ? maskEmail(MAIL_REDIRECT_TO) : "the project inbox"} instead, marked TEST MODE. Guest replies by email are picked up automatically every 30 seconds.`
          : mode === "redirect"
          ? `Test mode: guest emails go to dummy addresses and are logged here only. Host emails (Final headcount, ESCALATION, rejected uploads) are also delivered to ${MAIL_REDIRECT_TO ? maskEmail(MAIL_REDIRECT_TO) : "the project inbox"}.`
          : mode === "outbox"
            ? "Test mode: emails are logged here only."
            : "Live mode: emails are delivered to their real recipients."}
      </PageHead>

      {err && <div className="mb-5"><ErrorNote title="Couldn't load the outbox">{err}</ErrorNote></div>}

      <form className="mb-4 flex flex-col gap-2 md:flex-row md:items-center" action="/outbox">
        <select name="event" defaultValue={event ?? ""} className="focus-ring h-9 rounded-lg border border-line-2 bg-card px-2.5 text-[13px]">
          <option value="">All events</option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.event_code} · {e.event_name ?? ""} · {fmtDateTime(e.created_at)}
            </option>
          ))}
        </select>
        <select name="kind" defaultValue={kind ?? ""} className="focus-ring h-9 rounded-lg border border-line-2 bg-card px-2.5 text-[13px]">
          <option value="">All types</option>
          {(Object.keys(KIND_META) as MailKind[]).map((k) => (
            <option key={k} value={k}>{KIND_META[k].label}</option>
          ))}
        </select>
        <input name="q" defaultValue={q ?? ""} placeholder="Search subject or recipient" className="focus-ring h-9 min-w-0 flex-1 rounded-lg border border-line-2 bg-card px-3 text-[13px]" />
        <button className="focus-ring h-9 rounded-lg bg-ink px-4 text-[13px] font-medium text-paper hover:bg-ink-2">Filter</button>
        {(event || kind || q) && <Link href="/outbox" className="text-center text-[12.5px] text-muted hover:text-ink">Clear</Link>}
      </form>

      {mails.length === 0 && !err ? (
        <Empty title="No emails here yet">Upload a guest list and the invitations will appear here.</Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[400px_minmax(0,1fr)]">
          <Card pad={false} className="max-h-[72vh] overflow-y-auto">
            <ul className="divide-y divide-line">
              {mails.map((m) => {
                const on = current?.id === m.id;
                const meta = KIND_META[m.kind as MailKind] ?? { label: m.kind, tone: "stone" as const };
                return (
                  <li key={m.id}>
                    <Link href={qs({ id: m.id })} scroll={false} className={cx("focus-ring block px-4 py-3 hover:bg-paper/70", on && "bg-paper shadow-[inset_3px_0_0_var(--basil)]")}>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <Pill tone={meta.tone}>{meta.label}</Pill>
                        <span className="tnum shrink-0 text-[11.5px] text-muted">{fmtDateTime(m.virtual_at ?? m.created_at)}</span>
                      </div>
                      <div className="truncate text-[13.5px] font-medium text-ink">{m.subject}</div>
                      <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
                        <span className="truncate">to {m.to_email}</span>
                        {m.event_id && <span className="font-mono">{evName.get(m.event_id)}</span>}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
          {current && (
            <Card pad={false} className="min-w-0 self-start overflow-hidden">
              <div className="space-y-1.5 border-b border-line px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={(KIND_META[current.kind as MailKind] ?? { tone: "stone" }).tone}>{(KIND_META[current.kind as MailKind] ?? { label: current.kind }).label}</Pill>
                  <DeliveryPill m={current} />
                  {current.event_id && (
                    <Link href={`/events/${current.event_id}`} className="text-[12.5px] text-basil hover:underline">
                      Open event {evName.get(current.event_id)}
                    </Link>
                  )}
                </div>
                <h2 className="text-[17px] font-semibold leading-snug">{current.subject}</h2>
                <div className="text-[12.5px] text-muted">
                  To <span className="font-mono text-ink-2">{current.to_email}</span> · {fmtDateTime(current.virtual_at ?? current.created_at)}
                  {current.guest_id && <> · guest <span className="font-mono">{current.guest_id}</span></>}
                </div>
                {current.error && <div className="text-[12.5px] text-brick">Error: {current.error}</div>}
              </div>
              <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap px-5 py-4 font-mono text-[12.5px] leading-[1.65] text-ink">{current.body}</pre>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
