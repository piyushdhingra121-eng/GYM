/**
 * A grey outline of a page, shown for the moment between a tap and the page's information arriving (the information
 * comes from the database, which can take a second). Used by `app/staff/loading.tsx` and by the cover in `nav.tsx`.
 */
export function PageSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="animate-pulse motion-reduce:animate-none">
      <span className="sr-only">Loading…</span>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="h-8 w-52 max-w-full rounded-lg bg-surface-2" />
          <div className="h-4 w-72 max-w-full rounded-md bg-surface-2" />
        </div>
        <div className="h-11 w-36 rounded-xl bg-surface-2" />
      </div>

      <div className="mb-4 flex gap-2 overflow-hidden">
        {[88, 112, 96, 80].map((w, i) => (
          <div key={i} className="h-9 shrink-0 rounded-full bg-surface-2" style={{ width: w }} />
        ))}
      </div>

      <div className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
            <div className="size-10 shrink-0 rounded-full bg-surface-2" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-4 w-40 max-w-full rounded-md bg-surface-2" />
              <div className="h-3 w-56 max-w-full rounded-md bg-surface-2" />
            </div>
            <div className="size-10 shrink-0 rounded-xl bg-surface-2" />
            <div className="hidden size-10 shrink-0 rounded-xl bg-surface-2 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
