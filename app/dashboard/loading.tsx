export default function DashboardLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex min-h-[35vh] items-center justify-center"
    >
      <p className="text-sm text-muted-foreground">Opening your workspace…</p>
    </div>
  )
}
