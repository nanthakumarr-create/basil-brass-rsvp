// End-to-end test against a running deployment (real database, real AI, real timer logic).
// Usage: node scripts/e2e.mjs https://your-app.vercel.app     (default http://localhost:3000)
import fs from "node:fs";
import path from "node:path";

const BASE = (process.argv[2] || process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const SAMPLES = path.join(process.cwd(), "public", "samples");
let pass = 0;
let fail = 0;
const failures = [];

function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    failures.push(`${name} ${detail}`);
    console.log(`  ✗ ${name} ${detail}`);
  }
}
async function call(method, url, body, headers = {}) {
  const res = await fetch(BASE + url, { method, body, headers });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}
const post = (url, obj) => call("POST", url, JSON.stringify(obj), { "Content-Type": "application/json" });
async function upload(file, mode) {
  const fd = new FormData();
  fd.append("file", new Blob([fs.readFileSync(path.join(SAMPLES, file))]), file);
  if (mode) fd.append("mode", mode);
  return call("POST", "/api/events", fd);
}
const line = (body, id) => body.split("\n").find((l) => l.startsWith(id + " |"));

console.log(`\nBasil & Brass e2e against ${BASE}\n`);

console.log("Health");
{
  const r = await call("GET", "/api/health");
  check("health ok, database reachable", r.status === 200 && r.json?.ok, JSON.stringify(r.json));
  const home = await call("GET", "/");
  check("home page opens without login", home.status === 200 && home.text.includes("Basil"));
}

console.log("\nInvalid inputs (TEST 7-10 + extras): rejected, nothing sent to guests");
for (const [file, re] of [
  ["invalid-empty-guest-list.xlsx", /guest list is empty/i],
  ["invalid-missing-event-sheet.xlsx", /Missing sheet "Event"/],
  ["invalid-guest-without-email.xlsx", /G003.*no email/],
  ["invalid-no-host-email.xlsx", /no host_email/],
]) {
  const r = await upload(file);
  check(`${file} → 422 with clear message`, r.status === 422 && re.test(r.json?.problems?.join(" ") ?? ""), `${r.status} ${r.json?.problems?.[0]}`);
  check(`${file} → 0 guest emails`, r.json?.emails_sent_to_guests === 0);
}
{
  const r = await call("POST", "/api/events", "this is not an excel file", { "Content-Type": "application/octet-stream" });
  check("random bytes → 422, no crash", r.status === 422, String(r.status));
  const e = await call("POST", "/api/events", "", { "Content-Type": "application/octet-stream" });
  check("empty body → 400", e.status === 400, String(e.status));
  const j = await call("POST", "/api/events", "{not json", { "Content-Type": "application/json" });
  check("malformed JSON → 400", j.status === 400, String(j.status));
}

console.log("\nInstant run: every rule in one file");
let fullId = null;
{
  const r = await upload("full-scenario-with-replies.xlsx");
  const b = r.json?.final_headcount?.body ?? "";
  fullId = r.json?.event?.id;
  check("simulated run returns 200 + Final headcount", r.status === 200 && r.json?.mode === "simulated" && !!b, `${r.status} ${r.json?.message}`);
  check("subject is [EV-01] Final headcount", r.json?.final_headcount?.subject === "[EV-01] Final headcount", r.json?.final_headcount?.subject);
  // capacity 8: VIP G001 (2) → 6 left; G002 (2) → 4; G006 (3) → 1; G009 (1) → 0; G010 (2) waitlisted; G011 (1) waitlisted
  check("TEST 1 plus-ones: G002 | ATTENDING | 2", line(b, "G002") === "G002 | ATTENDING | 2", line(b, "G002"));
  check("VIP first: G001 | ATTENDING | 2 (replied late)", line(b, "G001") === "G001 | ATTENDING | 2", line(b, "G001"));
  check("G006 | ATTENDING | 3", line(b, "G006") === "G006 | ATTENDING | 3", line(b, "G006"));
  check("TEST 2 over capacity: G010 | WAITLISTED | 0", line(b, "G010") === "G010 | WAITLISTED | 0", line(b, "G010"));
  check("TEST 4 declined: G003 | DECLINED | 0", line(b, "G003") === "G003 | DECLINED | 0", line(b, "G003"));
  check("TEST 5 unclear twice: G005 | DECLINED | 0", line(b, "G005") === "G005 | DECLINED | 0", line(b, "G005"));
  check("TEST 6 stop: G007 | DECLINED | 0", line(b, "G007") === "G007 | DECLINED | 0", line(b, "G007"));
  check("TEST 3 VIP no reply: G004 | NO_REPLY | 0", line(b, "G004") === "G004 | NO_REPLY | 0", line(b, "G004"));
  check("total headcount never exceeds capacity (8)", r.json?.final_headcount?.total_headcount <= 8, String(r.json?.final_headcount?.total_headcount));
  check("Total headcount line present", /Total headcount: \d+/.test(b));
  check("dietary counts present", /Vegetarian: \d+/.test(b) && /Jain: \d+/.test(b), b.split("Dietary requirements:")[1]?.slice(0, 120));
  const esc = (r.json?.escalations ?? []).map((m) => m.subject).sort();
  check("ESCALATION for both silent VIPs", JSON.stringify(esc) === JSON.stringify(["[EV-01] ESCALATION [G004]", "[EV-01] ESCALATION [G008]"]), JSON.stringify(esc));
  const emails = r.json?.emails ?? [];
  const to = (id) => emails.filter((m) => m.guest_id === id).map((m) => m.kind);
  check("declined guest got only the invitation", JSON.stringify(to("G003")) === '["invite"]', JSON.stringify(to("G003")));
  check("stop guest got only the invitation", JSON.stringify(to("G007")) === '["invite"]', JSON.stringify(to("G007")));
  check("unclear guest got exactly one clarification", to("G005").filter((k) => k === "clarify").length === 1, JSON.stringify(to("G005")));
  check("silent guests got exactly 2 reminders", to("G012").filter((k) => k === "reminder").length === 2, JSON.stringify(to("G012")));
  check("waitlisted guests were told", to("G010").includes("waitlist") && to("G011").includes("waitlist"));
  check("every subject starts with [EV-01]", emails.every((m) => m.subject.startsWith("[EV-01]")));
  check("only guests and host are emailed", emails.every((m) => m.to.endsWith("@example.com")));
  check("exactly one Final headcount email", emails.filter((m) => m.kind === "final").length === 1);
}
{
  const rep = await call("GET", `/api/events/${fullId}/report?format=text`);
  check("report endpoint returns the email as text", rep.status === 200 && rep.text.includes("Final headcount") && rep.text.includes("G001 | ATTENDING | 2"));
}

console.log("\nLive flow: real replies through POST /api/reply, timer via the demo clock");
{
  const up = await upload("live-demo-dinner.xlsx", "live");
  const id = up.json?.event?.id;
  check("live upload → 201, 8 invitations", up.status === 201 && up.json?.emails_sent === 8, `${up.status} ${up.json?.message}`);
  const reply = (guest_id, text) => post("/api/reply", { event_id: id, guest_id, text });

  let r = await reply("G002", "Will bring my wife. She is vegetarian.");
  check("AI: 'will bring my wife' → attending, plus_ones 1", r.json?.ai?.classification?.status === "attending" && r.json?.ai?.classification?.plus_ones === 1, JSON.stringify(r.json?.ai));
  r = await reply("G003", "maybe, let me check");
  check("AI: 'maybe' → unclear, clarification sent", r.json?.applied_as === "unclear_clarification_sent" && r.json?.emails_triggered?.some((m) => m.kind === "clarify"), JSON.stringify(r.json?.applied_as));
  r = await reply("G003", "still not sure honestly");
  check("second unclear → counted not attending, no new email", r.json?.applied_as === "unclear_final_not_attending" && !r.json?.emails_triggered?.length, r.json?.applied_as);
  r = await post("/api/reply", { event_id: "EV-07", email: "rohan.deshpande@example.com", message: "Sorry, can't make it" });
  check("reply by event code + email + 'message' field → declined", r.json?.applied_as === "declined", JSON.stringify(r.json));
  r = await reply("G007", "please stop emailing me");
  check("AI: stop → opted out", r.json?.applied_as === "stop_contact", r.json?.applied_as);
  r = await reply("G005", "Count me in with 2 colleagues");
  check("G005 attending +2", r.json?.guest?.plus_ones === 2, JSON.stringify(r.json?.guest));

  let a = await post(`/api/events/${id}/advance`, { to: "next" });
  const rem1 = (a.json?.emails_sent ?? []).filter((m) => m.kind === "reminder").map((m) => m.guest_id).sort();
  check("reminder 1 only to guests with no reply (G001 G004 G008)", JSON.stringify(rem1) === '["G001","G004","G008"]', JSON.stringify(rem1));
  a = await post(`/api/events/${id}/advance`, { to: "next" });
  check("reminder 2 to the same three", (a.json?.emails_sent ?? []).filter((m) => m.kind === "reminder").length === 3);
  a = await post(`/api/events/${id}/advance`, { to: "close" });
  const kinds = (a.json?.emails_sent ?? []).map((m) => m.kind);
  check("close → no third reminder", !kinds.includes("reminder"), JSON.stringify(kinds));
  check("close → 3 escalations (VIPs G001, G004, G008 never replied)", kinds.filter((k) => k === "escalation").length === 3, JSON.stringify(kinds));
  check("close → exactly one Final headcount", kinds.filter((k) => k === "final").length === 1);

  const rep = await call("GET", `/api/events/${id}/report`);
  const b = rep.json?.body ?? "";
  check("report ready after close", rep.status === 200 && rep.json?.ready, String(rep.status));
  check("G002 | ATTENDING | 2", line(b, "G002") === "G002 | ATTENDING | 2", line(b, "G002"));
  check("G003 | DECLINED | 0 (unclear twice)", line(b, "G003") === "G003 | DECLINED | 0", line(b, "G003"));
  check("G006 | DECLINED | 0", line(b, "G006") === "G006 | DECLINED | 0", line(b, "G006"));
  check("G007 | DECLINED | 0 (stop)", line(b, "G007") === "G007 | DECLINED | 0", line(b, "G007"));
  check("G004 | NO_REPLY | 0 (VIP)", line(b, "G004") === "G004 | NO_REPLY | 0", line(b, "G004"));
  check("total = 5 (G002 2 + G005 3)", rep.json?.total_headcount === 5, String(rep.json?.total_headcount));
  check("dietary: Vegetarian 1", rep.json?.dietary?.Vegetarian === 1, JSON.stringify(rep.json?.dietary));

  r = await reply("G001", "Yes I'm coming!");
  check("reply after close is logged but not applied", r.json?.applied_as === "ignored_window_closed", r.json?.applied_as);
  const again = await post(`/api/events/${id}/advance`, { minutes: 30 });
  check("closing again sends nothing", (again.json?.emails_sent ?? []).length === 0);
  const ob = await call("GET", `/api/outbox?event=${id}&kind=final`);
  check("outbox has exactly 1 Final headcount for the event", ob.json?.count === 1, String(ob.json?.count));
}

console.log("\nOver capacity in live mode (JSON input)");
{
  const up = await post("/api/events", {
    event: { event_id: "EV-90", event_name: "JSON capacity test", venue_capacity: 3, host_email: "host@example.com", reminder_gap_minutes: 5, rsvp_window_minutes: 20 },
    guests: [
      { guest_id: "A1", name: "A", email: "a1@example.com", vip: "No" },
      { guest_id: "A2", name: "B", email: "a2@example.com", vip: "No" },
      { guest_id: "A3", name: "C", email: "a3@example.com", vip: "Yes" },
    ],
  });
  const id = up.json?.event?.id;
  check("JSON upload accepted", up.status === 201, `${up.status} ${up.json?.message}`);
  await post("/api/reply", { event_id: id, guest_id: "A1", text: "Yes, bringing my wife" });
  await post("/api/reply", { event_id: id, guest_id: "A2", text: "Yes, just me" });
  await post("/api/reply", { event_id: id, guest_id: "A3", text: "Yes with my husband" });
  await post(`/api/events/${id}/advance`, { to: "close" });
  const rep = await call("GET", `/api/events/${id}/report`);
  const b = rep.json?.body ?? "";
  check("VIP A3 seated first though they replied last", line(b, "A3") === "A3 | ATTENDING | 2", line(b, "A3"));
  check("A1 (party of 2) waitlisted", line(b, "A1") === "A1 | WAITLISTED | 0", line(b, "A1"));
  check("A2 (party of 1) takes the last seat", line(b, "A2") === "A2 | ATTENDING | 1", line(b, "A2"));
  check("headcount 3 = capacity", rep.json?.total_headcount === 3);
}

console.log("\nReply endpoint errors never crash");
{
  let r = await post("/api/reply", { event_id: "EV-07", guest_id: "G001" });
  check("missing text → 400", r.status === 400, String(r.status));
  r = await post("/api/reply", { event_id: "EV-NOPE", guest_id: "G001", text: "yes" });
  check("unknown event → 404", r.status === 404, String(r.status));
  r = await post("/api/reply", { event_id: "EV-07", guest_id: "G999", text: "yes" });
  check("unknown guest → 404", r.status === 404, String(r.status));
  r = await call("POST", "/api/reply", "garbage{", { "Content-Type": "application/json" });
  check("garbage body → 400", r.status === 400, String(r.status));
  r = await call("GET", "/api/events/EV-DOES-NOT-EXIST");
  check("unknown event page API → 404", r.status === 404, String(r.status));
  r = await call("GET", "/events/00000000-0000-0000-0000-000000000000");
  check("unknown event page → friendly not-found page, not a crash", r.text.includes("find that"), String(r.status));
  r = await call("GET", "/api/tick");
  check("tick endpoint ok", r.status === 200 && r.json?.ok);
}

console.log("\nRobustness: reused event codes, endpoint aliases, odd inputs");
{
  const mk = (cap) => post("/api/events", { event: { event_id: "EV-DUP", event_name: "Dup", venue_capacity: cap, host_email: "host@example.com", reminder_gap_minutes: 5, rsvp_window_minutes: 20 }, guests: [{ guest_id: "D1", name: "D", email: "d1@example.com", vip: "No" }] });
  const a = await mk(5);
  const b = await mk(7);
  const ev = await call("GET", "/api/events/EV-DUP");
  check("reused code resolves to the NEWEST upload", ev.json?.event?.id === b.json?.event?.id && a.json?.event?.id !== b.json?.event?.id, String(ev.json?.event?.venue_capacity));
  await post("/api/events/EV-DUP/advance", { to: "close" });
  const rep = await call("GET", "/api/events/EV-DUP/report");
  check("report by reused code is the one just closed", rep.status === 200 && rep.json?.ready, String(rep.status));
  const fd = new FormData();
  fd.append("file", new Blob([fs.readFileSync(path.join(SAMPLES, "invalid-no-host-email.xlsx"))]), "x.xlsx");
  const root = await call("POST", "/", fd);
  check("POST / (alias) reaches the upload handler", root.status === 422 && root.json?.error === "invalid_input", String(root.status));
  const rs = await post("/api/rsvp", { event_id: "EV-DUP", guest_id: "D1", reply: "yes" });
  check("POST /api/rsvp (alias) reaches the reply handler", rs.status === 200 && rs.json?.applied_as === "ignored_window_closed", `${rs.status} ${rs.json?.applied_as}`);
  const idx = await call("GET", "/api");
  check("GET /api lists endpoints", idx.status === 200 && !!idx.json?.endpoints?.upload);
  const big = await post("/api/events", { event: { event_id: "EV-BIG", venue_capacity: 3000000000, host_email: "host@example.com", reminder_gap_minutes: 5, rsvp_window_minutes: 20 }, guests: [{ guest_id: "B1", email: "b1@example.com", vip: "No" }] });
  check("absurd capacity → 422, not 500", big.status === 422, String(big.status));
  const nul = await post("/api/events", { event: { event_id: "EV-NUL", venue_capacity: 2, host_email: "host@example.com", reminder_gap_minutes: 5, rsvp_window_minutes: 20 }, guests: [null] });
  check("null guest rows → 422 empty list, not 500", nul.status === 422, String(nul.status));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("\nFailures:\n" + failures.map((f) => " - " + f).join("\n"));
  process.exit(1);
}
