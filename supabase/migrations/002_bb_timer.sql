-- Minute-level timer for the RSVP desk: call the app's idempotent tick endpoint every 30 seconds.
-- (Vercel Hobby cron runs at most once a day, which is too slow for 15-minute reminders.)
select cron.schedule(
  'bb-rsvp-tick',
  '30 seconds',
  $$ select net.http_get(url := 'https://basil-brass-rsvp-liard.vercel.app/api/tick', timeout_milliseconds := 60000) $$
);
