import type { ReactNode } from "react";
import type { FinalStatus, MailKind, Rsvp } from "@/lib/types";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Tone = "basil" | "brass" | "brick" | "plum" | "stone" | "ink";
const TONES: Record<Tone, string> = {
  basil: "bg-basil-soft text-basil border-basil/20",
  brass: "bg-brass-soft text-[#7d5d1f] border-brass/25",
  brick: "bg-brick-soft text-brick border-brick/20",
  plum: "bg-plum-soft text-plum border-plum/20",
  stone: "bg-stone-soft text-ink-2 border-line-2",
  ink: "bg-ink text-paper border-ink",
};

export function Pill({ tone = "stone", children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-5 whitespace-nowrap", TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export const RSVP_META: Record<Rsvp, { label: string; tone: Tone }> = {
  pending: { label: "Awaiting reply", tone: "stone" },
  attending: { label: "Attending", tone: "basil" },
  declined: { label: "Declined", tone: "stone" },
  unclear: { label: "Clarifying", tone: "plum" },
  unclear_final: { label: "Unclear · not counted", tone: "plum" },
  stop: { label: "Opted out", tone: "brick" },
};
export const FINAL_META: Record<FinalStatus, { tone: Tone }> = {
  ATTENDING: { tone: "basil" },
  DECLINED: { tone: "stone" },
  WAITLISTED: { tone: "brass" },
  NO_REPLY: { tone: "brick" },
};
export const KIND_META: Record<MailKind, { label: string; tone: Tone }> = {
  invite: { label: "Invitation", tone: "stone" },
  reminder: { label: "Reminder", tone: "brass" },
  clarify: { label: "Clarification", tone: "plum" },
  waitlist: { label: "Waitlist", tone: "brass" },
  escalation: { label: "Escalation", tone: "brick" },
  final: { label: "Final headcount", tone: "basil" },
  validation: { label: "Upload rejected", tone: "brick" },
};

export function Card({ children, className, pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return <section className={cx("rounded-xl border border-line bg-card shadow-[0_1px_0_rgba(29,28,24,0.04)]", pad && "p-5", className)}>{children}</section>;
}

export function CardHead({ title, hint, right }: { title: string; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({ label, value, sub, tone, children }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone; children?: ReactNode }) {
  const accent = tone === "brick" ? "text-brick" : tone === "brass" ? "text-[#7d5d1f]" : tone === "basil" ? "text-basil" : tone === "plum" ? "text-plum" : "text-ink";
  return (
    <div className="rounded-xl border border-line bg-card px-4 py-3.5">
      <div className="eyebrow">{label}</div>
      <div className={cx("display tnum mt-1.5 text-[30px] leading-none", accent)}>{value}</div>
      {sub && <div className="mt-1.5 text-[12.5px] text-muted">{sub}</div>}
      {children}
    </div>
  );
}

export function PageHead({ eyebrow, title, children, right }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; right?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2 flex items-center gap-2">{eyebrow}</div>}
        <h1 className="display text-[30px] leading-tight text-ink md:text-[34px]">{title}</h1>
        {children && <div className="mt-1.5 text-[14px] text-muted">{children}</div>}
      </div>
      {right && <div className="flex shrink-0 flex-wrap gap-2">{right}</div>}
    </header>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-2 bg-paper-2/40 px-6 py-12 text-center">
      <div className="mb-3 grid h-10 w-10 place-items-center rounded-full border border-line-2 bg-card">
        <span className="rule-brass" style={{ width: 14 }} />
      </div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children && <div className="mt-1 max-w-md text-[13.5px] text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Btn({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "ghost"; className?: string }) {
  return (
    <a
      href={href}
      className={cx(
        "focus-ring inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13.5px] font-medium transition-colors",
        variant === "primary" ? "bg-basil text-white hover:bg-basil-2" : "border border-line-2 bg-card text-ink hover:bg-paper-2",
        className,
      )}
    >
      {children}
    </a>
  );
}

export function ErrorNote({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-brick/25 bg-brick-soft px-4 py-3 text-[13.5px] text-brick">
      <div className="font-semibold">{title}</div>
      {children && <div className="mt-1 text-ink-2">{children}</div>}
    </div>
  );
}
