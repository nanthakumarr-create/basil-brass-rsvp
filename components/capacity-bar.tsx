import { cx } from "./ui";

/** Seats used vs venue capacity. Overflow (more wanting than seats) is shown in brass past the line. */
export function CapacityBar({ used, capacity, vip = 0, className }: { used: number; capacity: number; vip?: number; className?: string }) {
  const max = Math.max(capacity, used, 1);
  const pct = (n: number) => `${Math.min(100, (n / max) * 100)}%`;
  const inCap = Math.min(used, capacity);
  const over = Math.max(0, used - capacity);
  const vipIn = Math.min(vip, inCap);
  return (
    <div className={cx("relative h-2 w-full overflow-hidden rounded-full bg-paper-2", className)}>
      <div className="absolute inset-y-0 left-0 bg-basil" style={{ width: pct(inCap) }} />
      {vipIn > 0 && <div className="absolute inset-y-0 left-0 bg-[#1f4231]" style={{ width: pct(vipIn) }} />}
      {over > 0 && <div className="absolute inset-y-0 bg-brass" style={{ left: pct(capacity), width: pct(over) }} />}
      {used > capacity && <div className="absolute inset-y-[-2px] w-[2px] bg-ink" style={{ left: pct(capacity) }} />}
    </div>
  );
}
