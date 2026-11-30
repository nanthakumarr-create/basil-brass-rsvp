"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const I = {
  events: <path d="M4 6.5h16M4 6.5V19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6.5M4 6.5 5.2 4h13.6L20 6.5M8 11h8M8 15h5" />,
  upload: <path d="M12 15V4m0 0L8 8m4-4 4 4M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14" />,
  outbox: <path d="M3.5 7.5 12 13l8.5-5.5M4.5 5h15a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />,
  docs: <path d="M7 4h7l4 4v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm7 0v4h4M9 12.5h6M9 16h6" />,
};

const ITEMS = [
  { href: "/", label: "Events", icon: I.events, match: (p: string) => p === "/" || p.startsWith("/events") },
  { href: "/upload", label: "New event", icon: I.upload, match: (p: string) => p.startsWith("/upload") },
  { href: "/outbox", label: "Outbox", icon: I.outbox, match: (p: string) => p.startsWith("/outbox") },
  { href: "/docs", label: "Rules & API", icon: I.docs, match: (p: string) => p.startsWith("/docs") },
];

function Icon({ d }: { d: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d}
    </svg>
  );
}

export function SideNav() {
  const p = usePathname() ?? "/";
  return (
    <nav className="flex flex-col gap-0.5">
      {ITEMS.map((it) => {
        const on = it.match(p);
        return (
          <Link
            key={it.href}
            href={it.href}
            className={cx(
              "focus-ring flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] transition-colors",
              on ? "bg-card font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)]" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
            )}
          >
            <span className={on ? "text-basil" : "text-muted"}>
              <Icon d={it.icon} />
            </span>
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function TopNav() {
  const p = usePathname() ?? "/";
  return (
    <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1">
      {ITEMS.map((it) => {
        const on = it.match(p);
        return (
          <Link
            key={it.href}
            href={it.href}
            className={cx("focus-ring flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px]", on ? "border-ink bg-ink text-paper" : "border-line-2 bg-card text-ink-2")}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
