// Shared types. Column names match the Supabase tables (snake_case) on purpose,
// so the same objects travel from the engine to the database with no mapping.

/** Where a guest is in the conversation. Decided by code, never by the model. */
export type Rsvp =
  | "pending" // invited, no reply yet
  | "attending" // said yes (seat not guaranteed until the window closes)
  | "declined" // said no
  | "unclear" // unclear reply, clarification email sent, waiting
  | "unclear_final" // still unclear after the clarification: counts as not attending
  | "stop"; // asked to be left alone: never emailed again, not attending

/** The four statuses allowed in the Final headcount email. */
export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";

export type MailKind =
  | "invite"
  | "reminder"
  | "clarify"
  | "waitlist"
  | "escalation"
  | "final"
  | "validation";

export const HOST_KINDS: MailKind[] = ["escalation", "final", "validation"];

export interface EventSettings {
  /** OPEN DECISION B: "prefix" => "[EV-01] Final headcount"; "exact" => "Final headcount". */
  subject_mode: "prefix" | "exact";
  /** OPEN DECISION A: number after the status. "seats" = guest + plus-ones; "plus_ones" = plus-ones only. */
  count_meaning: "seats" | "plus_ones";
  /** AI answers below this confidence are treated as unclear. */
  confidence_threshold: number;
  /** Brief: no more than two reminders in all. */
  max_reminders: number;
  /** True when the whole window was run instantly on a virtual clock (test runs). */
  simulated?: boolean;
}

export interface EventRow {
  id: string;
  event_code: string;
  event_name: string | null;
  venue_capacity: number;
  host_email: string;
  reminder_gap_minutes: number;
  rsvp_window_minutes: number;
  first_email_at: string;
  closes_at: string;
  status: "collecting" | "closed";
  closed_at: string | null;
  clock_offset_ms: number;
  version: number;
  settings: EventSettings;
  warnings: string[];
  summary: FinalSummary | null;
  source_filename: string | null;
  created_at: string;
}

export interface GuestRow {
  id: string;
  event_id: string;
  row_no: number;
  guest_id: string;
  name: string | null;
  email: string;
  vip: boolean;
  rsvp: Rsvp;
  plus_ones: number;
  dietary: string[];
  replied_at: string | null;
  last_reply_at: string | null;
  reminders_sent: number;
  last_reminder_at: string | null;
  clarification_sent: boolean;
  clarification_sent_at: string | null;
  opted_out: boolean;
  final_status: FinalStatus | null;
  final_count: number | null;
  escalated: boolean;
  waitlist_notified: boolean;
}

export interface OutMail {
  id: string;
  guest_uuid: string | null;
  guest_id: string | null;
  kind: MailKind;
  to_email: string;
  subject: string;
  body: string;
  virtual_at: string;
}

export interface ReplyLog {
  guest_uuid: string | null;
  guest_id: string | null;
  received_at: string;
  channel: string;
  from_email: string | null;
  raw_text: string;
  classification: Classification | null;
  classifier: string | null;
  applied_as: string;
  note: string | null;
}

/** What the AI returns for one free-text reply. Validated before use. */
export interface Classification {
  status: "attending" | "declined" | "unclear" | "stop_contact";
  plus_ones: number;
  dietary: string[];
  confidence: number;
}

export interface FinalLine {
  guest_id: string;
  status: FinalStatus;
  count: number;
}

export interface FinalSummary {
  lines: FinalLine[];
  total_headcount: number;
  capacity: number;
  dietary: Record<string, number>;
  counts: Record<FinalStatus, number>;
  escalated_vips: string[];
  waitlisted: string[];
  subject: string;
  body: string;
}

export interface EventState {
  event: EventRow;
  guests: GuestRow[];
}

/** Result of one engine step: the new state plus what to send and log. */
export interface StepResult {
  state: EventState;
  mails: OutMail[];
  replies: ReplyLog[];
  changed: boolean;
}
