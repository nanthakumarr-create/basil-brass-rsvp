"use client";

import { Fragment, useMemo, useState } from "react";
import type { FinalStatus, Rsvp } from "@/lib/types";
import { FINAL_META, Pill, RSVP_META, cx } from "./ui";

export interface GuestItem {
  id: string;
  guest_id: string;
  name: string | null;
  email: string;
  vip: boolean;
  rsvp: Rsvp;
  plus_ones: number;
  dietary: string[];
  reminders_sent: number;
  clarification_sent: boolean;
  opted_out: boolean;
  replied_at: string | null;
  final_status: FinalStatus | null;
  final_count: number | null;
  replies: { at: string; text: string; status: string | null; plus_ones: number | null; dietary: string[]; confidence: number | null; applied_as: string | null; classifier: string | null; channel: string }[];
  emails: { kind: string; subject: string; at: string }[];
}

const FILTERS = [
  ["all", "All"],
  ["pending", "Awaiting"],
  ["attending", "Attending"],
  ["unclear", "Unclear"],
  ["declined", "Declined / out"],
  ["waitlisted", "Waitlisted"],
] as const;

function matches(g: GuestItem, f: (typeof FILTERS)[number][0]) {
  switch (f) {
    case "all":
      return true;
    case "pending":
      return g.rsvp === "pending";
    case "attending":
      return g.final_status ? g.final_status === "ATTENDING" : g.rsvp === "attending";
    case "unclear":
      return g.rsvp === "unclear" || g.rsvp === "unclear_final";
    case "declined":
      return g.rsvp === "declined" || g.rsvp === "stop";
    case "waitlisted":
      return g.final_status === "WAITLISTED";
  }
}

const tf = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

export function GuestTable({ guests, closed }: { guests: GuestItem[]; closed: boolean }) {
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const [vipOnly, setVipOnly] = useState(false);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return guests.filter((g) => matches(g, f) && (!vipOnly || g.vip) && (!s || `${g.guest_id} ${g.name ?? ""} ${g.email}`.toLowerCase().includes(s)));
  }, [guests, f, vipOnly, q]);

  return (
    <div>
      <div className="flex flex-col gap-2 border-b border-line px-5 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1">
          {FILTERS.filter(([k]) => k !== "waitlisted" || closed).map(([k, label]) => {
            const n = guests.filter((g) => matches(g, k)).length;
            return (
              <button
                key={k}
                onClick={() => setF(k)}
                className={cx("focus-ring shrink-0 rounded-full border px-2.5 py-1 text-[12.5px]", f === k ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink-2 hover:bg-paper-2")}
              >
                {label} <span className={cx("tnum", f === k ? "text-paper/70" : "text-muted")}>{n}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[12.5px] text-ink-2">
            <input type="checkbox" checked={vipOnly} onChange={(e) => setVipOnly(e.target.checked)} className="accent-[var(--brass)]" /> VIPs only
          </label>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, ID, email"
            className="focus-ring h-8 w-full min-w-0 rounded-md border border-line-2 bg-card px-2.5 text-[13px] lg:w-[200px]"
          />
        </div>
      </div>

      {list.length === 0 ? (
        <div className="px-5 py-10 text-center text-[13.5px] text-muted">No guests match this filter.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-muted">
                <th className="px-5 py-2 font-medium">Guest</th>
                <th className="px-3 py-2 font-medium">{closed ? "Final" : "RSVP"}</th>
                <th className="px-3 py-2 text-right font-medium">Party</th>
                <th className="px-3 py-2 font-medium">Dietary</th>
                <th className="px-3 py-2 font-medium">Chasing</th>
                <th className="w-8 px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((g) => {
                const isOpen = open === g.id;
                return (
                  <Fragment key={g.id}>
                    <tr onClick={() => setOpen(isOpen ? null : g.id)} className={cx("cursor-pointer border-b border-line hover:bg-paper/60", isOpen && "bg-paper/60")}>
                      <td className="px-5 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12px] text-muted">{g.guest_id}</span>
                          <span className="font-medium">{g.name ?? "—"}</span>
                          {g.vip && <Pill tone="brass">VIP</Pill>}
                        </div>
                        <div className="text-[12px] text-muted">{g.email}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {closed && g.final_status ? (
                          <Pill tone={FINAL_META[g.final_status].tone}>
                            <span className="font-mono text-[11px]">{g.final_status}</span>
                          </Pill>
                        ) : (
                          <Pill tone={RSVP_META[g.rsvp].tone}>{RSVP_META[g.rsvp].label}</Pill>
                        )}
                      </td>
                      <td className="tnum px-3 py-2.5 text-right">
                        {g.rsvp === "attending" || g.final_status === "ATTENDING" ? (
                          <span>
                            1{g.plus_ones > 0 && <span className="text-muted"> + {g.plus_ones}</span>}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {g.dietary.length ? g.dietary.map((d, i) => <span key={i} className="rounded border border-line bg-paper px-1.5 text-[11.5px] text-ink-2">{d}</span>) : <span className="text-muted">—</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[12.5px] text-ink-2">
                        <span className="tnum">{g.reminders_sent}/2</span> reminders
                        {g.clarification_sent && <span className="text-plum"> · clarified</span>}
                        {g.opted_out && <span className="text-brick"> · opted out</span>}
                      </td>
                      <td className="px-3 py-2.5 text-muted">
                        <svg viewBox="0 0 24 24" width="14" height="14" className={cx("transition-transform", isOpen && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-line bg-paper/40">
                        <td colSpan={6} className="px-5 py-4">
                          <div className="grid gap-4 md:grid-cols-2">
                            <div>
                              <div className="eyebrow mb-2">Replies and what the AI read</div>
                              {g.replies.length === 0 ? (
                                <div className="text-[13px] text-muted">No reply yet.</div>
                              ) : (
                                <ol className="space-y-2">
                                  {g.replies.map((r, i) => (
                                    <li key={i} className="rounded-lg border border-line bg-card p-2.5">
                                      <div className="mb-1 flex items-center justify-between text-[11.5px] text-muted">
                                        <span>{tf.format(new Date(r.at))} · via {r.channel}</span>
                                        <span className="font-mono">{r.classifier}</span>
                                      </div>
                                      <div className="text-[13px] italic text-ink">“{r.text}”</div>
                                      <div className="mt-1.5 font-mono text-[11.5px] text-ink-2">
                                        status={r.status} · plus_ones={r.plus_ones} · dietary=[{r.dietary.join(", ")}] · confidence={r.confidence?.toFixed(2)}
                                      </div>
                                      <div className="mt-0.5 text-[11.5px] text-muted">→ {r.applied_as?.replaceAll("_", " ")}</div>
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </div>
                            <div>
                              <div className="eyebrow mb-2">Emails to this guest</div>
                              <ol className="space-y-1">
                                {g.emails.map((m, i) => (
                                  <li key={i} className="flex gap-2 text-[12.5px]">
                                    <span className="tnum w-[64px] shrink-0 text-muted">{tf.format(new Date(m.at))}</span>
                                    <span className="text-ink-2">{m.subject}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
