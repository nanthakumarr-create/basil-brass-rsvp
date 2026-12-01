"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cx } from "./ui";

const PRESETS = [
  "Yes! Will bring my wife. She's vegetarian.",
  "maybe, let me check my calendar",
  "Sorry, I'll be travelling that week.",
  "Please stop emailing me.",
  "Count me in, me + 2 colleagues. One is Jain.",
  "still not sure, depends on work",
];

interface Res {
  ok: boolean;
  message?: string;
  ai?: { classification: { status: string; plus_ones: number; dietary: string[]; confidence: number }; model: string; error?: string | null };
  applied_as?: string;
  note?: string | null;
  emails_triggered?: { kind: string; subject: string }[];
}

const APPLIED: Record<string, string> = {
  attending: "Marked attending. Seat is decided when the window closes.",
  declined: "Marked declined. They won't be emailed again.",
  stop_contact: "Opted out. No more emails, counted as not attending.",
  stop_contact_keeps_attending: "Opted out of emails but keeps the earlier 'attending'.",
  unclear_clarification_sent: "Unclear, so one clarifying email was sent.",
  unclear_final_not_attending: "Still unclear after the clarification: counted as not attending.",
  unclear_ignored: "Unclear, but the guest already declined or opted out: not contacted.",
  unclear_ignored_kept_answer: "Not a new answer; the guest's earlier 'yes' stands. No email sent.",
  ignored_window_closed: "The window had already closed. Logged, not applied.",
};

export function ReplyBox({ eventId, guests }: { eventId: string; guests: { guest_id: string; name: string | null; vip: boolean; rsvp: string }[] }) {
  const router = useRouter();
  const [gid, setGid] = useState(guests.find((g) => g.rsvp === "pending")?.guest_id ?? guests[0]?.guest_id ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Res | null>(null);

  async function send() {
    if (!gid || !text.trim()) return;
    setBusy(true);
    setRes(null);
    try {
      const r = await fetch("/api/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event_id: eventId, guest_id: gid, text }) });
      const j = (await r.json()) as Res;
      setRes(j);
      if (j.ok) {
        setText("");
        router.refresh();
      }
    } catch {
      setRes({ ok: false, message: "Couldn't reach the server." });
    } finally {
      setBusy(false);
    }
  }

  const c = res?.ai?.classification;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr] gap-2">
        <label className="text-[12.5px] text-muted" htmlFor="reply-guest">
          Guest
        </label>
        <select
          id="reply-guest"
          value={gid}
          onChange={(e) => setGid(e.target.value)}
          className="focus-ring h-9 rounded-lg border border-line-2 bg-card px-2.5 text-[13.5px]"
        >
          {guests.map((g) => (
            <option key={g.guest_id} value={g.guest_id}>
              {g.guest_id} · {g.name ?? "—"}
              {g.vip ? " (VIP)" : ""}
            </option>
          ))}
        </select>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder="Type the guest's reply in their own words…"
        className="focus-ring w-full resize-y rounded-lg border border-line-2 bg-card px-3 py-2 text-[13.5px] placeholder:text-muted/70"
      />
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button key={p} type="button" onClick={() => setText(p)} className="focus-ring rounded-full border border-line bg-paper px-2.5 py-1 text-[12px] text-ink-2 hover:border-line-2 hover:bg-paper-2">
            {p.length > 34 ? p.slice(0, 32) + "…" : p}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={send}
        disabled={busy || !text.trim() || !gid}
        className="focus-ring inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-ink px-3.5 text-[13.5px] font-medium text-paper hover:bg-ink-2 disabled:opacity-50"
      >
        {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-paper/40 border-t-paper" />}
        {busy ? "Reading the reply…" : "Send as guest reply"}
      </button>

      {res && !res.ok && <div className="rounded-lg border border-brick/25 bg-brick-soft px-3 py-2 text-[12.5px] text-brick">{res.message}</div>}
      {res?.ok && c && (
        <div className="space-y-2 rounded-lg border border-line bg-paper p-3">
          <div className="flex items-center justify-between">
            <span className="eyebrow">What the AI read</span>
            <span className="font-mono text-[10.5px] text-muted">{res.ai?.model}</span>
          </div>
          <pre className="overflow-x-auto rounded-md bg-ink px-3 py-2 font-mono text-[11.5px] leading-relaxed text-[#e9e4d8]">{JSON.stringify(c, null, 2)}</pre>
          <div className={cx("text-[12.5px]", res.applied_as?.startsWith("unclear") ? "text-plum" : "text-ink-2")}>
            <span className="font-medium text-ink">Rules applied: </span>
            {APPLIED[res.applied_as ?? ""] ?? res.applied_as}
            {res.note && <span className="block text-muted">{res.note}</span>}
          </div>
          {!!res.emails_triggered?.length && (
            <ul className="text-[12px] text-muted">
              {res.emails_triggered.map((m, i) => (
                <li key={i}>→ sent: {m.subject}</li>
              ))}
            </ul>
          )}
          {res.ai?.error && <div className="text-[11.5px] text-brick">AI unavailable, used the cautious fallback: {res.ai.error.slice(0, 120)}</div>}
        </div>
      )}
    </div>
  );
}
