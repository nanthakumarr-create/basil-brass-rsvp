import { describe, expect, it } from "vitest";
import { applyReply, start, tick } from "../lib/engine";
import { newState, runSimulation } from "../lib/simulate";
import type { EventSettings } from "../lib/types";
import type { ParsedEvent, ParsedGuest, ParsedReply } from "../lib/validate";
import { SETTINGS, stub } from "./helpers";

const T0 = Date.parse("2026-11-30T10:00:00Z");
const MIN = 60_000;

function ev(over: Partial<ParsedEvent> = {}): ParsedEvent {
  return { event_code: "EV-01", event_name: "Annual Client Dinner", venue_capacity: 60, host_email: "host@example.com", reminder_gap_minutes: 15, rsvp_window_minutes: 45, ...over };
}
function guests(...spec: [string, boolean][]): ParsedGuest[] {
  return spec.map(([id, vip], i) => ({ row_no: i + 2, guest_id: id, name: `Guest ${id}`, email: `${id.toLowerCase()}@example.com`, vip }));
}
const reply = (guest_id: string, text: string, minute: number | null = null): ParsedReply => ({ guest_id, email: null, text, minute, row_no: 0 });

async function run(e: ParsedEvent, g: ParsedGuest[], replies: ParsedReply[], answers: Parameters<typeof stub>[0], settings: EventSettings = SETTINGS) {
  const s = newState(e, g, settings, T0);
  return runSimulation(s, replies, stub(answers));
}
const line = (r: Awaited<ReturnType<typeof run>>, id: string) => r.state.event.summary!.body.split("\n").find((l) => l.startsWith(`${id} |`));
const mailsTo = (r: Awaited<ReturnType<typeof run>>, id: string) => r.mails.filter((m) => m.guest_id === id);
const finals = (r: Awaited<ReturnType<typeof run>>) => r.mails.filter((m) => m.kind === "final");

describe("TEST 1 — plus-ones take seats", () => {
  it("guest bringing wife = ATTENDING | 2, total includes the plus-one", async () => {
    const r = await run(ev(), guests(["G001", false], ["G002", false]), [reply("G001", "Will bring my wife"), reply("G002", "Yes, just me, vegetarian")], {
      "Will bring my wife": { status: "attending", plus_ones: 1 },
      "Yes, just me, vegetarian": { status: "attending", plus_ones: 0, dietary: ["Vegetarian"] },
    });
    expect(line(r, "G001")).toBe("G001 | ATTENDING | 2");
    expect(line(r, "G002")).toBe("G002 | ATTENDING | 1");
    expect(r.state.event.summary!.total_headcount).toBe(3);
    expect(r.state.event.summary!.body).toContain("Total headcount: 3");
    expect(r.state.event.summary!.body).toContain("Vegetarian: 1");
  });
});

describe("TEST 2 — over capacity: VIP first, then reply order, waitlist told", () => {
  it("allocates VIP first, never splits a party, waitlists the rest and emails them", async () => {
    // capacity 5. Reply order: G001 (party 3), G002 (party 2), G003 VIP (party 2, replies last), G004 (party 1)
    const r = await run(
      ev({ venue_capacity: 5 }),
      guests(["G001", false], ["G002", false], ["G003", true], ["G004", false]),
      [reply("G001", "yes +2", 1), reply("G002", "yes +1", 2), reply("G003", "vip yes +1", 3), reply("G004", "yes alone", 4)],
      {
        "yes +2": { status: "attending", plus_ones: 2 },
        "yes +1": { status: "attending", plus_ones: 1 },
        "vip yes +1": { status: "attending", plus_ones: 1 },
        "yes alone": { status: "attending", plus_ones: 0 },
      },
    );
    // VIP G003 takes 2 → 3 left; G001 (3) fits → 0 left; G002 (2) waitlisted; G004 (1) waitlisted
    expect(line(r, "G003")).toBe("G003 | ATTENDING | 2");
    expect(line(r, "G001")).toBe("G001 | ATTENDING | 3");
    expect(line(r, "G002")).toBe("G002 | WAITLISTED | 0");
    expect(line(r, "G004")).toBe("G004 | WAITLISTED | 0");
    expect(r.state.event.summary!.total_headcount).toBe(5);
    expect(r.state.event.summary!.total_headcount).toBeLessThanOrEqual(5);
    for (const id of ["G002", "G004"]) {
      const w = mailsTo(r, id).filter((m) => m.kind === "waitlist");
      expect(w).toHaveLength(1);
      expect(w[0].subject).toBe("[EV-01] You're on the waitlist for Annual Client Dinner");
      expect(w[0].body).toContain("WAITLIST");
    }
  });

  it("a smaller party later in the queue can still take the last seat", async () => {
    const r = await run(ev({ venue_capacity: 3 }), guests(["G001", false], ["G002", false], ["G003", false]), [reply("G001", "a", 1), reply("G002", "b", 2), reply("G003", "c", 3)], {
      a: { status: "attending", plus_ones: 1 },
      b: { status: "attending", plus_ones: 2 },
      c: { status: "attending", plus_ones: 0 },
    });
    expect(line(r, "G001")).toBe("G001 | ATTENDING | 2");
    expect(line(r, "G002")).toBe("G002 | WAITLISTED | 0");
    expect(line(r, "G003")).toBe("G003 | ATTENDING | 1");
  });
});

describe("TEST 3 — VIP with no reply", () => {
  it("is NO_REPLY, not counted, gets 2 reminders, host gets ESCALATION [G004] before Final headcount", async () => {
    const r = await run(ev(), guests(["G001", false], ["G004", true]), [reply("G001", "yes")], { yes: { status: "attending" } });
    expect(line(r, "G004")).toBe("G004 | NO_REPLY | 0");
    expect(r.state.event.summary!.total_headcount).toBe(1);
    const esc = r.mails.filter((m) => m.kind === "escalation");
    expect(esc).toHaveLength(1);
    expect(esc[0].subject).toBe("[EV-01] ESCALATION [G004]");
    expect(esc[0].to_email).toBe("host@example.com");
    const iEsc = r.mails.indexOf(esc[0]);
    const iFinal = r.mails.indexOf(finals(r)[0]);
    expect(iEsc).toBeLessThan(iFinal);
    expect(mailsTo(r, "G004").filter((m) => m.kind === "reminder")).toHaveLength(2);
  });

  it("a non-VIP with no reply is NO_REPLY with no escalation", async () => {
    const r = await run(ev(), guests(["G001", false]), [], {});
    expect(line(r, "G001")).toBe("G001 | NO_REPLY | 0");
    expect(r.mails.filter((m) => m.kind === "escalation")).toHaveLength(0);
  });
});

describe("TEST 4 — declined guest is never emailed again", () => {
  it("only the invitation, no reminders, DECLINED | 0", async () => {
    const r = await run(ev(), guests(["G002", false]), [reply("G002", "Sorry, can't make it", 1)], { "Sorry, can't make it": { status: "declined" } });
    expect(line(r, "G002")).toBe("G002 | DECLINED | 0");
    expect(mailsTo(r, "G002").map((m) => m.kind)).toEqual(["invite"]);
  });

  it("an unclear message after declining does not trigger a clarification email", () => {
    let s = start(newState(ev(), guests(["G002", false]), SETTINGS, T0), T0).state;
    const id = s.guests[0].id;
    s = applyReply(s, id, { status: "declined", plus_ones: 0, dietary: [], confidence: 0.9 }, T0 + MIN, { channel: "t", raw_text: "no", classifier: "stub" }).state;
    const r = applyReply(s, id, { status: "unclear", plus_ones: 0, dietary: [], confidence: 0.4 }, T0 + 2 * MIN, { channel: "t", raw_text: "hmm", classifier: "stub" });
    expect(r.mails).toHaveLength(0);
    expect(r.state.guests[0].rsvp).toBe("declined");
  });
});

describe("TEST 5 — unclear reply twice", () => {
  it("exactly one clarification, then counted as not attending", async () => {
    const r = await run(ev(), guests(["G003", false]), [reply("G003", "maybe, let me check", 2), reply("G003", "still not sure", 10)], {
      "maybe, let me check": { status: "unclear", confidence: 0.5 },
      "still not sure": { status: "unclear", confidence: 0.5 },
    });
    expect(mailsTo(r, "G003").filter((m) => m.kind === "clarify")).toHaveLength(1);
    expect(mailsTo(r, "G003").filter((m) => m.kind === "reminder")).toHaveLength(0);
    expect(line(r, "G003")).toBe("G003 | DECLINED | 0");
    expect(r.state.guests[0].rsvp).toBe("unclear_final");
  });

  it("unclear then a clear yes = attending, queued by the time of the clear yes", async () => {
    const r = await run(ev(), guests(["G003", false]), [reply("G003", "maybe", 2), reply("G003", "yes with 1 friend", 5)], {
      maybe: { status: "unclear", confidence: 0.4 },
      "yes with 1 friend": { status: "attending", plus_ones: 1 },
    });
    expect(line(r, "G003")).toBe("G003 | ATTENDING | 2");
    expect(r.state.guests[0].replied_at).toBe(new Date(T0 + 5 * MIN).toISOString());
  });

  it("unclear and no answer to the clarification = not attending", async () => {
    const r = await run(ev(), guests(["G003", false]), [reply("G003", "maybe", 2)], { maybe: { status: "unclear" } });
    expect(line(r, "G003")).toBe("G003 | DECLINED | 0");
  });

  it("a low-confidence 'yes' is treated as unclear", async () => {
    const r = await run(ev(), guests(["G003", false]), [reply("G003", "yeah probably", 2)], { "yeah probably": { status: "attending", confidence: 0.3 } });
    expect(mailsTo(r, "G003").filter((m) => m.kind === "clarify")).toHaveLength(1);
  });
});

describe("TEST 6 — stop-contact reply", () => {
  it("no further emails of any kind, counted DECLINED", async () => {
    const r = await run(ev({ venue_capacity: 1 }), guests(["G005", false]), [reply("G005", "Please stop emailing me", 1)], { "Please stop emailing me": { status: "stop_contact" } });
    expect(mailsTo(r, "G005").map((m) => m.kind)).toEqual(["invite"]);
    expect(line(r, "G005")).toBe("G005 | DECLINED | 0");
    expect(r.state.guests[0].opted_out).toBe(true);
  });
  it("an attending guest who then asks to stop keeps the seat but gets nothing more", async () => {
    const r = await run(ev(), guests(["G005", false]), [reply("G005", "yes", 1), reply("G005", "stop", 2)], { yes: { status: "attending" }, stop: { status: "stop_contact" } });
    expect(line(r, "G005")).toBe("G005 | ATTENDING | 1");
    expect(mailsTo(r, "G005").map((m) => m.kind)).toEqual(["invite"]);
  });
});

describe("Reminders and timing", () => {
  it("at most 2 reminders, spaced by the gap, never after the window closes", () => {
    let s = start(newState(ev({ reminder_gap_minutes: 10, rsvp_window_minutes: 100 }), guests(["G001", false]), SETTINGS, T0), T0).state;
    const sent: number[] = [];
    for (let m = 1; m <= 99; m++) {
      const r = tick(s, T0 + m * MIN);
      s = r.state;
      if (r.mails.some((x) => x.kind === "reminder")) sent.push(m);
    }
    expect(sent).toEqual([10, 20]);
  });
  it("no reminder if the gap is not shorter than the window", async () => {
    const r = await run(ev({ reminder_gap_minutes: 60, rsvp_window_minutes: 45 }), guests(["G001", false]), [], {});
    expect(r.mails.filter((m) => m.kind === "reminder")).toHaveLength(0);
  });
  it("a late timer still keeps a full gap between reminders", () => {
    let s = start(newState(ev({ reminder_gap_minutes: 10, rsvp_window_minutes: 100 }), guests(["G001", false]), SETTINGS, T0), T0).state;
    s = tick(s, T0 + 25 * MIN).state; // timer was down; first reminder sent at 25
    expect(s.guests[0].reminders_sent).toBe(1);
    expect(tick(s, T0 + 30 * MIN).mails).toHaveLength(0);
    expect(tick(s, T0 + 35 * MIN).mails.filter((m) => m.kind === "reminder")).toHaveLength(1);
  });
  it("a late timer that wakes up after the close sends no reminder, only the close", () => {
    // Found on production: reminder due 1 min before close, next timer tick came after close.
    let s = start(newState(ev({ reminder_gap_minutes: 10, rsvp_window_minutes: 25 }), guests(["G001", true]), SETTINGS, T0), T0).state;
    s = tick(s, T0 + 10 * MIN).state; // reminder 1
    const r = tick(s, T0 + 26 * MIN); // reminder 2 was due at 20 (< 25), but we're past close
    expect(r.mails.map((m) => m.kind)).toEqual(["escalation", "final"]);
    expect(r.state.guests[0].reminders_sent).toBe(1);
  });
  it("reply after the window closed is logged but ignored", async () => {
    const r = await run(ev(), guests(["G001", false]), [reply("G001", "yes", 50)], { yes: { status: "attending" } });
    expect(line(r, "G001")).toBe("G001 | NO_REPLY | 0");
    expect(r.replies[0].applied_as).toBe("ignored_window_closed");
  });
  it("closing twice never sends a second Final headcount", async () => {
    const r = await run(ev(), guests(["G001", false]), [], {});
    const again = tick(r.state, T0 + 999 * MIN);
    expect(again.mails).toHaveLength(0);
    expect(finals(r)).toHaveLength(1);
  });
});

describe("Final headcount email format", () => {
  it("one line per guest in input order, exact pipe format, totals and dietary below", async () => {
    const r = await run(ev({ venue_capacity: 3 }), guests(["G001", false], ["G002", false], ["G003", false], ["G004", true]), [reply("G001", "a", 1), reply("G002", "b", 2), reply("G003", "c", 3)], {
      a: { status: "attending", plus_ones: 1, dietary: ["Vegetarian", "Jain"] },
      b: { status: "declined" },
      c: { status: "attending", plus_ones: 1, dietary: ["Vegan"] },
    });
    const f = finals(r)[0];
    expect(f.subject).toBe("[EV-01] Final headcount");
    expect(f.to_email).toBe("host@example.com");
    const lines = f.body.split("\n");
    expect(lines.slice(0, 4)).toEqual(["G001 | ATTENDING | 2", "G002 | DECLINED | 0", "G003 | WAITLISTED | 0", "G004 | NO_REPLY | 0"]);
    expect(f.body).toContain("Total headcount: 2");
    expect(f.body).toContain("Jain: 1");
    expect(f.body).toContain("Vegetarian: 1");
    expect(f.body).not.toContain("Vegan: 1"); // waitlisted guests aren't fed
  });
  it("exact subject mode gives 'Final headcount' and 'ESCALATION [G004]' exactly", async () => {
    const r = await run(ev(), guests(["G004", true]), [], {}, { ...SETTINGS, subject_mode: "exact" });
    expect(finals(r)[0].subject).toBe("Final headcount");
    expect(r.mails.find((m) => m.kind === "escalation")!.subject).toBe("ESCALATION [G004]");
  });
  it("count_meaning=plus_ones prints plus-ones, total still counts everyone", async () => {
    const r = await run(ev(), guests(["G001", false]), [reply("G001", "a", 1)], { a: { status: "attending", plus_ones: 2 } }, { ...SETTINGS, count_meaning: "plus_ones" });
    expect(line(r, "G001")).toBe("G001 | ATTENDING | 2");
    expect(r.state.event.summary!.total_headcount).toBe(3);
  });
  it("every guest email subject starts with the event id", async () => {
    const r = await run(ev(), guests(["G001", false], ["G002", true], ["G003", false]), [reply("G003", "m", 1)], { m: { status: "unclear" } });
    for (const m of r.mails) expect(m.subject.startsWith("[EV-01]")).toBe(true);
  });
  it("the system never emails anyone except guests and the host", async () => {
    const r = await run(ev({ venue_capacity: 1 }), guests(["G001", false], ["G002", true]), [reply("G001", "a", 1)], { a: { status: "attending", plus_ones: 3 } });
    const allowed = new Set(["host@example.com", "g001@example.com", "g002@example.com"]);
    for (const m of r.mails) expect(allowed.has(m.to_email)).toBe(true);
  });
});

describe("Review fixes", () => {
  it("a confirmed guest who sends a vague follow-up keeps the seat, no email", async () => {
    const r = await run(ev(), guests(["G003", false]), [reply("G003", "Yes, coming with my wife", 1), reply("G003", "What's the dress code?", 5)], {
      "Yes, coming with my wife": { status: "attending", plus_ones: 1 },
      "What's the dress code?": { status: "unclear", confidence: 0.9 },
    });
    expect(line(r, "G003")).toBe("G003 | ATTENDING | 2");
    expect(mailsTo(r, "G003").map((m) => m.kind)).toEqual(["invite"]);
  });
  it("a confirmed guest who clearly cancels is declined", async () => {
    const r = await run(ev(), guests(["G003", false]), [reply("G003", "yes", 1), reply("G003", "sorry, can't come after all", 5)], {
      yes: { status: "attending" },
      "sorry, can't come after all": { status: "declined" },
    });
    expect(line(r, "G003")).toBe("G003 | DECLINED | 0");
  });
});
