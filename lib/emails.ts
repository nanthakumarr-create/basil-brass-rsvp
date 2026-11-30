import type { EventRow, EventSettings, GuestRow } from "./types";

// Every subject and body the system sends. Plain code, so wording and format never drift.

export function tag(code: string) {
  return `[${code}]`;
}

const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
export function fmtIST(iso: string) {
  return `${IST.format(new Date(iso))} IST`;
}

const QUESTIONS = [
  "1. Will you be coming? (yes / no)",
  "2. Are you bringing anyone? If so, how many people?",
  "3. Do you (or your guests) have any dietary requirements?",
];
export const QUESTIONS_TEXT = QUESTIONS.join("\n");

function hello(g: GuestRow) {
  return `Hi ${g.name?.trim() || "there"},`;
}
function eventLabel(e: EventRow) {
  return e.event_name?.trim() || e.event_code;
}
const SIGN = "\n\nWarm regards,\nBasil & Brass Events, Pune";
const STOP = "\n\nIf you'd rather not hear from us about this event, just reply \"stop\".";

export function inviteMail(e: EventRow, g: GuestRow) {
  return {
    subject: `${tag(e.event_code)} You're invited: ${eventLabel(e)} - please RSVP`,
    body:
      `${hello(g)}\n\nYou're invited to ${eventLabel(e)}. Please reply to this email in your own words and tell us:\n\n` +
      `${QUESTIONS_TEXT}\n\nPlease reply by ${fmtIST(e.closes_at)}.` +
      STOP +
      SIGN,
  };
}

export function reminderMail(e: EventRow, g: GuestRow, n: number, max: number) {
  return {
    subject: `${tag(e.event_code)} Reminder ${n} of ${max}: RSVP for ${eventLabel(e)}`,
    body:
      `${hello(g)}\n\nWe haven't heard back from you yet about ${eventLabel(e)}. A short reply is all we need:\n\n` +
      `${QUESTIONS_TEXT}\n\nReplies close at ${fmtIST(e.closes_at)}.` +
      (n >= max ? " This is our last reminder." : "") +
      STOP +
      SIGN,
  };
}

export function clarifyMail(e: EventRow, g: GuestRow) {
  return {
    subject: `${tag(e.event_code)} Quick question about your RSVP for ${eventLabel(e)}`,
    body:
      `${hello(g)}\n\nThanks for your reply. We weren't quite sure whether you'll be joining us, so we're checking once:\n\n` +
      `${QUESTIONS_TEXT}\n\nA clear "yes" or "no" helps us get the numbers right. ` +
      `If we can't confirm by ${fmtIST(e.closes_at)}, we'll count you as not attending this time.` +
      SIGN,
  };
}

export function waitlistMail(e: EventRow, g: GuestRow) {
  return {
    subject: `${tag(e.event_code)} You're on the waitlist for ${eventLabel(e)}`,
    body:
      `${hello(g)}\n\nThank you for replying. ${eventLabel(e)} is now at full capacity, so you are on the WAITLIST and ` +
      `your seat is NOT confirmed yet${g.plus_ones > 0 ? ` (this covers you and your ${g.plus_ones} guest${g.plus_ones > 1 ? "s" : ""})` : ""}.\n\n` +
      `If a seat opens up, the host will contact you directly. Please don't plan to attend unless you hear from us.` +
      SIGN,
  };
}

export function escalationSubject(code: string, guestId: string, s: EventSettings) {
  const core = `ESCALATION [${guestId}]`;
  return s.subject_mode === "exact" ? core : `${tag(code)} ${core}`;
}

export function escalationMail(e: EventRow, g: GuestRow) {
  return {
    subject: escalationSubject(e.event_code, g.guest_id, e.settings),
    body:
      `VIP guest has not replied and the RSVP window for ${eventLabel(e)} (${e.event_code}) has closed.\n\n` +
      `Guest: ${g.guest_id} | ${g.name ?? ""} | ${g.email}\n` +
      `Emails sent: 1 invitation + ${g.reminders_sent} reminder(s)\n\n` +
      `This VIP is NOT counted in the final headcount. It's your call: contact them directly and adjust the ` +
      `caterer order yourself if they confirm. The system will not contact the caterer.`,
  };
}

export function finalSubject(code: string, s: EventSettings) {
  return s.subject_mode === "exact" ? "Final headcount" : `${tag(code)} Final headcount`;
}

export function validationMail(code: string | null, problems: string[], filename: string | null) {
  return {
    subject: `${tag(code || "NO-EVENT-ID")} Guest list rejected - nothing was sent to guests`,
    body:
      `Your upload${filename ? ` (${filename})` : ""} could not be used, so NO emails were sent to any guest.\n\n` +
      `Problems found:\n${problems.map((p) => `- ${p}`).join("\n")}\n\n` +
      `Please fix the file and upload it again.`,
  };
}
