import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../lib/db", () => ({ db: () => ({}) }));

const { isTestAddress } = await import("../lib/config");
const { route } = await import("../lib/mailer");

const OWNER = "owner@school.edu";

describe("isTestAddress", () => {
  it.each(["a@example.com", "b@example.org", "c@sub.example.net", "d@guests.test", "e@x.invalid", "f@localhost", "g@test.com", "noat"])("%s is a test address", (e) => {
    expect(isTestAddress(e)).toBe(true);
  });
  it.each(["priya@gmail.com", "ravi@company.co.in", "host@basilbrass.events", "me@myexample.com"])("%s is real", (e) => {
    expect(isTestAddress(e)).toBe(false);
  });
});

describe("route (smart mode)", () => {
  it("real guest gets the real email", () => {
    expect(route("invite", "priya@gmail.com", "smart", OWNER)).toEqual({ target: "priya@gmail.com", redirected: false });
  });
  it("real host gets the final headcount", () => {
    expect(route("final", "host@company.com", "smart", OWNER)).toEqual({ target: "host@company.com", redirected: false });
  });
  it("test guest is redirected to the owner", () => {
    expect(route("reminder", "g1@example.com", "smart", OWNER)).toEqual({ target: OWNER, redirected: true });
  });
  it("test address with no owner configured is only logged", () => {
    expect(route("invite", "g1@example.com", "smart", "")).toBeNull();
  });
});

describe("route (other modes)", () => {
  it("outbox never sends", () => expect(route("final", "priya@gmail.com", "outbox", OWNER)).toBeNull());
  it("live sends to anyone", () => expect(route("invite", "g1@example.com", "live", OWNER)).toEqual({ target: "g1@example.com", redirected: false }));
  it("redirect sends host mail to owner only", () => {
    expect(route("final", "host@company.com", "redirect", OWNER)).toEqual({ target: OWNER, redirected: true });
    expect(route("invite", "priya@gmail.com", "redirect", OWNER)).toBeNull();
  });
});
