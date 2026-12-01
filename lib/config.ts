import type { EventSettings } from "./types";

// Every open decision from the brief is one setting here, overridable by env var.

function pick<T extends string>(v: string | undefined, allowed: readonly T[], dflt: T): T {
  const s = (v ?? "").trim().toLowerCase() as T;
  return allowed.includes(s) ? s : dflt;
}

export function defaultSettings(): EventSettings {
  return {
    // OPEN DECISION B — chosen: prefix (every subject starts with [EV-xx]).
    subject_mode: pick(process.env.SUBJECT_MODE, ["prefix", "exact"] as const, "prefix"),
    // OPEN DECISION A — default: seats taken (guest + plus-ones). Confirm with school.
    count_meaning: pick(process.env.COUNT_MEANING, ["seats", "plus_ones"] as const, "seats"),
    confidence_threshold: clampNum(Number(process.env.AI_CONFIDENCE_THRESHOLD ?? 0.6), 0, 1, 0.6),
    max_reminders: 2,
  };
}

function clampNum(n: number, lo: number, hi: number, d: number) {
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
}

/**
 * MAIL_MODE
 *  - smart:    DEFAULT. Real addresses get the real email. Test/dummy addresses (example.com, *.test, ...)
 *              are redirected to MAIL_REDIRECT_TO (the owner's inbox) with a TEST MODE note on top.
 *  - outbox:   log every email to the Outbox page only.
 *  - redirect: log everything; deliver only host emails, to MAIL_REDIRECT_TO.
 *  - live:     deliver every email to its real recipient, no redirects.
 */
export type MailMode = "smart" | "outbox" | "redirect" | "live";
export function mailMode(): MailMode {
  return pick(process.env.MAIL_MODE, ["smart", "outbox", "redirect", "live"] as const, "smart");
}

/** Reserved / dummy domains that must never receive real email (RFC 2606 + common placeholders). */
export function isTestAddress(email: string): boolean {
  const d = String(email).toLowerCase().split("@")[1]?.trim() ?? "";
  if (!d || !d.includes(".")) return true;
  if (/(^|\.)example\.(com|org|net|edu)$/.test(d)) return true;
  if (/\.(example|test|invalid|localhost|local)$/.test(d)) return true;
  return ["test.com", "test.org", "dummy.com", "fake.com", "email.com", "domain.com"].includes(d);
}

/** Google Apps Script mail bridge (scripts/google-mailer.gs). When set, all mail goes through it. */
export const GOOGLE_MAILER_URL = process.env.GOOGLE_MAILER_URL || "";
export const GOOGLE_MAILER_SECRET = process.env.GOOGLE_MAILER_SECRET || "";

export const MAIL_FROM = process.env.MAIL_FROM || "Basil & Brass RSVP <onboarding@resend.dev>";
export const MAIL_REDIRECT_TO = process.env.MAIL_REDIRECT_TO || "";
export const ALLOW_TIME_TRAVEL = (process.env.ALLOW_TIME_TRAVEL ?? "true") !== "false";
// gemini-2.5-flash is closed to new API users (HTTP 404 "no longer available"); Google points to 3.8 Flash.
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
export const GEMINI_BACKUP_MODEL = process.env.GEMINI_BACKUP_MODEL || "gemini-flash-latest";
export const OWNER_WINDOW_MINUTES = 120;

export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
