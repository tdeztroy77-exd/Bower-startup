export default function DashboardLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="space-y-5"
    >
      <span className="sr-only">Opening your workspace…</span>

      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <div className="h-3 w-24 animate-pulse rounded-full bg-muted" />
          <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-3 w-72 max-w-full animate-pulse rounded-full bg-muted/70" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-28 animate-pulse rounded-lg bg-muted" />
          <div className="h-9 w-32 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>

      {/* Pulse strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="h-[96px] animate-pulse rounded-2xl border border-border/60 bg-card"
          />
        ))}
      </div>

      {/* Queue + context rail */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-3 rounded-2xl border border-border/70 bg-card p-5">
          <div className="h-4 w-32 animate-pulse rounded-full bg-muted" />
          <div className="h-14 animate-pulse rounded-lg bg-muted/50" />
          <div className="h-14 animate-pulse rounded-lg bg-muted/50" />
          <div className="h-14 animate-pulse rounded-lg bg-muted/50" />
        </div>
        <div className="space-y-5">
          <div className="h-[220px] animate-pulse rounded-2xl border border-border/70 bg-card" />
          <div className="h-[180px] animate-pulse rounded-2xl border border-border/70 bg-card" />
        </div>
      </div>
    </div>
  )
}