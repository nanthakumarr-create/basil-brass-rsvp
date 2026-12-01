import { connection } from "next/server";
import { GEMINI_MODEL, defaultSettings, mailMode } from "@/lib/config";
import { mailTransport } from "@/lib/mailer";
import { db } from "@/lib/db";
import { json } from "@/lib/http";

/** GET /api/health — is everything wired up? (no secrets returned) */
export async function GET() {
  await connection();
  let database = "ok";
  try {
    const { error } = await db().from("bb_events").select("id", { head: true, count: "exact" }).limit(1);
    if (error) database = `error: ${error.message}`;
  } catch (e) {
    database = `error: ${e instanceof Error ? e.message : String(e)}`;
  }
  return json({
    ok: database === "ok",
    database,
    ai_model: GEMINI_MODEL,
    ai_key_present: !!process.env.GEMINI_API_KEY,
    mail_mode: mailMode(),
    mail_transport: mailTransport(),
    mail_provider_key_present: mailTransport() !== "none",
    settings: defaultSettings(),
    time: new Date().toISOString(),
  });
}
