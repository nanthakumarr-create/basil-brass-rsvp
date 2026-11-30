export default function Loading() {
  const bar = "animate-pulse rounded-xl border border-line bg-card";
  return (
    <div aria-busy="true" aria-label="Loading event">
      <div className="mb-6 h-4 w-40 animate-pulse rounded bg-paper-2" />
      <div className="mb-8 h-9 w-80 animate-pulse rounded bg-paper-2" />
      <div className={`${bar} mb-5 h-[120px]`} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 5 }).map((_, i) => <div key={i} className={`${bar} h-[92px] ${i === 0 ? "col-span-2" : ""}`} />)}
      </div>
      <div className={`${bar} h-[360px]`} />
    </div>
  );
}
