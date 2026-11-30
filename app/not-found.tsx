import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <div className="eyebrow mb-2">404</div>
      <h1 className="display text-[28px]">We couldn&apos;t find that</h1>
      <p className="mt-2 text-[14px] text-muted">The event may have a different ID. Pick it from the list of events.</p>
      <Link href="/" className="focus-ring mt-5 inline-flex h-9 items-center rounded-lg bg-basil px-4 text-[13.5px] font-medium text-white hover:bg-basil-2">Back to events</Link>
    </div>
  );
}
