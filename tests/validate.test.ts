import { describe, expect, it } from "vitest";
import { normaliseDietary } from "../lib/dietary";
import { cleanReplyText, ruleClassify, sanitize } from "../lib/classify";
import { parseJsonInput, parseWorkbookBuffer } from "../lib/validate";
import { EVENT_HEADER, GUEST_HEADER, workbook } from "./helpers";

const EVENT_ROW = ["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45];
const GUEST = ["G001", "Neha Joshi", "neha.joshi@example.com", "Yes"];

describe("valid template", () => {
  it("parses the school template layout", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST], Event: [EVENT_HEADER, EVENT_ROW] }));
    expect(r.ok).toBe(true);
    expect(r.event).toMatchObject({ event_code: "EV-01", venue_capacity: 60, host_email: "host@example.com", reminder_gap_minutes: 15, rsvp_window_minutes: 45 });
    expect(r.guests).toEqual([{ row_no: 2, guest_id: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true }]);
  });
  it("tolerates case, spacing, header aliases, numbers as text and a key/value Event sheet", () => {
    const r = parseWorkbookBuffer(
      workbook({
        " guests ": [["Guest ID", "Name", "E-mail", "VIP"], [], ["g1", "A", " A@Example.com ", "y"], ["g2", "B", "b@example.com", "no"]],
        EVENT: [["event_id", "EV-09"], ["venue capacity", "40"], ["host email", "h@example.com"], ["reminder_gap_minutes", "5"], ["rsvp_window_minutes", "20"]],
      }),
    );
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.guests.map((g) => [g.guest_id, g.email, g.vip])).toEqual([["g1", "a@example.com", true], ["g2", "b@example.com", false]]);
    expect(r.event!.venue_capacity).toBe(40);
  });
  it("reads an optional Replies sheet", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST], Event: [EVENT_HEADER, EVENT_ROW], Replies: [["guest_id", "reply", "minute"], ["G001", "Yes, with my wife", 3]] }));
    expect(r.replies).toEqual([{ guest_id: "G001", email: null, text: "Yes, with my wife", minute: 3, row_no: 2 }]);
  });
});

describe("TEST 7 — empty guest list", () => {
  it("headers only", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER], Event: [EVENT_HEADER, EVENT_ROW] }));
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.message).join(" ")).toMatch(/guest list is empty/i);
    expect(r.hint.host_email).toBe("host@example.com");
  });
  it("completely blank sheet", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [], Event: [EVENT_HEADER, EVENT_ROW] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0].message).toMatch(/empty/i);
  });
});

describe("TEST 8 — missing sheet", () => {
  it("no Event sheet", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0].message).toMatch(/Missing sheet "Event"/);
  });
  it("no Guests sheet", () => {
    const r = parseWorkbookBuffer(workbook({ Event: [EVENT_HEADER, EVENT_ROW] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0].message).toMatch(/Missing sheet "Guests"/);
    expect(r.hint.host_email).toBe("host@example.com");
  });
});

describe("TEST 9 — guest with no email", () => {
  it("rejects the whole file and names the guest and row", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST, ["G002", "Ravi", "", "No"]], Event: [EVENT_HEADER, EVENT_ROW] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatchObject({ row: 3, field: "email" });
    expect(r.errors[0].message).toMatch(/G002.*no email/);
  });
  it("invalid email, duplicate id, duplicate email, bad VIP value", () => {
    const r = parseWorkbookBuffer(
      workbook({
        Guests: [GUEST_HEADER, GUEST, ["G002", "x", "not-an-email", "No"], ["G001", "y", "y@example.com", "No"], ["G004", "z", "neha.joshi@example.com", "No"], ["G005", "w", "w@example.com", "sometimes"]],
        Event: [EVENT_HEADER, EVENT_ROW],
      }),
    );
    const msgs = r.errors.map((e) => e.message).join("\n");
    expect(msgs).toMatch(/invalid email/);
    expect(msgs).toMatch(/G001 appears twice/);
    expect(msgs).toMatch(/used by two guests/);
    expect(msgs).toMatch(/vip "sometimes"/);
  });
});

describe("TEST 10 — event with no host email", () => {
  it("rejects, and has no host to email", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST], Event: [EVENT_HEADER, ["EV-01", "Dinner", 60, "", 15, 45]] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0].message).toMatch(/no host_email/);
    expect(r.hint.host_email).toBeNull();
  });
  it("other bad event values", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST], Event: [EVENT_HEADER, ["", "Dinner", "sixty", "host@", -5, 0]] }));
    const fields = r.errors.map((e) => e.field);
    expect(fields).toEqual(expect.arrayContaining(["event_id", "host_email", "venue_capacity", "reminder_gap_minutes", "rsvp_window_minutes"]));
  });
});

describe("unreadable files", () => {
  it("empty file", () => {
    expect(parseWorkbookBuffer(new Uint8Array()).errors[0].message).toMatch(/empty/);
  });
  it("random bytes don't crash", () => {
    const r = parseWorkbookBuffer(new TextEncoder().encode("hello, this is not excel"));
    expect(r.ok).toBe(false);
  });
});

describe("JSON input", () => {
  it("same rules as Excel", () => {
    const ok = parseJsonInput({ event: { event_id: "EV-02", venue_capacity: 10, host_email: "h@example.com", reminder_gap_minutes: 1, rsvp_window_minutes: 3 }, guests: [{ guest_id: "G1", name: "A", email: "a@example.com", vip: "No" }] });
    expect(ok.ok).toBe(true);
    const bad = parseJsonInput({ event: { event_id: "EV-02" }, guests: [] });
    expect(bad.ok).toBe(false);
  });
});

describe("AI output is checked by code", () => {
  it("garbage becomes unclear", () => {
    expect(sanitize({ status: "yes!!", plus_ones: "lots" })).toEqual({ status: "unclear", plus_ones: 0, dietary: [], confidence: 0 });
  });
  it("absurd plus-ones become unclear (prompt-injection guard)", () => {
    expect(sanitize({ status: "attending", plus_ones: 500, dietary: [], confidence: 1 }).status).toBe("unclear");
  });
  it("declined never carries plus-ones or dietary", () => {
    expect(sanitize({ status: "declined", plus_ones: 2, dietary: ["vegan"], confidence: 0.9 })).toEqual({ status: "declined", plus_ones: 0, dietary: [], confidence: 0.9 });
  });
  it("dietary labels are normalised", () => {
    expect(normaliseDietary(["veg", "Vegetarian", "jain food", "no gluten", "none", "peanut allergy", "eggless"])).toEqual(["Vegetarian", "Vegetarian", "Jain", "Gluten-free", "Nut allergy", "Egg-free"]);
  });
  it("quoted email history is stripped", () => {
    expect(cleanReplyText("Yes, 2 of us\n\nOn Mon, 30 Nov, Basil wrote:\n> are you coming?")).toBe("Yes, 2 of us");
  });
  it("fallback rules are cautious", () => {
    expect(ruleClassify("maybe, let me check").status).toBe("unclear");
    expect(ruleClassify("Please stop emailing me").status).toBe("stop_contact");
    expect(ruleClassify("Sorry, can't make it").status).toBe("declined");
    expect(ruleClassify("Yes, will bring my wife").plus_ones).toBe(1);
  });
});

describe("the official school template file", () => {
  it("parses with no errors", async () => {
    const fs = await import("node:fs");
    const buf = fs.readFileSync(new URL("./fixtures/BasilBrass_Input_Template.xlsx", import.meta.url));
    const r = parseWorkbookBuffer(new Uint8Array(buf), "BasilBrass_Input_Template.xlsx");
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.event).toEqual({ event_code: "EV-01", event_name: "Annual Client Dinner", venue_capacity: 60, host_email: "host@example.com", reminder_gap_minutes: 15, rsvp_window_minutes: 45 });
    expect(r.guests).toEqual([{ row_no: 2, guest_id: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true }]);
  });
});

describe("Review fixes (validation)", () => {
  it("Event sheet with a title row above the header is accepted", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [["Guest list"], GUEST_HEADER, GUEST], Event: [["Event details"], [], EVENT_HEADER, EVENT_ROW] }));
    expect(r.errors).toEqual([]);
    expect(r.event?.event_code).toBe("EV-01");
  });
  it("absurd capacity is rejected, not a crash", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST], Event: [EVENT_HEADER, ["EV-01", "D", 3000000000, "h@example.com", 15, 45]] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0].field).toBe("venue_capacity");
  });
  it("event_id with / or [ ] is rejected", () => {
    const r = parseWorkbookBuffer(workbook({ Guests: [GUEST_HEADER, GUEST], Event: [EVENT_HEADER, ["EV/[01]", "D", 10, "h@example.com", 15, 45]] }));
    expect(r.errors[0].field).toBe("event_id");
  });
  it("JSON with null guest rows and nested values doesn't crash", () => {
    const r = parseJsonInput({ event: { event_id: "EV-3", venue_capacity: 5, host_email: "h@example.com", reminder_gap_minutes: 1, rsvp_window_minutes: 3 }, guests: [null, { guest_id: "G1", name: { first: "A" }, email: "a@example.com", vip: "No" }, 7] });
    expect(r.ok).toBe(true);
    expect(r.guests).toHaveLength(1);
    const allNull = parseJsonInput({ event: null, guests: [null] });
    expect(allNull.ok).toBe(false);
  });
});
