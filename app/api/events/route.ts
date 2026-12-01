import { connection } from "next/server";
import { cors, fail, handleError, json } from "@/lib/http";
import { createLiveEvent, createSimulatedEvent, eventView, guestView, mailView, recordRejectedUpload } from "@/lib/service";
import { db } from "@/lib/db";
import { parseJsonInput, parseWorkbookBuffer, type ParseResult } from "@/lib/validate";

export const maxDuration = 300;
const MAX_BYTES = 4 * 1024 * 1024;

export const OPTIONS = cors;

/** GET /api/events — recent events (newest first). ?event_id=EV-01 filters by code. */
export async function GET(req: Request) {
  await connection();
  try {
    const code = new URL(req.url).searchParams.get("event_id");
    let q = db().from("bb_events").select("id,event_code,event_name,venue_capacity,status,first_email_at,closes_at,closed_at,created_at,settings,summary").order("created_at", { ascending: false }).limit(100);
    if (code) q = q.ilike("event_code", code);
    const { data, error } = await q;
    if (error) throw error;
    return json({
      ok: true,
      events: (data ?? []).map((e) => ({
        id: e.id,
        event_id: e.event_code,
        event_name: e.event_name,
        venue_capacity: e.venue_capacity,
        status: e.status,
        simulated: !!(e.settings as { simulated?: boolean })?.simulated,
        first_email_at: e.first_email_at,
        closes_at: e.closes_at,
        closed_at: e.closed_at,
        total_headcount: (e.summary as { total_headcount?: number } | null)?.total_headcount ?? null,
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

/**
 * POST /api/events — upload one event's guest list.
 * Body: multipart (any file field), raw .xlsx bytes, or JSON {event, guests, replies?}.
 * mode=live (default): emails every guest now, timer handles reminders and the close.
 * mode=simulate, or a "Replies" sheet in the workbook: runs the whole window instantly.
 */
export async function POST(req: Request) {
  await connection();
  try {
    const url = new URL(req.url);
    const ct = req.headers.get("content-type") ?? "";
    let parsed: ParseResult;
    let filename: string | null = url.searchParams.get("filename") ?? req.headers.get("x-filename");
    let mode = (url.searchParams.get("mode") ?? "").toLowerCase();

    if (ct.includes("application/json")) {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return fail(400, "bad_json", "The request body is not valid JSON.");
      }
      const b = body as Record<string, unknown>;
      if (!mode && typeof b?.mode === "string") mode = b.mode.toLowerCase();
      if (typeof b?.file_base64 === "string") {
        const bytes = Buffer.from(b.file_base64, "base64");
        if (bytes.byteLength > MAX_BYTES) return fail(413, "file_too_large", "The file is larger than 4 MB.");
        parsed = parseWorkbookBuffer(new Uint8Array(bytes), filename ?? (typeof b.filename === "string" ? b.filename : null));
      } else parsed = parseJsonInput(body);
      filename ??= "json-input";
    } else if (ct.includes("multipart/form-data")) {
      let form: FormData;
      try {
        form = await req.formData();
      } catch {
        return fail(400, "bad_form", "Could not read the uploaded form.");
      }
      const file = [...form.values()].find((v): v is File => typeof v !== "string");
      const m = form.get("mode");
      if (!mode && typeof m === "string") mode = m.toLowerCase();
      if (!file) return fail(400, "no_file", "No file was uploaded. Send the Excel file in a multipart field (e.g. \"file\").");
      if (file.size > MAX_BYTES) return fail(413, "file_too_large", "The file is larger than 4 MB.");
      filename ??= file.name || "upload.xlsx";
      parsed = parseWorkbookBuffer(new Uint8Array(await file.arrayBuffer()), filename);
    } else {
      const buf = await req.arrayBuffer();
      if (buf.byteLength > MAX_BYTES) return fail(413, "file_too_large", "The file is larger than 4 MB.");
      if (buf.byteLength === 0) return fail(400, "no_file", "No file was uploaded. Send the Excel file as multipart/form-data (field \"file\") or as the raw request body.");
      parsed = parseWorkbookBuffer(buf, filename);
    }

    if (!parsed.ok) {
      const notified = await recordRejectedUpload(parsed, filename);
      return fail(422, "invalid_input", "The guest list was rejected. Nothing was sent to guests.", {
        errors: parsed.errors,
        problems: parsed.errors.map((e) => e.message),
        warnings: parsed.warnings,
        host_notified: notified.host_emailed,
        host_email: parsed.hint.host_email,
        emails_sent_to_guests: 0,
      });
    }

    // A file that carries its own replies is a complete test case: always run it to the end.
    const simulate = mode === "simulate" || mode === "instant" || mode === "run" || parsed.replies.length > 0;
    if (simulate) {
      const r = await createSimulatedEvent(parsed, filename, parsed.replies);
      const s = r.state.event.summary!;
      return json({
        ok: true,
        mode: "simulated",
        message: "The whole RSVP window was run instantly on a virtual clock using the same rules as live mode.",
        event: eventView(r.state),
        final_headcount: { subject: s.subject, to: r.state.event.host_email, body: s.body, lines: s.lines, total_headcount: s.total_headcount, dietary: s.dietary, counts: s.counts },
        escalations: r.mails.filter((m) => m.kind === "escalation").map(mailView),
        guests: r.state.guests.map(guestView),
        replies: r.replies.map((x) => ({ guest_id: x.guest_id, text: x.raw_text, classification: x.classification, classifier: x.classifier, applied_as: x.applied_as, at: x.received_at })),
        unmatched_replies: r.unmatched,
        emails: r.mails.map(mailView),
        warnings: parsed.warnings,
      });
    }

    const r = await createLiveEvent(parsed, filename);
    return json(
      {
        ok: true,
        mode: "live",
        message: `Invitations sent to ${r.mails.length} guests. Reminders and the final headcount are sent automatically.`,
        event: eventView(r.state),
        guests: r.state.guests.map(guestView),
        emails_sent: r.mails.length,
        emails: r.mails.slice(0, 5).map(mailView),
        warnings: parsed.warnings,
        how_to_reply: `POST /api/reply with {"event_id":"${r.state.event.event_code}","guest_id":"${r.state.guests[0]?.guest_id}","text":"Yes, bringing my wife"}`,
      },
      201,
    );
  } catch (e) {
    return handleError(e);
  }
}
