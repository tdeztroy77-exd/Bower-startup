import { cn } from "@/lib/utils"
import {
  BarChart3,
  Building2,
  Check,
  CircleDollarSign,
  FileText,
  LayoutDashboard,
  Settings,
  Users,
  Wallet,
  Wrench,
} from "lucide-react"

/* ------------------------------------------------------------------------- */
/* Small shared pieces                                                       */
/* ------------------------------------------------------------------------- */

function WindowChrome({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-border/70 bg-muted/40 px-3 py-2">
      <span className="flex gap-1.5">
        <span className="size-2 rounded-full bg-border" />
        <span className="size-2 rounded-full bg-border" />
        <span className="size-2 rounded-full bg-border" />
      </span>
      <span className="mx-auto rounded-md border border-border/70 bg-card px-2.5 py-0.5 text-[9.5px] text-muted-foreground">
        {label}
      </span>
    </div>
  )
}

function MiniSidebar() {
  const items = [
    { icon: LayoutDashboard, active: true },
    { icon: Building2 },
    { icon: Users },
    { icon: Wallet },
    { icon: Wrench },
    { icon: FileText },
    { icon: BarChart3 },
    { icon: Settings },
  ]
  return (
    <div className="hidden w-11 shrink-0 flex-col items-center gap-2 border-r border-border/70 bg-muted/25 py-3 sm:flex">
      <span className="mb-2 grid size-6 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Building2 className="size-3" />
      </span>
      {items.map((item, index) => (
        <span
          key={index}
          className={cn(
            "grid size-6 place-items-center rounded-md",
            item.active ? "bg-secondary text-primary" : "text-muted-foreground/60",
          )}
        >
          <item.icon className="size-3" strokeWidth={2} />
        </span>
      ))}
    </div>
  )
}

function MiniDonut({ value, size = 62 }: { value: number; size?: number }) {
  const radius = 24
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - value / 100)
  return (
    <svg viewBox="0 0 62 62" width={size} height={size} className="shrink-0 -rotate-90">
      <circle cx="31" cy="31" r={radius} fill="none" stroke="var(--muted)" strokeWidth="8" />
      <circle
        cx="31"
        cy="31"
        r={radius}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth="8"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
      />
    </svg>
  )
}

/* ------------------------------------------------------------------------- */
/* Dashboard preview — the hero proof                                        */
/* ------------------------------------------------------------------------- */

/**
 * This is a miniature of the real dashboard, not a picture of one: the pulse
 * strip, the work queue and the rail are the three surfaces the product
 * actually opens with. If the architecture changes, this changes with it.
 */
const pulse = [
  { label: "Collected", value: "KES 412.8K" },
  { label: "Outstanding", value: "KES 38.4K" },
  { label: "Net", value: "KES 3.6M" },
  { label: "Occupancy", value: "89%" },
  { label: "Work", value: "20" },
  { label: "Properties", value: "24" },
]

const queue = [
  { title: "Overdue rent", meta: "4 tenants · oldest 12d", value: "38.4K", rail: "bg-destructive" },
  { title: "Urgent work orders", meta: "Same-day response", value: "3", rail: "bg-destructive" },
  { title: "Grace Njeri", meta: "Westlands Annex · 21 days", value: "21d", rail: "bg-warning" },
  { title: "Documents expiring", meta: "Within 45 days", value: "5", rail: "bg-warning" },
  { title: "Lease ends this month", meta: "Kilimani 4B, Lavington 2A", value: "2", rail: "bg-destructive" },
  { title: "Deposit unreconciled", meta: "Kiriako House", value: "1", rail: "bg-warning" },
  { title: "Unmatched payments", meta: "Waiting on a tenant match", value: "2", rail: "bg-destructive" },
  { title: "Vacant units to let", meta: "Ready to list", value: "6", rail: "bg-chart-3" },
]

/**
 * The activity feed.
 *
 * The miniature was missing one surface: the real dashboard has a
 * recent-activity panel, and without it the left column of the preview
 * ended sixty pixels above the bottom of the right column — a hole in
 * the middle of the Overview.
 */
const activity = [
  { text: "Amina W. paid 42,000 — matched", time: "2m", tone: "live" },
  { text: "Grace Njeri is 21 days late", time: "1h", tone: "warn" },
  { text: "Lease signed · Kilimani 4B", time: "3h", tone: "idle" },
]

const portfolioStatus = [
  { label: "Occupied", value: "126", colour: "bg-chart-1" },
  { label: "Vacant", value: "11", colour: "bg-chart-2" },
  { label: "In service", value: "5", colour: "bg-chart-3" },
]

const service = [
  { label: "Urgent", value: 3, colour: "bg-destructive" },
  { label: "High", value: 8, colour: "bg-chart-5" },
  { label: "Medium", value: 9, colour: "bg-chart-2" },
]

export function DashboardPreview({ className }: { className?: string }) {
  const servicePeak = Math.max(...service.map((row) => row.value))

  return (
    <div
      className={cn(
        "bower-product overflow-hidden rounded-2xl border border-border/80 bg-card shadow-lift",
        className,
      )}
    >
      <WindowChrome label="app.bower.africa/dashboard" />
      <div className="flex">
        <MiniSidebar />
        <div className="min-w-0 flex-1 p-3 sm:p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[8px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">November</p>
              <p className="mt-0.5 text-[13px] font-semibold tracking-[-0.02em] text-foreground">Overview</p>
            </div>
            <div className="flex items-center gap-1">
              <span className="rounded-md border border-border px-2 py-1 text-[8.5px] text-muted-foreground">Search</span>
              <span className="grid size-6 place-items-center rounded-full bg-secondary text-[8px] font-semibold text-primary">
                BK
              </span>
            </div>
          </div>

          {/* The pulse — one ruled strip of five numbers */}
          <div className="mt-2.5 grid grid-cols-6 gap-px overflow-hidden rounded-lg border border-border/70 bg-border/70">
            {pulse.map((metric) => (
              <div key={metric.label} className="min-w-0 bg-card px-1.5 py-1.5">
                <p className="truncate text-[6.5px] uppercase tracking-[0.06em] text-muted-foreground">
                  {metric.label}
                </p>
                <p className="mt-0.5 truncate text-[9.5px] font-semibold tracking-[-0.02em] tabular text-foreground">
                  {metric.value}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-2 grid grid-cols-5 gap-2">
            {/* The queue and the activity feed.

                These two panels used to be one column and one tall
                panel beside it, and the column was half a panel short:
                the queue ended 60px above the bottom of the rail, so
                the Overview had a hole in its bottom-left corner and
                read as half-finished.

                The real dashboard has THREE surfaces in its rail — the
                portfolio ring, the service bars and the recent
                activity — and one wide surface on the left, the work
                queue. The miniature now has the same shape: a longer
                queue opposite a three-panel rail, so both columns
                carry the same weight and the Overview closes. */}
            <div className="col-span-3 rounded-lg border border-border/70 bg-background p-2">
              <div className="flex items-center justify-between">
                <p className="text-[8.5px] font-semibold text-foreground">Waiting on you</p>
                <span className="text-[7px] text-muted-foreground">{queue.length}</span>
              </div>
              <div className="mt-1.5 space-y-1">
                {queue.map((row) => (
                  <div
                    key={row.title}
                    className="flex items-center gap-1.5 border-t border-border/50 pt-1 first:border-0 first:pt-0"
                  >
                    <span className={cn("h-3.5 w-[2px] shrink-0 rounded-full", row.rail)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[7.5px] font-medium text-foreground">{row.title}</span>
                      <span className="block truncate text-[6.5px] text-muted-foreground">{row.meta}</span>
                    </span>
                    <span className="shrink-0 text-[7px] font-semibold tabular text-foreground">{row.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* The rail */}
            <div className="col-span-2 space-y-2">
              <div className="rounded-lg border border-border/70 bg-background p-2">
                <p className="text-[8.5px] font-semibold text-foreground">Portfolio</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="relative shrink-0">
                    <MiniDonut value={89} size={46} />
                    <span className="absolute inset-0 flex items-center justify-center text-[9px] font-semibold text-foreground">
                      89%
                    </span>
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {portfolioStatus.map((item) => (
                      <p key={item.label} className="flex items-center gap-1 text-[6.5px] text-muted-foreground">
                        <span className={cn("size-1 shrink-0 rounded-full", item.colour)} />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        <span className="font-semibold text-foreground">{item.value}</span>
                      </p>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-background p-2">
                <p className="text-[8.5px] font-semibold text-foreground">Service</p>
                <div className="mt-1.5 space-y-1">
                  {service.map((row) => (
                    <div key={row.label} className="flex items-center gap-1.5">
                      <span className="w-9 shrink-0 text-[6.5px] text-muted-foreground">{row.label}</span>
                      <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className={cn("block h-full rounded-full", row.colour)}
                          style={{ width: `${(row.value / servicePeak) * 100}%` }}
                        />
                      </span>
                      <span className="w-3 shrink-0 text-right text-[7px] font-semibold tabular text-foreground">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-border/70 bg-background p-2">
                <div className="flex items-center justify-between">
                  <p className="text-[8.5px] font-semibold text-foreground">Recent activity</p>
                  <span className="text-[7px] text-muted-foreground">today</span>
                </div>
                <div className="mt-1.5 space-y-1">
                  {activity.map((row) => (
                    <div
                      key={row.text}
                      className="flex items-center gap-1.5 border-t border-border/50 pt-1 first:border-0 first:pt-0"
                    >
                      <span
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          row.tone === "live" ? "bg-live" : row.tone === "warn" ? "bg-warning" : "bg-border",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-[7.5px] text-foreground">
                        {row.text}
                      </span>
                      <span className="shrink-0 text-[6.5px] tabular text-muted-foreground">{row.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------- */
/* Payments / reconciliation preview                                         */
/* ------------------------------------------------------------------------- */

export function ReconciliationPreview({ className }: { className?: string }) {
  const rows = [
    { ref: "SK9F2L1A", name: "Amina W.", amount: "42,000", matched: true },
    { ref: "SK9F2L1B", name: "Peter M.", amount: "28,500", matched: true },
    { ref: "SK9F2L1C", name: "—", amount: "35,000", matched: false },
  ]
  return (
    <div className={cn("bower-product overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card", className)}>
      <WindowChrome label="Paybill · live feed" />
      <div className="p-3.5">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold text-foreground">C2B transactions</p>
          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-1.5 py-0.5 text-[8px] font-semibold text-success">
            <span className="size-1 rounded-full bg-success" /> live
          </span>
        </div>
        <div className="mt-2.5 overflow-hidden rounded-lg border border-border/70">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2 bg-muted/50 px-2 py-1.5 text-[7px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            <span>Receipt</span>
            <span>Tenant</span>
            <span>Amount</span>
          </div>
          {rows.map((row) => (
            <div
              key={row.ref}
              className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 border-t border-border/60 px-2 py-1.5 text-[8px]"
            >
              <span className="font-mono text-[7px] text-muted-foreground">{row.ref}</span>
              <span className="flex items-center gap-1 truncate text-foreground">
                {row.name}
                {row.matched ? <Check className="size-2.5 text-success" /> : null}
              </span>
              <span className="font-semibold tabular text-foreground">KES {row.amount}</span>
            </div>
          ))}
        </div>
        <div className="mt-2.5 flex items-center justify-between rounded-lg bg-secondary/70 px-2.5 py-2">
          <p className="text-[8px] font-medium text-secondary-foreground">1 payment needs a tenant match</p>
          <span className="rounded-md bg-primary px-2 py-1 text-[7.5px] font-semibold text-primary-foreground">
            Review
          </span>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------- */
/* Maintenance preview                                                       */
/* ------------------------------------------------------------------------- */

const priorityStyles: Record<string, string> = {
  Urgent: "bg-destructive/10 text-destructive",
  High: "bg-warning/10 text-warning",
  Medium: "bg-chart-3/10 text-[#4F6B5C]",
  Low: "bg-secondary text-primary",
}

export function MaintenancePreview({ className }: { className?: string }) {
  const items = [
    { title: "Leaking kitchen tap", property: "Kilimani · Unit 4B", priority: "Urgent" },
    { title: "Repaint corridor", property: "RayElite Court · Block A", priority: "Medium" },
    { title: "Service water pump", property: "Westlands Loft", priority: "Low" },
  ]
  return (
    <div className={cn("bower-product overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card", className)}>
      <div className="flex items-center justify-between border-b border-border/70 px-3.5 py-2.5">
        <p className="text-[11px] font-semibold text-foreground">Work orders</p>
        <span className="text-[8px] text-muted-foreground">3 open</span>
      </div>
      <div className="divide-y divide-border/60">
        {items.map((item) => (
          <div key={item.title} className="flex items-center gap-2 px-3.5 py-2.5">
            <span className="grid size-6 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Wrench className="size-3" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[9px] font-medium text-foreground">{item.title}</p>
              <p className="truncate text-[7.5px] text-muted-foreground">{item.property}</p>
            </div>
            <span className={cn("rounded-full px-1.5 py-0.5 text-[7px] font-semibold", priorityStyles[item.priority])}>
              {item.priority}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------------- */
/* M-Pesa prompt preview                                                     */
/* ------------------------------------------------------------------------- */

export function MpesaPromptPreview({ className }: { className?: string }) {
  return (
    <div className={cn("bower-product mx-auto w-full max-w-[220px] rounded-[26px] border border-border bg-card p-2 shadow-lift", className)}>
      <div className="rounded-[20px] bg-foreground p-3 text-background">
        <div className="flex items-center justify-between text-[7px] text-background/60">
          <span>M-PESA</span>
          <span>now</span>
        </div>
        <p className="mt-3 text-[9px] leading-4 text-background/90">
          Pay <span className="font-semibold text-background">KES 42,000</span> to{" "}
          <span className="font-semibold text-background">BOWER</span> for account{" "}
          <span className="font-semibold text-background">KH-4B</span>?
        </p>
        <p className="mt-2 text-[7px] text-background/50">Enter M-PESA PIN to confirm</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="grid flex-1 place-items-center rounded-md bg-background/10 py-1.5 text-[8px] font-semibold">
            Cancel
          </span>
          <span className="grid flex-1 place-items-center rounded-md bg-primary py-1.5 text-[8px] font-semibold text-primary-foreground">
            Pay
          </span>
        </div>
      </div>
      <div className="mt-2 rounded-xl bg-success/10 px-2 py-2 text-center">
        <p className="flex items-center justify-center gap-1 text-[8px] font-semibold text-success">
          <CircleDollarSign className="size-2.5" /> Receipt posted automatically
        </p>
      </div>
    </div>
  )
}
