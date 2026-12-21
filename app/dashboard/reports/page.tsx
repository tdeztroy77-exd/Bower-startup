import Link from "next/link"
import { ArrowUpRight, Building2, CircleDollarSign, Download, FileText, Percent, Receipt, Wrench } from "lucide-react"
import { createClient } from "@/lib/supabase/server"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { StatCard } from "@/components/dashboard/stat-card"
import { StatusPill } from "@/components/dashboard/status-pill"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { formatCurrency, formatCompactNumber } from "@/lib/utils"
import { buildPortfolioAnalytics } from "@/lib/analytics/portfolio"
import { OwnerStatementButton } from "@/components/owner-statement-button"
import { ReportCharts } from "./charts"

type PortfolioOption = { id: string; name: string; company_id: string | null; status: string }
type PortfolioPropertyLink = { property_id: string }

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ months?: string; portfolio_id?: string }>
}) {
  const params = await searchParams
  const months = Math.max(3, Math.min(Number(params.months) || 6, 12))
  const requestedPortfolioId = params.portfolio_id || null
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return <div className="py-16 text-center text-sm text-muted-foreground">Sign in to view reports.</div>
  }

  const portfolioOptionsResult = await supabase
    .from("property_portfolios")
    .select("id, name, company_id, status")
    .eq("status", "active")
    .order("name", { ascending: true })
  const portfolioOptions: PortfolioOption[] = portfolioOptionsResult.error ? [] : (portfolioOptionsResult.data ?? []) as PortfolioOption[]
  const selectedPortfolio = portfolioOptions.find((portfolio: PortfolioOption) => portfolio.id === requestedPortfolioId) ?? null

  if (requestedPortfolioId && !selectedPortfolio) {
    return <div className="py-16 text-center text-sm text-muted-foreground">That portfolio is not available in your current workspace.</div>
  }

  const portfolioLinksResult = selectedPortfolio
    ? await supabase.from("property_portfolio_properties").select("property_id").eq("portfolio_id", selectedPortfolio.id)
    : null
  if (portfolioLinksResult?.error) {
    return <div className="py-16 text-center text-sm text-muted-foreground">Could not load the selected portfolio's property links.</div>
  }
  const portfolioPropertyIds = ((portfolioLinksResult?.data ?? []) as PortfolioPropertyLink[]).map((link: PortfolioPropertyLink) => link.property_id)
  const scopedPropertyIds = portfolioPropertyIds.length ? portfolioPropertyIds : ["00000000-0000-0000-0000-000000000000"]

  const now = new Date()
  const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1))
  const rentQuery = supabase
    .from("rent_payments")
    .select("id, amount, status, due_date, payment_date, paid_date, property_id, tenant_id, payment_method")
    .gte("due_date", windowStart.toISOString().slice(0, 10))
  const expensesQuery = supabase
    .from("expenses")
    .select("amount, category, expense_date")
    .gte("expense_date", windowStart.toISOString().slice(0, 10))
  const propertiesQuery = supabase.from("properties").select("id, name, status")
  const tenantsQuery = supabase
    .from("tenants")
    .select("id, full_name, first_name, last_name, property_id, status, lease_end_date")
  const maintenanceQuery = supabase
    .from("maintenance_requests")
    .select("id, priority, status, created_at, completed_date")
  const documentsQuery = supabase.from("documents").select("id, expiry_date").not("expiry_date", "is", null)
  const recurringQuery = supabase.from("expenses").select("id", { count: "exact", head: true }).eq("is_recurring", true)

  if (selectedPortfolio) {
    rentQuery.in("property_id", scopedPropertyIds)
    expensesQuery.in("property_id", scopedPropertyIds)
    propertiesQuery.in("id", scopedPropertyIds)
    tenantsQuery.in("property_id", scopedPropertyIds)
    maintenanceQuery.in("property_id", scopedPropertyIds)
    documentsQuery.in("property_id", scopedPropertyIds)
    recurringQuery.in("property_id", scopedPropertyIds)
  } else {
    rentQuery.eq("user_id", user.id)
    expensesQuery.eq("user_id", user.id)
    propertiesQuery.eq("user_id", user.id)
    tenantsQuery.eq("user_id", user.id)
    maintenanceQuery.eq("user_id", user.id)
    documentsQuery.eq("user_id", user.id)
    recurringQuery.eq("user_id", user.id)
  }

  const [rent, expenses, properties, tenants, maintenance, documents, recurring] = await Promise.all([
    rentQuery, expensesQuery, propertiesQuery, tenantsQuery, maintenanceQuery, documentsQuery, recurringQuery,
  ])

  const safeTenants = (tenants.data || []).map((tenant: Record<string, unknown>) => decryptRow("tenants", tenant))

  const analytics = buildPortfolioAnalytics({
    rent: (rent.data || []) as any[],
    expenses: (expenses.data || []) as any[],
    properties: (properties.data || []) as any[],
    tenants: safeTenants as any[],
    maintenance: (maintenance.data || []) as any[],
    documents: (documents.data || []) as any[],
    leases: (safeTenants as any[]).map((tenant) => ({
      id: tenant.id,
      lease_end_date: tenant.lease_end_date,
      status: tenant.status,
    })),
    months,
    now,
  })
  analytics.automationCoverage.recurringExpenses = recurring.count || 0

  const trend = analytics.collectionTrend
  const previous = trend.length > 1 ? trend[trend.length - 2] : null
  const latest = trend[trend.length - 1]
  const collectedChange = previous && previous.collected > 0
    ? Math.round(((latest.collected - previous.collected) / previous.collected) * 100)
    : null
  const periodLabel = `${months}-month view${selectedPortfolio ? ` · ${selectedPortfolio.name}` : ""}`

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={`Reports · ${periodLabel}`}
        title="Analytics"
        description={selectedPortfolio ? `Performance and arrears for ${selectedPortfolio.name}. Figures remain limited by property-service permissions.` : "Portfolio performance and arrears."}
        actions={
          <>
            <div className="hidden items-center gap-1 border-b border-border/60 bg-transparent p-0.5 sm:flex">
              {[3, 6, 12].map((option) => (
                <Link
                  key={option}
                  href={`/dashboard/reports?months=${option}${selectedPortfolio ? `&portfolio_id=${selectedPortfolio.id}` : ""}`}
                  className={
                    option === months
                      ? "rounded-md bg-secondary px-2.5 py-1 text-[11.5px] font-semibold text-secondary-foreground"
                      : "rounded-md px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
                  }
                >
                  {option}m
                </Link>
              ))}
            </div>
            {!selectedPortfolio ? (
              <OwnerStatementButton
                properties={((properties.data || []) as any[]).map((row) => ({ id: row.id, name: row.name }))}
              />
            ) : null}
            {!selectedPortfolio ? <Link
              href="/api/export?format=csv"
              className="inline-flex h-9 items-center gap-1.5 border-b border-border/60 bg-transparent px-3 text-[12px] font-medium text-foreground hover:border-primary/30 hover:text-primary"
            >
              <Download className="size-3.5" /> Export
            </Link> : null}
            <form action="/dashboard/reports" method="get" className="flex items-center gap-1.5">
              <input type="hidden" name="months" value={months} />
              <select name="portfolio_id" defaultValue={selectedPortfolio?.id ?? ""} aria-label="Filter reports by portfolio" className="h-9 max-w-[170px] border-b border-border/60 bg-transparent px-2 text-xs">
                <option value="">All my properties</option>
                {portfolioOptions.map((portfolio: PortfolioOption) => <option key={portfolio.id} value={portfolio.id}>{portfolio.name}</option>)}
              </select>
              <button type="submit" className="h-9 border-b border-border/60 bg-transparent px-2.5 text-xs font-medium hover:text-primary">Apply</button>
            </form>
          </>
        }
      />

      <div className="border-y border-border/60 bg-border/60 grid grid-cols-2 gap-px sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Collected this month"
          value={formatCurrency(analytics.cashflow.collected)}
          icon={CircleDollarSign}
          hint="vs last month"
          trend={
            collectedChange === null
              ? undefined
              : {
                  value: `${collectedChange >= 0 ? "+" : ""}${collectedChange}%`,
                  direction: collectedChange >= 0 ? "up" : "down",
                  tone: collectedChange >= 0 ? "positive" : "negative",
                }
          }
        />
        <StatCard
          label="Collection rate"
          value={`${analytics.cashflow.collectRate}%`}
          icon={Percent}
          hint={`${formatCurrency(analytics.cashflow.outstanding)} outstanding`}
        />
        <StatCard
          label="Outstanding rent"
          value={formatCurrency(analytics.arrearsAging.reduce((sum, bucket) => sum + bucket.amount, 0))}
          icon={Receipt}
          href="/dashboard/finances"
          hint={`${analytics.tenantsAtRisk.length} tenant${analytics.tenantsAtRisk.length === 1 ? "" : "s"} with arrears`}
        />
        <StatCard
          label="Net this month"
          value={formatCurrency(analytics.cashflow.net)}
          icon={Building2}
          hint={`${formatCurrency(analytics.cashflow.expenses)} expenses`}
        />
      </div>

      <ReportCharts analytics={analytics} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Portfolio concentration"
          description="Outstanding rent by property, most exposed first"
          action={
            <Link href="/dashboard/properties" className="text-[11.5px] font-medium text-muted-foreground hover:text-primary">
              All properties
            </Link>
          }
          bodyClassName="p-0"
        >
          {analytics.topProperties.length === 0 ? (
            <EmptyBlock title="No property activity" description="Add properties and payments to see concentration." className="py-10" />
          ) : (
            <div className="overflow-x-auto">
              <table className="pd-table">
                <thead>
                  <tr>
                    <th>Property</th>
                    <th className="text-right">Collected</th>
                    <th className="text-right">Outstanding</th>
                    <th>Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.topProperties.map((property) => (
                    <tr key={property.id}>
                      <td className="max-w-[180px] truncate text-[12.5px] font-medium text-foreground">{property.name}</td>
                      <td className="text-right text-[12.5px] tabular text-muted-foreground">{formatCompactNumber(property.collected)}</td>
                      <td className="text-right text-[12.5px] tabular font-semibold text-foreground">{formatCompactNumber(property.outstanding)}</td>
                      <td>
                        <StatusPill tone={property.collectRate >= 90 ? "success" : property.collectRate >= 70 ? "warning" : "danger"} dot>
                          {property.collectRate}%
                        </StatusPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          title="Tenants to call"
          description="Highest outstanding balance, oldest debt first"
          action={
            <Link href="/dashboard/tenants" className="text-[11.5px] font-medium text-muted-foreground hover:text-primary">
              All tenants
            </Link>
          }
          bodyClassName="p-0"
        >
          {analytics.tenantsAtRisk.length === 0 ? (
            <EmptyBlock title="No tenant arrears" description="Every active invoice is settled." className="py-10" />
          ) : (
            <div className="overflow-x-auto">
              <table className="pd-table">
                <thead>
                  <tr>
                    <th>Tenant</th>
                    <th>Property</th>
                    <th className="text-right">Owed</th>
                    <th>Age</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.tenantsAtRisk.map((tenant) => (
                    <tr key={tenant.id}>
                      <td className="max-w-[150px] truncate text-[12.5px] font-medium text-foreground">
                        <Link href={`/dashboard/tenants/${tenant.id}`} className="hover:text-primary">
                          {tenant.name}
                        </Link>
                      </td>
                      <td className="max-w-[130px] truncate text-[12px] text-muted-foreground">{tenant.property || "—"}</td>
                      <td className="text-right text-[12.5px] font-semibold tabular text-foreground">{formatCurrency(tenant.outstanding)}</td>
                      <td>
                        <span className={tenant.oldestDueDays > 60 ? "text-[11.5px] font-semibold text-destructive" : "text-[11.5px] text-muted-foreground"}>
                          {tenant.oldestDueDays}d
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Service delivery" description="Open work orders and how old they are">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: "Open", value: analytics.maintenance.active },
              { label: "Urgent", value: analytics.maintenance.urgent },
              { label: "Closed 30d", value: analytics.maintenance.completed30d },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-muted/40 py-3">
                <p className="text-[18px] font-semibold tabular text-foreground">{item.value}</p>
                <p className="mt-0.5 text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">{item.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 space-y-2">
            {analytics.maintenance.byPriority.map((row) => (
              <div key={row.priority} className="flex items-center gap-2 text-[12px]">
                <span className="w-16 capitalize text-muted-foreground">{row.priority}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${analytics.maintenance.active > 0 ? Math.round((row.count / analytics.maintenance.active) * 100) : 0}%`,
                    }}
                  />
                </div>
                <span className="w-6 text-right tabular text-foreground">{row.count}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 border-t border-border/70 pt-3 text-[11.5px] text-muted-foreground">
            Average age of an open request: <span className="font-semibold text-foreground">{analytics.maintenance.avgAgeDays} day{analytics.maintenance.avgAgeDays === 1 ? "" : "s"}</span>
          </p>
          <Link href="/dashboard/maintenance" className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline">
            Open the queue <ArrowUpRight className="size-3.5" />
          </Link>
        </Panel>

        <Panel title="Automation coverage" description="What is already running without you">
          <ul className="space-y-3 text-[12.5px]">
            {[
              { label: "Recurring expense templates", value: analytics.automationCoverage.recurringExpenses },
              { label: "Documents expiring in 45 days", value: analytics.automationCoverage.documentsExpiring },
              { label: "Leases ending in 60 days", value: analytics.automationCoverage.leasesExpiring },
            ].map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 border-b border-border/60 pb-2.5 last:border-0 last:pb-0">
                <span className="text-muted-foreground">{item.label}</span>
                <span className="font-semibold tabular text-foreground">{item.value}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11.5px] leading-5 text-muted-foreground">
            Expiry and reminder scans run daily. Payment reconciliation waits for you in the queue — it is the one
            thing we will not guess at.
          </p>
          <Link href="/dashboard/reconciliation" className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline">
            Review reconciliation <ArrowUpRight className="size-3.5" />
          </Link>
        </Panel>

        <Panel title="Occupancy" description="Properties by current status">
          <div className="flex items-end justify-between gap-3">
            <p className="text-[28px] font-semibold leading-none tracking-[-0.03em] tabular text-foreground">
              {analytics.occupancy.rate}%
            </p>
            <p className="text-[11.5px] text-muted-foreground">
              {analytics.occupancy.occupied} of {analytics.occupancy.total} occupied
            </p>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${analytics.occupancy.rate}%` }} />
          </div>
          <ul className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { label: "Occupied", value: analytics.occupancy.occupied },
              { label: "Vacant", value: analytics.occupancy.vacant },
              { label: "Service", value: analytics.occupancy.maintenance },
            ].map((item) => (
              <li key={item.label} className="rounded-lg bg-muted/40 py-2">
                <p className="text-[14px] font-semibold tabular text-foreground">{item.value}</p>
                <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">{item.label}</p>
              </li>
            ))}
          </ul>
          <Link href="/dashboard/properties" className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline">
            Review properties <ArrowUpRight className="size-3.5" />
          </Link>
        </Panel>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b border-border/60 bg-transparent px-4 py-3">
        <Wrench className="size-4 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-[12px] leading-5 text-muted-foreground">
          The numbers here are computed from live records. If something looks wrong, fix the record — the report
          follows automatically.
        </p>
        <Link href="/api/export?format=json" className="text-[12px] font-semibold text-primary hover:underline">
          Export JSON
        </Link>
      </div>
    </div>
  )
}
