import * as XLSX from "xlsx";

// RULE 12 — read the uploaded workbook and refuse anything incomplete or nonsensical.
// Plain code. Tolerant of formatting (case, spacing, header aliases, key/value event sheet),
// strict about meaning (missing sheets, no guests, no email, no host email, bad numbers).

export interface Problem {
  sheet: string | null;
  row: number | null; // Excel row number, 1-based, as the host sees it
  field: string | null;
  message: string;
}

export interface ParsedEvent {
  event_code: string;
  event_name: string | null;
  venue_capacity: number;
  host_email: string;
  reminder_gap_minutes: number;
  rsvp_window_minutes: number;
}
export interface ParsedGuest {
  row_no: number;
  guest_id: string;
  name: string | null;
  email: string;
  vip: boolean;
}
export interface ParsedReply {
  guest_id: string | null;
  email: string | null;
  text: string;
  minute: number | null;
  row_no: number;
}

export interface ParseResult {
  ok: boolean;
  errors: Problem[];
  warnings: string[];
  event: ParsedEvent | null;
  guests: ParsedGuest[];
  replies: ParsedReply[];
  /** Best-effort host email / event id even when invalid, so we can tell the host. */
  hint: { host_email: string | null; event_code: string | null };
}

const EMAIL_RE = /^[^\s@<>(),;:"\[\]]+@[^\s@<>(),;:"\[\]]+\.[A-Za-z]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s);

const norm = (s: unknown) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

const ALIASES: Record<string, string[]> = {
  guest_id: ["guest_id", "guestid", "id", "guest_no", "guest_number", "guest_code"],
  name: ["name", "guest_name", "full_name", "guest"],
  email: ["email", "email_address", "e_mail", "mail", "email_id", "guest_email"],
  vip: ["vip", "is_vip", "vip_y_n", "vip_yes_no", "vip_status"],
  event_id: ["event_id", "eventid", "event_code", "id"],
  event_name: ["event_name", "name", "event", "title"],
  venue_capacity: ["venue_capacity", "capacity", "seats", "max_capacity"],
  host_email: ["host_email", "host", "host_mail", "host_email_address", "email"],
  reminder_gap_minutes: ["reminder_gap_minutes", "reminder_gap", "reminder_gap_mins", "gap_minutes", "reminder_minutes"],
  rsvp_window_minutes: ["rsvp_window_minutes", "rsvp_window", "rsvp_window_mins", "window_minutes"],
  reply: ["reply", "reply_text", "text", "message", "body", "response", "free_text"],
  minute: ["minute", "minutes", "at_minute", "reply_minute", "minutes_after_start", "after_minutes", "time_minutes"],
};

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && v && "text" in (v as Record<string, unknown>)) return String((v as { text: unknown }).text).trim();
  return String(v).trim();
}

function findSheet(wb: XLSX.WorkBook, wanted: "guests" | "event" | "replies"): string | null {
  const names = wb.SheetNames;
  const exact = names.find((n) => norm(n) === wanted || norm(n) === wanted.replace(/s$/, ""));
  if (exact) return exact;
  if (wanted === "guests") return names.find((n) => /guest|invitee|attendee/.test(norm(n))) ?? null;
  if (wanted === "event") return names.find((n) => /^event|event_details|event_info|details/.test(norm(n)) && !/guest/.test(norm(n))) ?? null;
  return names.find((n) => /repl|respon|rsvp/.test(norm(n))) ?? null;
}

function sheetRows(wb: XLSX.WorkBook, name: string): unknown[][] {
  const ws = wb.Sheets[name];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true, defval: "", raw: true });
}

function headerIndex(header: unknown[], keys: string[]): Record<string, number> {
  const idx: Record<string, number> = {};
  const normed = header.map(norm);
  for (const key of keys) {
    for (const alias of ALIASES[key] ?? [key]) {
      const i = normed.indexOf(alias);
      if (i >= 0 && !Object.values(idx).includes(i)) {
        idx[key] = i;
        break;
      }
    }
  }
  return idx;
}

function parseVip(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "vip", "x"].includes(s)) return true;
  if (["no", "n", "false", "0", ""].includes(s)) return false;
  return null;
}

function parsePositive(raw: unknown, integer: boolean): number | null {
  const s = typeof raw === "number" ? String(raw) : cell(raw).replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (integer && !Number.isInteger(n)) return null;
  return n;
}

/** Event sheet can be "header row + one value row" (template) or "field | value" pairs. */
function readEventSheet(rows: unknown[][]): { values: Record<string, unknown>; extraRows: number; rowNo: number } {
  const nonEmpty = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.some((c) => cell(c) !== ""));
  if (!nonEmpty.length) return { values: {}, extraRows: 0, rowNo: 0 };
  const keys = ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"];
  const isKey = (v: unknown) => keys.some((k) => (ALIASES[k] ?? [k]).includes(norm(v)));
  // Header row across the top (template; may sit under a title row) vs. field names down the first column.
  const headerPos = nonEmpty.findIndex(({ r }) => r.filter(isKey).length >= 2);
  const keysInFirstCol = nonEmpty.filter(({ r }) => isKey(r[0])).length;
  const vertical = headerPos < 0 && keysInFirstCol >= 1;
  if (!vertical) {
    const hp = Math.max(0, headerPos);
    const first = nonEmpty[hp];
    const idx = headerIndex(first.r, keys);
    const data = nonEmpty.slice(hp + 1);
    const row = data[0];
    const values: Record<string, unknown> = {};
    if (row) for (const k of keys) if (idx[k] !== undefined) values[k] = row.r[idx[k]];
    return { values, extraRows: Math.max(0, data.length - 1), rowNo: row ? row.i + 1 : first.i + 2 };
  }
  // Vertical key/value layout.
  const values: Record<string, unknown> = {};
  for (const { r } of nonEmpty) {
    const k = norm(r[0]);
    const key = keys.find((kk) => (ALIASES[kk] ?? [kk]).includes(k));
    if (key && values[key] === undefined) values[key] = r[1];
  }
  return { values, extraRows: 0, rowNo: 2 };
}

export function parseWorkbookBuffer(buf: ArrayBuffer | Uint8Array, filename?: string | null): ParseResult {
  const empty: ParseResult = { ok: false, errors: [], warnings: [], event: null, guests: [], replies: [], hint: { host_email: null, event_code: null } };
  if (!buf || (buf as ArrayBuffer).byteLength === 0) {
    empty.errors.push({ sheet: null, row: null, field: null, message: "The uploaded file is empty." });
    return empty;
  }
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { type: "array", cellDates: false, dense: false });
  } catch {
    empty.errors.push({ sheet: null, row: null, field: null, message: `Could not read ${filename ? `"${filename}"` : "the file"} as an Excel workbook (.xlsx). Please upload the Basil & Brass template.` });
    return empty;
  }
  // A CSV or text file "parses" into one sheet called Sheet1; treat that as a wrong file.
  return parseWorkbook(wb);
}

export function parseWorkbook(wb: XLSX.WorkBook): ParseResult {
  const errors: Problem[] = [];
  const warnings: string[] = [];
  const hint = { host_email: null as string | null, event_code: null as string | null };

  const guestSheet = findSheet(wb, "guests");
  const eventSheet = findSheet(wb, "event");
  const replySheet = findSheet(wb, "replies");
  if (!guestSheet) errors.push({ sheet: "Guests", row: null, field: null, message: `Missing sheet "Guests". The workbook has: ${wb.SheetNames.map((n) => `"${n}"`).join(", ") || "no sheets"}.` });
  if (!eventSheet) errors.push({ sheet: "Event", row: null, field: null, message: `Missing sheet "Event". The workbook has: ${wb.SheetNames.map((n) => `"${n}"`).join(", ") || "no sheets"}.` });

  // ── Event sheet ──
  let event: ParsedEvent | null = null;
  if (eventSheet) {
    const { values, extraRows, rowNo } = readEventSheet(sheetRows(wb, eventSheet));
    const sh = eventSheet;
    if (!Object.keys(values).length) {
      errors.push({ sheet: sh, row: null, field: null, message: "The Event sheet is empty. It needs one row: event_id, event_name, venue_capacity, host_email, reminder_gap_minutes, rsvp_window_minutes." });
    } else {
      if (extraRows > 0) warnings.push(`The Event sheet has ${extraRows + 1} rows; only the first one was used.`);
      const code = cell(values.event_id);
      const host = cell(values.host_email).replace(/^mailto:/i, "");
      hint.event_code = code || null;
      hint.host_email = host && isEmail(host) ? host : null;
      const cap = parsePositive(values.venue_capacity, true);
      const gap = parsePositive(values.reminder_gap_minutes, false);
      const win = parsePositive(values.rsvp_window_minutes, false);
      if (!code) errors.push({ sheet: sh, row: rowNo, field: "event_id", message: "Event has no event_id." });
      else if (code.length > 40) errors.push({ sheet: sh, row: rowNo, field: "event_id", message: "event_id is too long (max 40 characters)." });
      else if (/[\/\\\[\]?#%<>"]/.test(code)) errors.push({ sheet: sh, row: rowNo, field: "event_id", message: `event_id "${code}" contains characters that can't be used in an email subject tag (/ \\ [ ] ? # % < > ").` });
      if (cap !== null && cap > 100_000) errors.push({ sheet: sh, row: rowNo, field: "venue_capacity", message: `venue_capacity ${cap} is not realistic (max 100000).` });
      if (gap !== null && gap > 60 * 24 * 14) errors.push({ sheet: sh, row: rowNo, field: "reminder_gap_minutes", message: "reminder_gap_minutes is longer than 14 days; that looks like a mistake." });
      if (!host) errors.push({ sheet: sh, row: rowNo, field: "host_email", message: "Event has no host_email, so there is nobody to send the headcount to." });
      else if (!isEmail(host)) errors.push({ sheet: sh, row: rowNo, field: "host_email", message: `host_email "${host}" is not a valid email address.` });
      if (values.venue_capacity === undefined || cell(values.venue_capacity) === "") errors.push({ sheet: sh, row: rowNo, field: "venue_capacity", message: "Event has no venue_capacity." });
      else if (cap === null) errors.push({ sheet: sh, row: rowNo, field: "venue_capacity", message: `venue_capacity "${cell(values.venue_capacity)}" must be a whole number of at least 1.` });
      if (values.reminder_gap_minutes === undefined || cell(values.reminder_gap_minutes) === "") errors.push({ sheet: sh, row: rowNo, field: "reminder_gap_minutes", message: "Event has no reminder_gap_minutes." });
      else if (gap === null) errors.push({ sheet: sh, row: rowNo, field: "reminder_gap_minutes", message: `reminder_gap_minutes "${cell(values.reminder_gap_minutes)}" must be a number greater than 0.` });
      if (values.rsvp_window_minutes === undefined || cell(values.rsvp_window_minutes) === "") errors.push({ sheet: sh, row: rowNo, field: "rsvp_window_minutes", message: "Event has no rsvp_window_minutes." });
      else if (win === null) errors.push({ sheet: sh, row: rowNo, field: "rsvp_window_minutes", message: `rsvp_window_minutes "${cell(values.rsvp_window_minutes)}" must be a number greater than 0.` });
      if (gap !== null && win !== null) {
        if (gap >= win) warnings.push(`reminder_gap_minutes (${gap}) is not shorter than rsvp_window_minutes (${win}), so no reminder will go out before the window closes.`);
        else if (gap * 2 >= win) warnings.push(`Only one reminder fits: the second would be due at minute ${gap * 2}, after the window closes at minute ${win}.`);
        if (win > 120) warnings.push(`rsvp_window_minutes is ${win}; the owner expects the final headcount within 120 minutes of upload.`);
        if (win > 60 * 24 * 14) errors.push({ sheet: sh, row: rowNo, field: "rsvp_window_minutes", message: "rsvp_window_minutes is longer than 14 days; that looks like a mistake." });
      }
      if (code && host && isEmail(host) && cap !== null && gap !== null && win !== null) {
        event = {
          event_code: code,
          event_name: cell(values.event_name) || null,
          venue_capacity: cap,
          host_email: host.toLowerCase(),
          reminder_gap_minutes: gap,
          rsvp_window_minutes: win,
        };
      }
    }
  }

  // ── Guests sheet ──
  const guests: ParsedGuest[] = [];
  if (guestSheet) {
    const rows = sheetRows(wb, guestSheet);
    const hIdx = rows.findIndex((r) => r.some((c) => ["guest_id", "email", "guestid", "email_address"].includes(norm(c))));
    if (hIdx < 0) {
      const anyData = rows.some((r) => r.some((c) => cell(c) !== ""));
      errors.push({
        sheet: guestSheet,
        row: 1,
        field: null,
        message: anyData
          ? "The Guests sheet has no header row with guest_id, name, email, vip."
          : "The guest list is empty: the Guests sheet has no rows.",
      });
    } else {
      const idx = headerIndex(rows[hIdx], ["guest_id", "name", "email", "vip"]);
      for (const k of ["guest_id", "email"]) if (idx[k] === undefined) errors.push({ sheet: guestSheet, row: hIdx + 1, field: k, message: `The Guests sheet is missing the "${k}" column.` });
      if (idx.vip === undefined) warnings.push('The Guests sheet has no "vip" column; every guest is treated as non-VIP.');
      if (idx.guest_id !== undefined && idx.email !== undefined) {
        const seenId = new Map<string, number>();
        const seenEmail = new Map<string, number>();
        let blankVip = 0;
        for (let i = hIdx + 1; i < rows.length; i++) {
          const r = rows[i];
          if (!r.some((c) => cell(c) !== "")) continue;
          const rowNo = i + 1;
          const gid = cell(r[idx.guest_id]);
          const email = cell(r[idx.email]).replace(/^mailto:/i, "");
          const name = idx.name !== undefined ? cell(r[idx.name]) : "";
          const vipRaw = idx.vip !== undefined ? cell(r[idx.vip]) : "";
          const who = gid || name || `row ${rowNo}`;
          let bad = false;
          if (!gid) { errors.push({ sheet: guestSheet, row: rowNo, field: "guest_id", message: `Guest ${name ? `"${name}" ` : ""}on row ${rowNo} has no guest_id.` }); bad = true; }
          else if (seenId.has(gid.toUpperCase())) { errors.push({ sheet: guestSheet, row: rowNo, field: "guest_id", message: `guest_id ${gid} appears twice (rows ${seenId.get(gid.toUpperCase())} and ${rowNo}).` }); bad = true; }
          if (!email) { errors.push({ sheet: guestSheet, row: rowNo, field: "email", message: `Guest ${who} (row ${rowNo}) has no email address.` }); bad = true; }
          else if (!isEmail(email)) { errors.push({ sheet: guestSheet, row: rowNo, field: "email", message: `Guest ${who} (row ${rowNo}) has an invalid email: "${email}".` }); bad = true; }
          else if (seenEmail.has(email.toLowerCase())) { errors.push({ sheet: guestSheet, row: rowNo, field: "email", message: `Email ${email} is used by two guests (rows ${seenEmail.get(email.toLowerCase())} and ${rowNo}); replies could not be matched.` }); bad = true; }
          const vip = parseVip(vipRaw);
          if (vip === null) { errors.push({ sheet: guestSheet, row: rowNo, field: "vip", message: `Guest ${who} (row ${rowNo}) has vip "${vipRaw}"; use Yes or No.` }); bad = true; }
          if (idx.vip !== undefined && vipRaw === "") blankVip++;
          if (gid) seenId.set(gid.toUpperCase(), rowNo);
          if (email) seenEmail.set(email.toLowerCase(), rowNo);
          if (!bad) guests.push({ row_no: rowNo, guest_id: gid, name: name || null, email: email.toLowerCase(), vip: !!vip });
        }
        if (blankVip) warnings.push(`${blankVip} guest(s) have a blank vip cell; treated as No.`);
        const anyGuestRow = rows.slice(hIdx + 1).some((r) => r.some((c) => cell(c) !== ""));
        if (!anyGuestRow) errors.push({ sheet: guestSheet, row: null, field: null, message: "The guest list is empty: the Guests sheet has headers but no guests." });
        if (guests.length > 2000) errors.push({ sheet: guestSheet, row: null, field: null, message: "More than 2000 guests; split the event into smaller files." });
        const noName = guests.filter((g) => !g.name).length;
        if (noName) warnings.push(`${noName} guest(s) have no name; emails will greet them as "Hi there".`);
      }
    }
  }

  // ── Optional Replies sheet (for automated test runs) ──
  const replies: ParsedReply[] = [];
  if (replySheet && replySheet !== guestSheet && replySheet !== eventSheet) {
    const rows = sheetRows(wb, replySheet);
    const hIdx = rows.findIndex((r) => r.some((c) => (ALIASES.reply ?? []).includes(norm(c))));
    if (hIdx >= 0) {
      const idx = headerIndex(rows[hIdx], ["guest_id", "email", "reply", "minute"]);
      for (let i = hIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r.some((c) => cell(c) !== "")) continue;
        const text = idx.reply !== undefined ? cell(r[idx.reply]) : "";
        const minute = idx.minute !== undefined ? parsePositive(r[idx.minute], false) ?? (cell(r[idx.minute]) === "0" ? 0 : null) : null;
        replies.push({
          guest_id: idx.guest_id !== undefined ? cell(r[idx.guest_id]) || null : null,
          email: idx.email !== undefined ? cell(r[idx.email]).toLowerCase() || null : null,
          text,
          minute,
          row_no: i + 1,
        });
      }
    }
  }

  if (errors.length === 0 && guests.length === 0 && guestSheet)
    errors.push({ sheet: guestSheet, row: null, field: null, message: "The guest list is empty." });
  const ok = errors.length === 0 && !!event && guests.length > 0;
  return { ok, errors, warnings, event, guests, replies, hint };
}

/** JSON input (for scripts): { event: {...}, guests: [...], replies?: [...] } — validated with the same rules. */
export function parseJsonInput(body: unknown): ParseResult {
  const b = (body ?? {}) as Record<string, unknown>;
  const pickObj = (...keys: string[]) => keys.map((k) => b[k]).find((v) => v !== undefined);
  const ev = pickObj("event", "Event", "event_details");
  const gs = pickObj("guests", "Guests", "guest_list");
  const rs = pickObj("replies", "Replies", "responses");
  // Make every row a flat object of plain values, so odd JSON (null rows, nested values) can't crash the parser.
  const flat = (x: unknown): Record<string, unknown> =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, v]) => [k, v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : v]))
      : {};
  const wb = XLSX.utils.book_new();
  if (gs !== undefined) {
    const arr = (Array.isArray(gs) ? gs : []).map(flat).filter((o) => Object.keys(o).length > 0);
    const ws = arr.length
      ? XLSX.utils.json_to_sheet(arr as Record<string, unknown>[])
      : XLSX.utils.aoa_to_sheet([["guest_id", "name", "email", "vip"]]);
    XLSX.utils.book_append_sheet(wb, ws, "Guests");
  }
  if (ev !== undefined) {
    const obj = flat(Array.isArray(ev) ? ev[0] : ev);
    const ws = Object.keys(obj).length ? XLSX.utils.json_to_sheet([obj]) : XLSX.utils.aoa_to_sheet([]);
    XLSX.utils.book_append_sheet(wb, ws, "Event");
  }
  const rsRows = Array.isArray(rs) ? rs.map(flat).filter((o) => Object.keys(o).length > 0) : [];
  if (rsRows.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rsRows), "Replies");
  return parseWorkbook(wb);
}

export function problemText(p: Problem): string {
  return p.message;
}
