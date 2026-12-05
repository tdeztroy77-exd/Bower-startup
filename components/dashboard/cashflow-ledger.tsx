import { cn, formatKenyaCurrency } from "@/lib/utils"

export interface Cashflow {
  due: number
  collected: number
  outstanding: number
  expenses: number
  net: number
  collectRate: number
}

export interface TrendPoint {
  month: string
  label: string
  due: number
  income: number
  expense: number
  rate: number
}

/**
 * The cashflow ledger.
 *
 * The dashboard used to give this a 248px Recharts panel with two axes and a
 * tooltip. A tooltip is a good affordance for exploration, but this is the
 * number a landlord opens the product to read, so it is set as type: the
 * collected figure, the collection rate, and the four figures underneath it.
 *
 * The six-month history is a readable chart, followed by collection health
 * and the biggest expense categories. The dashboard should use its space to
 * explain the numbers, not leave a blank half-card beneath them.
 */
export function CashflowLedger({
  cashflow,
  trend,
  expensesByCategory,
  periodLabel,
}: {
  cashflow: Cashflow
  trend: TrendPoint[]
  expensesByCategory: Array<{ name: string; value: number }>
  periodLabel?: string
}) {
  const peak = Math.max(...trend.map((point) => Math.max(point.income, point.expense)), 1)
  const netPositive = cashflow.net >= 0

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Collected{periodLabel ? ` · ${periodLabel}` : ""}
          </p>
          <p className="mt-1.5 text-[30px] font-semibold leading-none tracking-[-0.03em] tabular text-foreground">
            {formatKenyaCurrency(cashflow.collected)}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-semibold text-success">
          {cashflow.collectRate}% of rent due collected
        </span>
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${Math.min(100, Math.max(0, cashflow.collectRate))}%` }}
        />
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 border-t border-border/70 pt-4 text-[13px] sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Rent due</dt>
          <dd className="mt-0.5 font-semibold tabular text-foreground">
            {formatKenyaCurrency(cashflow.due)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Outstanding</dt>
          <dd className="mt-0.5 font-semibold tabular text-destructive">
            {formatKenyaCurrency(cashflow.outstanding)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Expenses</dt>
          <dd className="mt-0.5 font-semibold tabular text-foreground">
            {formatKenyaCurrency(cashflow.expenses)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Net position</dt>
          <dd
            className={cn(
              "mt-0.5 font-semibold tabular",
              netPositive ? "text-success" : "text-destructive",
            )}
          >
            {formatKenyaCurrency(cashflow.net)}
          </dd>
        </div>
      </dl>

      {trend.length ? (
        <div className="border-t border-border/70 pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              Last six months
            </p>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-primary" /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-[2px] bg-chart-5" /> Expense
              </span>
            </div>
          </div>

          <div className="mt-4 flex h-28 items-end gap-3 border-b border-border/70 pb-1">
            {trend.map((point) => (
              <div key={point.label} className="flex h-full min-w-0 flex-1 items-end gap-1.5">
                <div
                  className="w-1/2 rounded-t-[4px] bg-primary transition-[height] duration-500"
                  style={{ height: point.income > 0 ? `${Math.max(4, (point.income / peak) * 100)}%` : "0%" }}
                  title={`${point.label} income: ${formatKenyaCurrency(point.income)}`}
                />
                <div
                  className="w-1/2 rounded-t-[4px] bg-chart-5 transition-[height] duration-500"
                  style={{ height: point.expense > 0 ? `${Math.max(4, (point.expense / peak) * 100)}%` : "0%" }}
                  title={`${point.label} expense: ${formatKenyaCurrency(point.expense)}`}
                />
              </div>
            ))}
          </div>

          <div className="mt-1.5 flex gap-2">
            {trend.map((point) => (
              <span
                key={point.label}
                className="flex-1 text-center text-[10px] leading-4 text-muted-foreground"
              >
                {point.month}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No six-month cashflow history yet. Recorded rent and expenses will build this chart.
        </div>
      )}

      <div className="grid gap-4 border-t border-border/70 pt-4 md:grid-cols-2">
        <section className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              Collection health
            </p>
            <span className="text-xs font-semibold tabular text-foreground">
              {cashflow.collectRate}% collected
            </span>
          </div>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="bg-primary transition-[width] duration-500"
              style={{ width: `${cashflow.due > 0 ? Math.min(100, (cashflow.collected / cashflow.due) * 100) : 0}%` }}
            />
            <div
              className="bg-destructive/65 transition-[width] duration-500"
              style={{ width: `${cashflow.due > 0 ? Math.min(100, (cashflow.outstanding / cashflow.due) * 100) : 0}%` }}
            />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">Received</p>
              <p className="mt-0.5 text-sm font-semibold tabular text-foreground">{formatKenyaCurrency(cashflow.collected)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Still to collect</p>
              <p className="mt-0.5 text-sm font-semibold tabular text-destructive">{formatKenyaCurrency(cashflow.outstanding)}</p>
            </div>
          </div>
        </section>

        <section className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Where expenses went
          </p>
          {expensesByCategory.length ? (
            <div className="mt-3 space-y-2.5">
              {expensesByCategory.slice(0, 4).map((item) => {
                const share = cashflow.expenses > 0 ? (item.value / cashflow.expenses) * 100 : 0
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="truncate capitalize text-muted-foreground">{item.name.replace(/_/g, " ")}</span>
                      <span className="shrink-0 font-medium tabular text-foreground">{formatKenyaCurrency(item.value)}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-chart-5" style={{ width: `${Math.min(100, share)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="mt-3 rounded-lg bg-muted/45 px-3 py-4 text-xs text-muted-foreground">
              No expenses recorded for this period.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
