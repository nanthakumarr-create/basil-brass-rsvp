"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { cx } from "./ui";

interface Problem {
  sheet: string | null;
  row: number | null;
  field: string | null;
  message: string;
}
interface Result {
  ok: boolean;
  message?: string;
  error?: string;
  errors?: Problem[];
  warnings?: string[];
  host_notified?: boolean;
  host_email?: string | null;
  event?: { id: string };
}

export function UploadForm({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"live" | "simulate">("live");
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);

  async function submit() {
    if (!file) return;
    setBusy(true);
    setRes(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      const r = await fetch("/api/events", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({ ok: false, message: `Server returned ${r.status}.` }))) as Result;
      setRes(j);
      if (j.ok && j.event?.id) router.push(`/events/${j.event.id}`);
    } catch {
      setRes({ ok: false, message: "Couldn't reach the server. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f) {
            setFile(f);
            setRes(null);
          }
        }}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        className={cx(
          "focus-ring flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 text-center transition-colors",
          compact ? "py-6" : "py-10",
          drag ? "border-basil bg-basil-soft/60" : "border-line-2 bg-paper-2/40 hover:border-basil/50 hover:bg-paper-2/70",
        )}
      >
        <input
          ref={input}
          type="file"
          name="file"
          id="guest-list-file"
          aria-label="Guest list Excel file"
          accept=".xlsx,.xls,.xlsm,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setRes(null);
          }}
        />
        <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.5" className="mb-2 text-basil" aria-hidden>
          <path d="M7 3.5h7l4.5 4.5v12a.5.5 0 0 1-.5.5H7a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5Z" />
          <path d="M14 3.5V8h4.5M9.5 12.5l2 2.5 2-2.5M9.5 17h5" />
        </svg>
        {file ? (
          <>
            <div className="font-medium text-ink">{file.name}</div>
            <div className="mt-0.5 text-[12.5px] text-muted">{(file.size / 1024).toFixed(1)} KB · click to choose a different file</div>
          </>
        ) : (
          <>
            <div className="font-medium text-ink">Drop the guest list here, or click to choose</div>
            <div className="mt-0.5 text-[12.5px] text-muted">Excel workbook with a “Guests” sheet and an “Event” sheet</div>
          </>
        )}
      </div>

      <fieldset>
        <legend className="eyebrow mb-2">How should it run?</legend>
        <div className="grid gap-2 md:grid-cols-2">
          {(
            [
              ["live", "Live", "Email every guest now. Reminders and the close run on the real clock (you can fast-forward on the event page)."],
              ["simulate", "Instant run", "Run the whole RSVP window in seconds on a virtual clock. A file with a “Replies” sheet always runs this way."],
            ] as const
          ).map(([v, t, d]) => (
            <label key={v} className={cx("flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors", mode === v ? "border-basil bg-basil-soft/50" : "border-line bg-card hover:bg-paper-2/50")}>
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1 accent-[var(--basil)]" />
              <span>
                <span className="block text-[13.5px] font-medium">{t}</span>
                <span className="block text-[12.5px] leading-snug text-muted">{d}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={!file || busy}
          className="focus-ring inline-flex h-10 items-center gap-2 rounded-lg bg-basil px-4 text-[14px] font-medium text-white transition-colors hover:bg-basil-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
          {busy ? (mode === "simulate" ? "Running the window…" : "Checking and sending…") : mode === "simulate" ? "Run instantly" : "Check file and send invitations"}
        </button>
        <span className="text-[12.5px] text-muted">The file is checked first. If anything is wrong, nothing is sent.</span>
      </div>

      {res && !res.ok && (
        <div className="overflow-hidden rounded-xl border border-brick/25 bg-card">
          <div className="border-b border-brick/20 bg-brick-soft px-4 py-3">
            <div className="font-semibold text-brick">{res.error === "invalid_input" ? "This guest list was rejected" : "Upload failed"}</div>
            <div className="mt-0.5 text-[13px] text-ink-2">
              {res.message} {res.error === "invalid_input" && <strong className="font-semibold">No emails were sent to guests.</strong>}{" "}
              {res.host_notified ? `The host (${res.host_email}) was emailed the same list of problems.` : res.error === "invalid_input" ? "There's no usable host email, so the problems are shown here only." : ""}
            </div>
          </div>
          {!!res.errors?.length && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-muted">
                    <th className="px-4 py-2 font-medium">Sheet</th>
                    <th className="px-3 py-2 font-medium">Row</th>
                    <th className="px-3 py-2 font-medium">Field</th>
                    <th className="px-4 py-2 font-medium">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {res.errors.map((p, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="px-4 py-2 text-ink-2">{p.sheet ?? "—"}</td>
                      <td className="tnum px-3 py-2 text-ink-2">{p.row ?? "—"}</td>
                      <td className="px-3 py-2 font-mono text-[12px] text-ink-2">{p.field ?? "—"}</td>
                      <td className="px-4 py-2 text-ink">{p.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {res?.ok && <div className="rounded-lg border border-basil/25 bg-basil-soft px-4 py-3 text-[13.5px] text-basil">{res.message} Opening the event…</div>}
    </div>
  );
}
