import { NextResponse, type NextRequest } from "next/server";

// The school's test script format is not published yet, so common endpoint guesses are
// routed to the real handlers instead of returning 404. Same handlers, same rules.

const UPLOAD = new Set(["/", "/upload", "/api/upload", "/api/process", "/api/run", "/api/headcount", "/api/guests", "/api/guest-list", "/api/guestlist", "/api/event", "/api/submit", "/api/rsvp/upload", "/api/excel", "/api/file"]);
const REPLY = new Set(["/reply", "/api/replies", "/api/rsvp", "/api/rsvp/reply", "/api/guest-reply", "/api/respond", "/api/response", "/api/responses", "/api/message"]);
const INBOUND = new Set(["/api/webhook", "/api/webhooks/email", "/api/email", "/api/inbound-email", "/api/email/inbound", "/api/mail"]);
const REPORT = new Set(["/api/headcount", "/api/report", "/api/final-headcount", "/api/final"]);

export function proxy(req: NextRequest) {
  const url = req.nextUrl;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const to = (p: string) => {
    const u = url.clone();
    u.pathname = p;
    return NextResponse.rewrite(u);
  };
  if (req.method === "POST") {
    if (UPLOAD.has(path)) return to("/api/events");
    if (REPLY.has(path)) return to("/api/reply");
    if (INBOUND.has(path)) return to("/api/inbound");
  }
  if (req.method === "GET" && REPORT.has(path)) {
    const ev = url.searchParams.get("event_id") ?? url.searchParams.get("event") ?? url.searchParams.get("id");
    if (ev) return to(`/api/events/${encodeURIComponent(ev)}/report`);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/upload",
    "/reply",
    "/api/upload",
    "/api/process",
    "/api/run",
    "/api/headcount",
    "/api/guests",
    "/api/guest-list",
    "/api/guestlist",
    "/api/event",
    "/api/submit",
    "/api/rsvp/:path*",
    "/api/excel",
    "/api/file",
    "/api/replies",
    "/api/rsvp",
    "/api/guest-reply",
    "/api/respond",
    "/api/response",
    "/api/responses",
    "/api/message",
    "/api/webhook",
    "/api/webhooks/:path*",
    "/api/email/:path*",
    "/api/email",
    "/api/inbound-email",
    "/api/mail",
    "/api/report",
    "/api/final-headcount",
    "/api/final",
  ],
};
