import type { Metadata } from "next";
import { Card, CardHead, PageHead, Pill } from "@/components/ui";
import { GEMINI_MODEL, appUrl, defaultSettings, mailMode } from "@/lib/config";

export const metadata: Metadata = { title: "Rules & API" };

const STAGES: { stage: string; what: string; who: string; ai?: boolean }[] = [
  { stage: "Trigger", what: "Host uploads the Excel guest list (or a script POSTs it).", who: "Host · Upload page / POST /api/events" },
  { stage: "Input", what: "Workbook is checked: sheets, columns, emails, host email, numbers. Bad file → host told, nothing sent.", who: "Code · lib/validate.ts" },
  { stage: "Context", what: "Per event: capacity, host email, gap, window, first-email time. Per guest: status, plus-ones, dietary, reply time, reminders, clarification.", who: "Database · Supabase bb_* tables" },
  { stage: "Processing", what: "Who gets emailed, reminders (max 2), one clarification, never re-email declined/opted-out, capacity, VIP priority, waitlist, counts.", who: "Code · lib/engine.ts (pure rules)" },
  { stage: "AI", what: "Reads ONE free-text reply + the three questions → {status, plus_ones, dietary, confidence}. Checked by code; low confidence → unclear.", who: `Gemini · ${GEMINI_MODEL} · lib/classify.ts`, ai: true },
  { stage: "Output", what: "Guest emails, waitlist notices, ESCALATION per silent VIP, one Final headcount to the host. Host reviews and decides on the caterer.", who: "Code → Email (Resend) · Host review gate" },
];

const RULES: [string, string][] = [
  ["Email every guest once at the start", "engine.start()"],
  ["Reminder after the gap, at most 2, only to guests who never replied", "engine.tick()"],
  ["Never email a guest who declined or asked to be left alone", "engine.applyReply() · tick() skips them"],
  ["Unclear reply → exactly one clarification; still unclear → not attending", "engine.applyReply()"],
  ["Plus-ones take seats; capacity covers guests + plus-ones", "engine.finalize()"],
  ["Over capacity: VIPs first, then reply order; parties never split; waitlist told", "engine.finalize()"],
  ["VIP silent at close: not counted, host gets ESCALATION [Gxxx]", "engine.finalize() → escalationMail()"],
  ["One Final headcount: one line per guest, total, dietary counts", "engine.buildSummary()"],
  ["Every subject starts with [EVENT-ID]", "lib/emails.ts"],
  ["Never contacts the caterer", "No caterer address exists anywhere in the system"],
  ["Bad file → host told what's wrong, nothing sent to guests", "lib/validate.ts → recordRejectedUpload()"],
];

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-lg bg-ink px-4 py-3 font-mono text-[12px] leading-relaxed text-[#e9e4d8]">{children}</pre>;
}

export default function DocsPage() {
  const s = defaultSettings();
  const base = appUrl();
  return (
    <div className="max-w-[1100px]">
      <PageHead eyebrow={<><span className="rule-brass" /> How it works</>} title="Rules & API">
        One AI step, everything else plain code. Here’s where each rule from the brief lives, and how to drive the app from a script.
      </PageHead>

      <Card className="mb-6">
        <CardHead title="Component map" hint="Trigger → Input → Context → Processing → AI → Output, with the human review gate at the end." />
        <ol className="grid gap-2 md:grid-cols-3 xl:grid-cols-6">
          {STAGES.map((st, i) => (
            <li key={st.stage} className={`rounded-lg border p-3 ${st.ai ? "border-brass/40 bg-brass-soft/60" : "border-line bg-paper/50"}`}>
              <div className="eyebrow mb-1">{i + 1}. {st.stage}</div>
              <div className="text-[12.5px] leading-snug text-ink">{st.what}</div>
              <div className="mt-2 text-[11.5px] text-muted">{st.who}</div>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted">
          <Pill tone="brick">Human gate</Pill> The host reads the Final headcount and any ESCALATION, then decides what to tell the caterer.
        </div>
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHead title="Every rule, and where it's enforced" />
          <table className="w-full text-[13px]">
            <tbody>
              {RULES.map(([r, w]) => (
                <tr key={r} className="border-b border-line last:border-0 align-top">
                  <td className="py-2 pr-3">{r}</td>
                  <td className="py-2 font-mono text-[11.5px] text-muted">{w}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHead title="Decisions the brief left open" hint="Each one is a single setting (environment variable)." />
          <dl className="space-y-3 text-[13px]">
            <div>
              <dt className="font-medium">A · Number after the status <span className="font-mono text-[11.5px] text-muted">COUNT_MEANING={s.count_meaning}</span></dt>
              <dd className="text-muted">Seats taken: guest + plus-ones for ATTENDING, 0 otherwise. Alternative: plus_ones.</dd>
            </div>
            <div>
              <dt className="font-medium">B · Subject format <span className="font-mono text-[11.5px] text-muted">SUBJECT_MODE={s.subject_mode}</span></dt>
              <dd className="text-muted">“[EV-01] Final headcount” and “[EV-01] ESCALATION [G004]”, because the brief says every email starts with the event ID. Alternative: exact.</dd>
            </div>
            <div>
              <dt className="font-medium">Seat allocation</dt>
              <dd className="text-muted">Done once, when the window closes, so nobody is confirmed and later bumped by a late VIP. A party is never split; if it doesn’t fit, the next smaller party in the queue may.</dd>
            </div>
            <div>
              <dt className="font-medium">Final status for unclear / opted-out</dt>
              <dd className="text-muted">DECLINED | 0 (the brief allows four statuses; both count as not attending).</dd>
            </div>
            <div>
              <dt className="font-medium">Low confidence</dt>
              <dd className="text-muted">AI confidence below {s.confidence_threshold} is treated as unclear.</dd>
            </div>
            <div>
              <dt className="font-medium">Mail mode <span className="font-mono text-[11.5px] text-muted">MAIL_MODE={mailMode()}</span></dt>
              <dd className="text-muted">{mailMode() === "smart" ? "Real addresses get the real email (sent from the owner’s Google account). Test addresses such as example.com or *.test are redirected to the owner’s inbox, marked TEST MODE. Guest email replies are read from the inbox every 30 seconds." : "Test mode: guest emails logged to the Outbox; host emails delivered to the project owner’s inbox."}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHead title="Timer" hint="Vercel Hobby cron runs at most once a day, too slow for 15-minute reminders." />
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-ink-2">
          <li><strong>Supabase pg_cron</strong> calls <span className="font-mono text-[12px]">GET /api/tick</span> every 30 seconds through pg_net. No extra service or account.</li>
          <li><strong>Lazy catch-up:</strong> every page view and API call for an event runs that event’s timer first, so a late or missed cron tick can never leave a stale state.</li>
          <li><strong>Safe to repeat:</strong> each change is committed with a version check in one database transaction, so two ticks at once can’t send a reminder or a Final headcount twice.</li>
          <li><strong>Demo clock:</strong> <span className="font-mono text-[12px]">POST /api/events/:id/advance</span> moves only that event’s clock forward, to show 45 minutes in a few seconds.</li>
        </ul>
      </Card>

      <Card>
        <CardHead title="API for test scripts" hint="All endpoints return JSON, never an HTML error page. No login." />
        <div className="space-y-5 text-[13px]">
          <div>
            <div className="mb-1.5 font-medium">1 · Upload a guest list (live: invitations go out now)</div>
            <Code>{`curl -F "file=@BasilBrass_Input_Template.xlsx" ${base}/api/events`}</Code>
            <p className="mt-1.5 text-muted">Also accepts the raw .xlsx as the body, or JSON <span className="font-mono text-[12px]">{`{event:{...}, guests:[...]}`}</span>. Invalid file → HTTP 422 with every problem listed and <span className="font-mono text-[12px]">emails_sent_to_guests: 0</span>.</p>
          </div>
          <div>
            <div className="mb-1.5 font-medium">2 · A guest replies (plain HTTP intake)</div>
            <Code>{`curl -X POST ${base}/api/reply -H "Content-Type: application/json" \\
  -d '{"event_id":"EV-01","guest_id":"G001","text":"Yes, will bring my wife. She is vegetarian."}'`}</Code>
            <p className="mt-1.5 text-muted">Guest can be <span className="font-mono text-[12px]">guest_id</span> or <span className="font-mono text-[12px]">email</span>; text can be <span className="font-mono text-[12px]">text | reply | body | message</span>. Email channel: <span className="font-mono text-[12px]">POST /api/inbound</span> (Resend / SendGrid / Mailgun webhook shapes).</p>
          </div>
          <div>
            <div className="mb-1.5 font-medium">3 · Read the Final headcount</div>
            <Code>{`curl ${base}/api/events/EV-01/report            # JSON (202 while the window is open)
curl "${base}/api/events/EV-01/report?format=text" # the email as plain text`}</Code>
          </div>
          <div>
            <div className="mb-1.5 font-medium">4 · Whole event in one request (instant run)</div>
            <Code>{`curl -F "file=@with-replies.xlsx" "${base}/api/events?mode=simulate"
# workbook may include a "Replies" sheet: guest_id | reply | minute`}</Code>
            <p className="mt-1.5 text-muted">Runs the full window on a virtual clock with the same rules and the same AI, and returns the Final headcount, escalations and every email in the response.</p>
          </div>
          <div>
            <div className="mb-1.5 font-medium">Other</div>
            <Code>{`GET  ${base}/api/events/EV-01          # live state (runs the timer first)
POST ${base}/api/events/EV-01/advance  # {"minutes":15} | {"to":"next"} | {"to":"close"}
GET  ${base}/api/outbox?event=EV-01    # every email logged
GET  ${base}/api/tick                  # timer (idempotent)
GET  ${base}/api/health                # wiring check`}</Code>
          </div>
        </div>
      </Card>
    </div>
  );
}
