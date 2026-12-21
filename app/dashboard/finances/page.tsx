"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useApiData } from "@/lib/hooks/use-api-data"
import { Plus, Receipt, Repeat } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { apiFetch } from "@/lib/api/client"
import { cn, formatCurrency, formatDate, tenantName } from "@/lib/utils"
import { RecurringExpensesPanel } from "@/components/recurring-expenses-panel"
import { LateFeePolicyCard } from "@/components/late-fee-policy-card"

/** Payments read calmly: only a late or partial row earns colour. */
function paymentTone(status?: string | null) {
  if (!status || status === "pending") return "neutral" as const
  return statusTone(status)
}

/** Round a share for display without ever calling a non-zero share "0%". */
function shareLabel(part: number, total: number): string {
  if (total <= 0) return "—"
  if (part <= 0) return "0%"
  const percent = Math.round((part / total) * 100)
  return percent === 0 ? "less than 1%" : `${percent}%`
}

function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border/60">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-4 px-4 py-4">
          <div className="h-3 w-1/3 animate-pulse rounded-full bg-muted" />
          <div className="hidden h-3 w-1/5 animate-pulse rounded-full bg-muted/70 sm:block" />
          <div className="ml-auto h-3 w-16 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  )
}

function TabCount({ value, loading }: { value: number; loading: boolean }) {
  return (
    <span className="ml-1 text-[11px] font-semibold text-muted-foreground tabular">
      {loading ? "…" : value}
    </span>
  )
}

export default function FinancesPage() {
  const [rentPayments, setRentPayments] = useState<any[]>([])
  const [expenses, setExpenses] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const fetchFinancialData = async () => {
      try {
        const currentMonth = new Date()
        const month = `${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, "0")}`
        const [paymentsRows, expenseRows] = await Promise.all([
          apiFetch<any[]>(`/api/payments?month=${month}&include_paid_month=true&order_by=due_date`),
          apiFetch<any[]>(`/api/expenses?month=${month}`),
        ])
        setRentPayments(paymentsRows || [])
        setExpenses(expenseRows || [])
      } catch (err: any) {
        console.error("[bower] fetch finances error", err)
        setError(err.message || "Failed to load financial data")
      } finally {
        setLoading(false)
      }
    }
    fetchFinancialData()
  }, [])

  const inCurrentMonth = (value?: string | null) => Boolean(
    value && value >= new Date().toISOString().slice(0, 7) + "-01" &&
    value <= new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toISOString().slice(0, 10)
  )
  const totalRentDue = rentPayments
    .filter((payment: any) => inCurrentMonth(payment.due_date))
    .reduce((sum: any, payment: any) => sum + Number(payment.amount || 0), 0)
  const totalRentPaid = rentPayments
    .filter((payment: any) => (payment.status === "paid" || payment.status === "completed") && inCurrentMonth(payment.paid_date || payment.payment_date))
    .reduce((sum: any, payment: any) => sum + Number(payment.amount || 0), 0)
  const totalExpenses = expenses?.reduce((sum: any, expense: any) => sum + Number(expense.amount || 0), 0) || 0
  const netIncome = totalRentPaid - totalExpenses
  const collectRate = totalRentDue > 0 ? Math.round((totalRentPaid / totalRentDue) * 100) : 0
  const collectRateLabel = shareLabel(totalRentPaid, totalRentDue)
  const paidCount = rentPayments.filter((payment: any) => payment.status === "paid" || payment.status === "completed").length
  const unpaidCount = Math.max(0, rentPayments.length - paidCount)
  const outstanding = Math.max(0, totalRentDue - totalRentPaid)

  const monthLabel = new Date().toLocaleDateString("en-KE", { month: "long", year: "numeric" })

  const recurringTemplates = (expenses || [])
    .filter((e: any) => e.is_recurring)
    .map((e: any) => ({
      id: e.id,
      description: e.description || e.category,
      category: e.category,
      amount: Number(e.amount || 0),
      vendor: e.vendor,
      recurring_frequency: e.recurring_frequency,
      next_occurrence: e.next_occurrence,
      property_name: e.properties?.name || null,
    }))

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={`Money · ${monthLabel}`}
        title="Finances"
        description="Rent due, rent collected and running costs for the current month."
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="rounded-lg bg-transparent">
              <Link href="/dashboard/finances/expenses/new">
                <Plus /> Add expense
              </Link>
            </Button>
            <Button asChild size="sm" className="rounded-lg">
              <Link href="/dashboard/finances/payments/new">
                <Plus /> Record payment
              </Link>
            </Button>
          </>
        }
      />

      {error ? (
        <div className="rounded-xl border border-destructive/25 bg-destructive/[0.05] px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {/* Lead band: the month statement and its net are the focal figure. */}
      <section
        aria-label="Month statement"
        className="grid gap-8 border-t-2 border-foreground/15 pt-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]"
      >
        {loading ? (
          <>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="h-3 w-24 animate-pulse rounded-full bg-muted" />
                <div className="h-3 w-20 animate-pulse rounded-full bg-muted/70" />
              </div>
              <div className="space-y-4 border-y border-border/60 py-4">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div key={index} className="flex items-center justify-between gap-4">
                    <div className="h-3 w-24 animate-pulse rounded-full bg-muted/70" />
                    <div className="h-3 w-28 animate-pulse rounded-full bg-muted" />
                  </div>
                ))}
              </div>
              <div className="h-10 w-48 max-w-full animate-pulse rounded-lg bg-muted" />
            </div>
            <div className="space-y-4 lg:border-l lg:border-border/70 lg:pl-8">
              <div className="h-3 w-28 animate-pulse rounded-full bg-muted" />
              <div className="h-9 w-28 animate-pulse rounded-lg bg-muted" />
              <div className="h-2 w-full animate-pulse rounded-full bg-muted" />
              <div className="h-14 w-full animate-pulse rounded-lg bg-muted/60" />
            </div>
          </>
        ) : (
          <>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  This month
                </p>
                <p className="text-[12px] text-muted-foreground">{monthLabel}</p>
              </div>

              <dl className="mt-3 divide-y divide-border/60 border-y border-border/60">
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[13px] text-muted-foreground">Rent due</dt>
                  <dd className="text-[14px] font-medium text-foreground tabular">
                    {formatCurrency(totalRentDue)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[13px] text-muted-foreground">Collected</dt>
                  <dd className="text-[14px] font-medium text-foreground tabular">
                    {formatCurrency(totalRentPaid)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[13px] text-muted-foreground">Expenses</dt>
                  <dd className="text-[14px] font-medium text-foreground tabular">
                    {formatCurrency(totalExpenses)}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    Net
                  </p>
                  <p className="mt-1.5 text-[clamp(1.85rem,3.2vw,2.5rem)] font-semibold leading-none tracking-[-0.04em] text-foreground tabular">
                    {formatCurrency(netIncome)}
                  </p>
                  <p className="mt-2 text-[12px] text-muted-foreground">Collected minus expenses</p>
                </div>
                <StatusPill tone={netIncome > 0 ? "success" : netIncome < 0 ? "danger" : "neutral"} dot>
                  {netIncome > 0 ? "In profit" : netIncome < 0 ? "At a loss" : "Break-even"}
                </StatusPill>
              </div>
            </div>

            <div className="min-w-0 lg:border-l lg:border-border/70 lg:pl-8">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Collection rate
                </p>
                <p className="text-[12px] text-muted-foreground tabular">
                  {paidCount} of {rentPayments.length} paid
                </p>
              </div>
              <p className="mt-2 text-[clamp(1.85rem,3vw,2.35rem)] font-semibold leading-none tracking-[-0.04em] text-foreground tabular">
                {collectRateLabel}
              </p>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
                role="img"
                aria-label={`${collectRateLabel} of rent due collected`}
              >
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${Math.min(100, Math.max(0, collectRate))}%` }}
                />
              </div>
              <dl className="mt-5 grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    Outstanding
                  </dt>
                  <dd className="mt-1.5 text-[18px] font-semibold leading-none text-foreground tabular">
                    {formatCurrency(outstanding)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    Unpaid
                  </dt>
                  <dd className="mt-1.5 text-[18px] font-semibold leading-none text-foreground tabular">
                    {unpaidCount} payment{unpaidCount === 1 ? "" : "s"}
                  </dd>
                </div>
              </dl>
            </div>
          </>
        )}
      </section>

      <Panel bodyClassName="p-0">
        <Tabs defaultValue="payments" className="gap-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
            <TabsList className="h-9 max-w-full overflow-x-auto rounded-lg bg-muted p-[3px]">
              <TabsTrigger value="payments" className="rounded-md px-2 text-[13px] sm:px-3">
                Rent payments
                <TabCount value={rentPayments.length} loading={loading} />
              </TabsTrigger>
              <TabsTrigger value="expenses" className="rounded-md px-2 text-[13px] sm:px-3">
                Expenses
                <TabCount value={expenses.length} loading={loading} />
              </TabsTrigger>
              <TabsTrigger value="recurring" className="rounded-md px-2 text-[13px] sm:px-3">
                Recurring
                <TabCount value={recurringTemplates.length} loading={loading} />
              </TabsTrigger>
            </TabsList>
            <p className="px-1 text-xs text-muted-foreground">Ordered by the date money was due or spent</p>
          </div>

          <TabsContent value="payments">
            {loading ? (
              <TableSkeleton rows={5} />
            ) : rentPayments && rentPayments.length > 0 ? (
              <div className="border-b border-border/60 bg-transparent">
                <ul className="divide-y divide-border/60 sm:hidden">
                  {rentPayments.map((payment: any) => (
                    <li key={payment.id} className="flex items-start gap-3 px-3 py-3">
                      <span className={cn("mt-1 h-8 w-1 shrink-0 rounded-full", payment.status === "paid" || payment.status === "completed" ? "bg-success" : payment.status === "overdue" ? "bg-destructive" : "bg-warning")} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-foreground">{tenantName(payment.tenants)}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{payment.properties?.name || "—"}{payment.property_units?.unit_code ? ` · Unit ${payment.property_units.unit_code}` : ""}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <StatusPill tone={paymentTone(payment.status)} dot>{payment.status || "unrecorded"}</StatusPill>
                          <span className="text-[11px] text-muted-foreground">{formatDate(payment.due_date)}</span>
                        </div>
                        <p className="mt-1.5 text-[15px] font-semibold tabular text-foreground">{formatCurrency(payment.amount)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden w-full overflow-hidden sm:block">
                  <table className="pd-table w-full">
                    <thead>
                      <tr>
                        <th>Tenant</th>
                      <th className="hidden sm:table-cell">Property</th>
                      <th className="hidden md:table-cell">Due</th>
                      <th>Status</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rentPayments.map((payment: any) => (
                      <tr key={payment.id}>
                        <td className="font-medium text-foreground"><span className="inline-flex items-center gap-2"><span className={cn("h-3 w-1 shrink-0 rounded-full", payment.status === "paid" || payment.status === "completed" ? "bg-success" : payment.status === "overdue" ? "bg-destructive" : "bg-warning")} aria-hidden="true" />{tenantName(payment.tenants)}</span></td>
                        <td className="hidden text-muted-foreground sm:table-cell">{payment.properties?.name || "—"}{payment.property_units?.unit_code ? ` · Unit ${payment.property_units.unit_code}` : ""}</td>
                        <td className="hidden text-muted-foreground md:table-cell">{formatDate(payment.due_date)}</td>
                        <td>
                          <StatusPill tone={paymentTone(payment.status)} dot>
                            {payment.status || "unrecorded"}
                          </StatusPill>
                        </td>
                        <td className="text-right font-medium tabular text-foreground">
                          {formatCurrency(payment.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </div>
            ) : (
              <EmptyBlock
                icon={Receipt}
                title="No rent payments this month"
                description="Payments and upcoming dues."
                actionHref="/dashboard/finances/payments/new"
                actionLabel="Record a payment"
              />
            )}
          </TabsContent>

          <TabsContent value="expenses">
            {loading ? (
              <TableSkeleton rows={5} />
            ) : expenses && expenses.length > 0 ? (
              <div className="border-b border-border/60 bg-transparent">
                <ul className="divide-y divide-border/60 sm:hidden">
                  {expenses.map((expense: any) => (
                    <li key={expense.id} className="flex items-start gap-3 px-3 py-3">
                      <span className="mt-1 h-8 w-1 shrink-0 rounded-full bg-muted" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-foreground">{expense.description}</p>
                        {expense.vendor ? <p className="truncate text-[11px] text-muted-foreground">{expense.vendor}</p> : null}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] capitalize text-muted-foreground">{expense.category || "—"}</span>
                          <span className="text-[11px] text-muted-foreground">{expense.properties?.name || "General"}{expense.property_units?.unit_code ? ` · Unit ${expense.property_units.unit_code}` : ""}</span>
                          <span className="text-[11px] text-muted-foreground">{formatDate(expense.expense_date)}</span>
                          {expense.is_recurring ? <StatusPill tone="brand"><Repeat className="size-3" strokeWidth={2.2} />{expense.recurring_frequency || "recurring"}</StatusPill> : null}
                        </div>
                        <p className="mt-1.5 text-[15px] font-semibold tabular text-foreground">{formatCurrency(expense.amount)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden w-full overflow-hidden sm:block">
                  <table className="pd-table w-full">
                    <thead>
                      <tr>
                        <th>Expense</th>
                      <th>Category</th>
                      <th className="hidden sm:table-cell">Property</th>
                      <th className="hidden md:table-cell">Date</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((expense: any) => (
                      <tr key={expense.id}>
                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">{expense.description}</span>
                            {expense.is_recurring ? (
                              <StatusPill tone="brand">
                                <Repeat className="size-3" strokeWidth={2.2} />
                                {expense.recurring_frequency || "recurring"}
                              </StatusPill>
                            ) : null}
                            {expense.parent_recurring_id ? (
                              <StatusPill tone="neutral">generated</StatusPill>
                            ) : null}
                          </div>
                          {expense.vendor ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">{expense.vendor}</p>
                          ) : null}
                        </td>
                        <td className="capitalize text-muted-foreground">{expense.category || "—"}</td>
                        <td className="hidden text-muted-foreground sm:table-cell">{expense.properties?.name || "General"}{expense.property_units?.unit_code ? ` · Unit ${expense.property_units.unit_code}` : ""}</td>
                        <td className="hidden text-muted-foreground md:table-cell">{formatDate(expense.expense_date)}</td>
                        <td className="text-right font-medium tabular text-foreground">
                          {formatCurrency(expense.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </div>
            ) : (
              <EmptyBlock
                icon={Receipt}
                title="No expenses this month"
                description="Costs with an expense date in the current month are listed here."
                actionHref="/dashboard/finances/expenses/new"
                actionLabel="Add an expense"
              />
            )}
          </TabsContent>

          <TabsContent value="recurring" className="p-5">
            {loading ? <TableSkeleton rows={3} /> : <RecurringExpensesPanel templates={recurringTemplates} />}
          </TabsContent>
        </Tabs>
      </Panel>

      <LateFeePolicyCard />
    </div>
  )
}
