# Basil & Brass — RSVP Desk

Mesa School of Business · AI with Mihirr Sose · Term 2 mid-term build (Section A: Basil & Brass Events, Pune).

A host uploads one Excel guest list per event. The system emails every guest, reads their free-text replies with AI, chases the ones who don't answer, protects the venue capacity, and sends the host **one** `Final headcount` email when the RSVP window closes. It never contacts the caterer: the host reviews the numbers and decides.

- **Live app:** https://basil-brass-rsvp-liard.vercel.app (no login)
- **Rules & API page:** https://basil-brass-rsvp-liard.vercel.app/docs
- **GitHub:** https://github.com/nanthakumarr-create/basil-brass-rsvp

## How it works (Component Map)

| Stage | What happens | Where |
|---|---|---|
| Trigger | Host uploads the Excel file (or a script POSTs it) | `app/upload`, `POST /api/events` |
| Input | File checked: sheets, columns, emails, host email, numbers. Bad file → host told what's wrong, **nothing sent to guests** | `lib/validate.ts` |
| Context | Per event: capacity, host email, gap, window, first-email time. Per guest: status, plus-ones, dietary, reply time, reminders sent, clarification sent | Supabase `bb_*` tables |
| Processing | Who gets emailed, reminders (max 2), one clarification, never re-email declined / opted-out, capacity, VIP priority, waitlist, counts, subjects | `lib/engine.ts` (pure functions) |
| **AI** | Reads **one** reply + the three questions → `{status, plus_ones, dietary, confidence}` | `lib/classify.ts` (Gemini) |
| Output | Guest emails, waitlist notices, `ESCALATION [Gxxx]`, one `Final headcount` | `lib/emails.ts`, `lib/mailer.ts` |
| Human gate | Host reads Final headcount + escalations and decides on VIPs and the caterer | — |

**The AI is used for exactly one thing.** The model never sees capacity, other guests, VIP flags or the headcount, and its output is checked by code (`sanitize()`): an unknown status becomes `unclear`, more than 10 plus-ones becomes `unclear`, and confidence below 0.6 becomes `unclear`. If Gemini is down, a cautious keyword fallback keeps the app running.

## Rules from the brief → code

| Rule | Code |
|---|---|
| Email every guest once at the start | `engine.start()` |
| Reminder after `reminder_gap_minutes`, at most 2, only to guests who never replied | `engine.tick()` |
| Never email a guest who declined or asked to be left alone | `engine.applyReply()`, `tick()` |
| Unclear → exactly one clarification; still unclear → not attending | `engine.applyReply()` |
| Plus-ones take seats; capacity = guests + plus-ones | `engine.finalize()` |
| Over capacity: VIPs first, then reply order; waitlisted guests are told | `engine.finalize()` |
| VIP silent at close → not counted, host gets `ESCALATION [G004]` | `engine.finalize()` |
| One `Final headcount`: `G001 \| ATTENDING \| 2` per guest, total, dietary counts | `engine.buildSummary()` |
| Every subject starts with the event ID | `lib/emails.ts` |
| Never contacts the caterer | no caterer address exists in the system |
| Bad file → host told clearly, nothing sent | `lib/validate.ts`, `service.recordRejectedUpload()` |

## Decisions the brief left open

All are single environment variables.

| Setting | Default | Meaning |
|---|---|---|
| `SUBJECT_MODE` | `prefix` | `[EV-01] Final headcount`, `[EV-01] ESCALATION [G004]`. The brief says every subject starts with the event ID. `exact` gives `Final headcount` / `ESCALATION [G004]`. |
| `COUNT_MEANING` | `seats` | Number after the status = guest + plus-ones (0 unless ATTENDING). `plus_ones` prints plus-ones only. |
| `MAIL_MODE` | `redirect` | Test mode: guest emails go to dummy addresses and are only logged to the Outbox; host emails are really delivered, but to `MAIL_REDIRECT_TO`. `outbox` = log only; `live` = real recipients. |
| `AI_CONFIDENCE_THRESHOLD` | `0.6` | Below this, a yes/no is treated as unclear. |

Other choices:
- **Seats are allocated once, at close.** Live allocation would confirm a guest and then bump them when a late VIP replies.
- **A party is never split.** If a party doesn't fit, it's waitlisted, and a smaller party later in the queue can still take the remaining seats.
- **Reply order** = time of the first *clear* "yes".
- **Unclear-after-clarification and opted-out** both show as `DECLINED | 0`, since the brief allows only four statuses.
- **Late replies** (after close) are logged but not applied.

## Timer (minute-level on Vercel Hobby)

Vercel Hobby cron runs at most once a day. Instead:
1. **Supabase `pg_cron`** calls `GET /api/tick` every 30 seconds via `pg_net`. No extra service or account is needed.
2. **Lazy catch-up:** every page view and API call for an event runs that event's timer first.
3. **Safe to repeat:** each change commits through one Postgres function (`bb_commit`) with a version check, so two ticks at once can't double-send.
4. **Demo clock:** `POST /api/events/:id/advance` moves one event's clock forward, so a 45-minute window can be shown in seconds.

Tradeoff: the timer depends on the Supabase project being up, and fires up to about 30 seconds late. The lazy catch-up covers any missed tick.

## API (for automated tests)

All endpoints return JSON, with no login and no HTML error pages.

```bash
# Upload (live): multipart (any field name), raw .xlsx body, or JSON {event, guests}
curl -F "file=@BasilBrass_Input_Template.xlsx" https://basil-brass-rsvp-liard.vercel.app/api/events
#   invalid → 422 {errors:[{sheet,row,field,message}], emails_sent_to_guests: 0}

# Guest reply (plain HTTP intake). Tolerant field names:
#   event_id|event|event_code, guest_id|email|from, text|reply|body|message
curl -X POST https://basil-brass-rsvp-liard.vercel.app/api/reply -H "Content-Type: application/json" \
  -d '{"event_id":"EV-01","guest_id":"G001","text":"Yes, will bring my wife"}'

# Inbound email webhook (email channel): Resend email.received / SendGrid / Mailgun shapes
POST /api/inbound

# Final headcount (202 while the window is open)
curl https://basil-brass-rsvp-liard.vercel.app/api/events/EV-01/report
curl "https://basil-brass-rsvp-liard.vercel.app/api/events/EV-01/report?format=text"

# Whole event in one request: add a "Replies" sheet (guest_id | reply | minute) or ?mode=simulate
curl -F "file=@full-scenario-with-replies.xlsx" https://basil-brass-rsvp-liard.vercel.app/api/events

GET  /api/events/:id          # state (id = uuid or event code; runs the timer first)
POST /api/events/:id/advance  # {"minutes":15} | {"to":"next"} | {"to":"close"}
GET  /api/outbox?event=EV-01  # every email
GET  /api/tick                # timer
GET  /api/health
GET  /api                    # machine-readable index of every endpoint
```

The test script format isn’t published yet, so common guesses are routed to the same handlers: `POST /`, `/api/upload`, `/api/process`, `/api/run` → upload; `POST /api/rsvp`, `/api/replies`, `/api/respond` → reply; `POST /api/webhook`, `/api/email` → inbound email; `GET /api/headcount?event_id=EV-01` → report. When an event code is reused, the newest upload with that code is used.

## Tests

```bash
npm test                                    # 51 unit tests: engine rules + validation (no network)
LIVE_AI=1 npx vitest run tests/ai.live.test.ts   # 10 real-Gemini classification checks
node scripts/e2e.mjs https://basil-brass-rsvp-liard.vercel.app   # 78 end-to-end checks against a deployment
```

Sample files are in `public/samples/`: the official template, a live demo dinner, an all-rules file with replies, an over-capacity file, and the four invalid files (missing sheet, empty guest list, guest with no email, no host email).

## Run locally

```bash
npm install
# .env.local: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY, RESEND_API_KEY,
#             MAIL_MODE=redirect, MAIL_REDIRECT_TO=<your inbox>
# database: run supabase/migrations/*.sql in the Supabase SQL editor
npm run dev
```

Stack: Next.js 16 (App Router) on Vercel · Supabase Postgres · Gemini (`gemini-3.8-flash`, falls back to `gemini-flash-latest`) · Resend.

## Known limits

- **Email runs through the owner's Google account** (Apps Script bridge in `scripts/google-mailer.gs`, `MAIL_MODE=smart`). Real addresses get real email; test addresses (example.com, *.test, ...) are redirected to the owner's inbox marked TEST MODE. Guest email replies are read from that inbox every 30 s by `/api/tick`. Google's limit is about 1,500 emails a day.
- **Gemini 2.5 Flash** (the usual default) is closed to new API keys ("no longer available to new users"), so the app uses `gemini-3.8-flash`.
