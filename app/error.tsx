"use client";

import Link from "next/link";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <div className="eyebrow mb-2">Something went wrong</div>
      <h1 className="display text-[28px]">This page couldn&apos;t load</h1>
      <p className="mt-2 text-[14px] text-muted">The app is still running. Nothing was sent because of this error.</p>
      {error.digest && <p className="mt-1 font-mono text-[11.5px] text-muted">ref {error.digest}</p>}
      <div className="mt-5 flex justify-center gap-2">
        <button onClick={reset} className="focus-ring h-9 rounded-lg bg-basil px-4 text-[13.5px] font-medium text-white hover:bg-basil-2">Try again</button>
        <Link href="/" className="focus-ring inline-flex h-9 items-center rounded-lg border border-line-2 bg-card px-4 text-[13.5px]">Back to events</Link>
      </div>
    </div>
  );
}
