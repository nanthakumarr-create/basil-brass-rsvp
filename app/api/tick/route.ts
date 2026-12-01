import { connection } from "next/server";
import { handleError, json } from "@/lib/http";
import { pollInbox } from "@/lib/inbox";
import { tickAll } from "@/lib/service";

export const maxDuration = 300;

/**
 * GET|POST /api/tick — the timer. Records new guest email replies (Google inbox), sends due reminders
 * and closes windows that have ended.
 * Called every 30 s by Supabase pg_cron (pg_net HTTP call), and lazily on page/API reads.
 * Safe to call any number of times: every send is guarded by an atomic version check.
 */
async function run() {
  await connection();
  try {
    const started = Date.now();
    const inbox = await pollInbox();
    const results = await tickAll();
    return json({ ok: true, inbox, checked: results.length, results, ms: Date.now() - started });
  } catch (e) {
    return handleError(e);
  }
}
export const GET = run;
export const POST = run;
