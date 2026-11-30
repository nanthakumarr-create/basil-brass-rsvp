"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Re-renders the page from the server every 15 s while the window is open (the timer may have sent mail). */
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const r = setInterval(() => router.refresh(), 15000);
    return () => clearInterval(r);
  }, [active, router]);
  return null;
}

/** Ticking countdown to the close, on this event's (possibly fast-forwarded) clock. */
export function Countdown({ closesAt, offsetMs }: { closesAt: string; offsetMs: number }) {
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  const left = now === null ? null : Date.parse(closesAt) - (now + offsetMs);
  useEffect(() => {
    if (left !== null && left <= 0 && left > -1500) router.refresh();
  }, [left, router]);
  if (left === null) return <span className="tnum">…</span>;
  const s = Math.max(0, Math.round(left / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (
    <span className="tnum">
      {left <= 0 ? "closing…" : h ? `${h}h ${m}m` : `${m}:${String(sec).padStart(2, "0")}`}
    </span>
  );
}

export function DemoClock({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function go(label: string, body: Record<string, unknown>) {
    setBusy(label);
    setMsg(null);
    try {
      const r = await fetch(`/api/events/${eventId}/advance`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!j.ok) setMsg(j.message ?? "Couldn't move the clock.");
      else {
        const sent = (j.emails_sent ?? []) as { kind: string }[];
        const counts = sent.reduce<Record<string, number>>((a, m) => ((a[m.kind] = (a[m.kind] ?? 0) + 1), a), {});
        setMsg(`+${j.advanced_minutes} min. ${sent.length ? Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(", ") + " sent." : "Nothing was due."}`);
      }
      router.refresh();
    } catch {
      setMsg("Couldn't reach the server.");
    } finally {
      setBusy(null);
    }
  }

  const b = "focus-ring inline-flex h-8 items-center rounded-md border border-line-2 bg-card px-2.5 text-[12.5px] font-medium text-ink hover:bg-paper-2 disabled:opacity-50";
  return (
    <div className="flex flex-col items-start gap-1.5 md:items-end">
      <div className="eyebrow">Demo clock</div>
      <div className="flex flex-wrap gap-1.5">
        <button className={b} disabled={!!busy} onClick={() => go("next", { to: "next" })}>
          {busy === "next" ? "…" : "Skip to next step"}
        </button>
        <button className={b} disabled={!!busy} onClick={() => go("5", { minutes: 5 })}>
          {busy === "5" ? "…" : "+5 min"}
        </button>
        <button className={`${b} border-brick/30 text-brick`} disabled={!!busy} onClick={() => go("close", { to: "close" })}>
          {busy === "close" ? "…" : "Close window now"}
        </button>
      </div>
      {msg && <div className="text-[12px] text-muted">{msg}</div>}
    </div>
  );
}
