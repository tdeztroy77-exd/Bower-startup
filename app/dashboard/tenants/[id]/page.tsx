"use client"

import type { ReactNode } from "react"
import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { AlertTriangle, Calendar, FileText, Pencil, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { StatusPill, statusTone } from "@/components/dashboard/status-pill"
import { MpesaPayButton } from "@/components/mpesa-pay-button"
import { formatCurrency, formatDate, tenantName } from "@/lib/utils"

// Secondary tools are split from the first paint. They have no skeleton or
// blurred placeholder: the page remains crisp and these sections appear when
// their own code is ready.
const TenantDocuments = dynamic(
  () => import("@/components/tenant-documents").then((module) => module.TenantDocuments),
  { loading: () => null },
)
const TenantPortalCard = dynamic(
  () => import("@/components/tenant-portal-card").then((module) => module.TenantPortalCard),
  { loading: () => null },
)
const TenantSmsCard = dynamic(
  () => import("@/components/tenant-sms-card").then((module) => module.TenantSmsCard),
  { loading: () => null },
)
const TenantSignatures = dynamic(
  () => import("@/components/tenant-signatures").then((module) => module.TenantSignatures),
  { loading: () => null },
)

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(110px,0.7fr)_minmax(0,1.3fr)] gap-4 border-b border-border/50 py-3 last:border-0 sm:grid-cols-[180px_minmax(0,1fr)]">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] font-medium text-foreground sm:text-left">{children}</dd>
    </div>
  )
}

function Section({ title, description, children, action }: {
  title: string
  description?: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className="min-w-0 border-t border-border/70 pt-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-[-0.01em]">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

function LazyMount({ children }: { children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const node = containerRef.current
    if (!node) return
    if (typeof IntersectionObserver === "undefined") {
      setReady(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setReady(true)
        observer.disconnect()
      }
    }, { rootMargin: "320px 0px" })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return <div ref={containerRef} className="min-h-8">{ready ? children : null}</div>
}

export default function TenantPage() {
  const params = useParams<{ id: string }>()
  const [tenant, setTenant] = useState<any>(null)
  const [recentPayments, setRecentPayments] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let active = true
    const fetchData = async () => {
      try {
        const [tenantResponse, paymentsResponse] = await Promise.all([
          fetch(`/api/tenants/${params.id}`, { cache: "no-store" }),
          fetch(`/api/payments?tenant_id=${encodeURIComponent(params.id)}&order_by=due_date&limit=5`, { cache: "no-store" }),
        ])
        if (tenantResponse.status === 404) {
          if (active) setNotFound(true)
          return
        }
        const tenantData = await tenantResponse.json()
        if (!tenantResponse.ok) throw new Error(tenantData.error || "Failed to load tenant")
        const paymentData = paymentsResponse.ok ? await paymentsResponse.json() : []
        if (!active) return
        setTenant(tenantData)
        setRecentPayments(Array.isArray(paymentData) ? paymentData : [])
      } catch (error) {
        console.error("[bower] fetch tenant error", error)
        if (active) setNotFound(true)
      } finally {
        if (active) setLoading(false)
      }
    }
    if (params?.id) void fetchData()
    return () => { active = false }
  }, [params?.id])

  if (loading) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="py-8 text-sm text-muted-foreground">
        Loading tenant workspace…
      </div>
    )
  }

  if (notFound || !tenant) {
    return (
      <EmptyBlock
        icon={Users}
        title="Tenant not found"
        description="It may have been removed, or the link is out of date."
        actionHref="/dashboard/tenants"
        actionLabel="Back to tenants"
      />
    )
  }

  const endDate = tenant.lease_end_date ? new Date(tenant.lease_end_date) : null
  const daysUntilExpiry = endDate
    ? Math.ceil((endDate.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))
    : null
  const leaseExpiringSoon = daysUntilExpiry !== null && daysUntilExpiry <= 30 && daysUntilExpiry > 0
  const lastPaid = recentPayments.find((payment) => payment.paid_date)
  const rent = tenant.monthly_rent
  const propertyName = tenant.properties?.name || "Not assigned"
  const unitName = tenant.property_units?.unit_code || tenant.property_units?.name

  return (
    <div className="dashboard-page-enter space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">
              {tenant.tenant_type === "organisation" ? "Organisation tenant" : "Individual tenant"}
            </p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[38px]">{tenantName(tenant)}</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              {tenant.properties?.name ? `${tenant.properties.name}${unitName ? ` · Unit ${unitName}` : ""}` : "Tenant workspace"}
            </p>
            <p className="mt-1 text-[11.5px] text-white/45">Reference · {String(tenant.id).slice(0, 8).toUpperCase()}</p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <StatusPill tone={statusTone(tenant.status)} dot className="bg-white/10 text-white border-white/20">
                {tenant.status || "unknown"}
              </StatusPill>
              {leaseExpiringSoon ? <StatusPill tone="danger" className="bg-white/10 text-white border-white/20"><AlertTriangle className="size-3" />Lease ends in {daysUntilExpiry} days</StatusPill> : null}
              <Button asChild size="sm" className="rounded-lg bg-white text-[#0a0a0a] hover:bg-white/90">
                <Link href={`/dashboard/tenants/${tenant.id}/personal`}><Pencil className="mr-1.5 size-3.5" />Personal details</Link>
              </Button>
              <MpesaPayButton
                tenantId={tenant.id}
                defaultAmount={Number(tenant.monthly_rent || 0)}
                defaultPhone={tenant.phone || undefined}
              />
              <Link href={`/dashboard/tenants/${tenant.id}/household`} className="inline-flex items-center gap-1.5 text-xs font-medium text-white/80 hover:text-white hover:underline">
                <Users className="size-3.5" /> Household & occupants
              </Link>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-3 lg:min-w-[360px]">
            {[
              { label: "Monthly rent", value: rent != null && rent !== "" ? formatCurrency(rent) : "—" },
              { label: "Deposit", value: tenant.deposit_amount ? formatCurrency(tenant.deposit_amount) : "—" },
              { label: "Since", value: formatDate(tenant.created_at) },
            ].map((metric) => (
              <div key={metric.label} className="bg-[#0a0a0a] px-4 py-3.5">
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">{metric.label}</dt>
                <dd className="mt-1.5 text-[16px] font-semibold leading-none tabular text-white">{metric.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <Section title="Current tenancy" description="The active rental arrangement linked to this tenant.">
        <dl>
          <DetailRow label="Property">{propertyName}</DetailRow>
          <DetailRow label="Unit">{unitName ? `Unit ${unitName}` : "No separate unit assigned"}</DetailRow>
          <DetailRow label="Lease period">
            {tenant.lease_start_date ? formatDate(tenant.lease_start_date) : "Not set"}
            {" – "}
            {tenant.lease_end_date ? formatDate(tenant.lease_end_date) : "Open-ended"}
          </DetailRow>
          <DetailRow label="Monthly rent">{rent != null && rent !== "" ? <span className="tabular-nums">{formatCurrency(rent)}</span> : "Not set"}</DetailRow>
          <DetailRow label="Deposit held">{tenant.deposit_amount ? <span className="tabular-nums">{formatCurrency(tenant.deposit_amount)}</span> : "Not recorded"}</DetailRow>
          <DetailRow label="Tenant since">{formatDate(tenant.created_at)}</DetailRow>
        </dl>
      </Section>

      <Section title="Contact details" description="Primary communication details. Sensitive identity information stays in Personal details." action={
        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs"><Link href={`/dashboard/tenants/${tenant.id}/personal`}>Contact details</Link></Button>
      }>
        <dl>
          <DetailRow label="Email">{tenant.email ? <a href={`mailto:${tenant.email}`} className="text-primary hover:underline break-all">{tenant.email}</a> : "Not provided"}</DetailRow>
          <DetailRow label="Phone">{tenant.phone ? <a href={`tel:${tenant.phone}`} className="text-primary hover:underline">{tenant.phone}</a> : "Not provided"}</DetailRow>
          <DetailRow label="Identity type">{tenant.tenant_type === "organisation" ? "Organisation" : "Individual"}</DetailRow>
        </dl>
      </Section>

      <Section title="Financial position" description="A concise view of the tenant's recorded rent activity.">
        <dl>
          <DetailRow label="Monthly rent">{rent != null && rent !== "" ? <span className="tabular-nums">{formatCurrency(rent)}</span> : "Not set"}</DetailRow>
          <DetailRow label="Deposit held">{tenant.deposit_amount ? <span className="tabular-nums">{formatCurrency(tenant.deposit_amount)}</span> : "Not recorded"}</DetailRow>
          <DetailRow label="Last payment">{lastPaid ? <span className="tabular-nums">{formatCurrency(lastPaid.amount)} · {formatDate(lastPaid.paid_date)}</span> : "No payment recorded"}</DetailRow>
          <DetailRow label="Payment records">{recentPayments.length ? `Latest ${recentPayments.length} records shown below` : "No rent payments recorded"}</DetailRow>
        </dl>
      </Section>

      <Section title="Recent rent payments" description="The latest rent records associated with this tenant." action={
        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs"><Link href="/dashboard/finances">Open finances</Link></Button>
      }>
        {recentPayments.length > 0 ? (
          <div className="overflow-x-auto border-y border-border/60">
            <table className="w-full min-w-[560px] text-left">
              <thead><tr className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2.5">Amount</th><th className="px-3 py-2.5">Due date</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5 text-right">Paid date</th>
              </tr></thead>
              <tbody>{recentPayments.map((payment) => (
                <tr key={payment.id} className="border-t border-border/50">
                  <td className="px-3 py-3 text-[13px] font-semibold tabular-nums">{formatCurrency(payment.amount)}</td>
                  <td className="px-3 py-3 text-xs tabular-nums text-muted-foreground">{formatDate(payment.due_date)}</td>
                  <td className="px-3 py-3"><StatusPill tone={statusTone(payment.status)} dot>{payment.status || "unknown"}</StatusPill></td>
                  <td className="px-3 py-3 text-right text-xs tabular-nums text-muted-foreground">{payment.paid_date ? formatDate(payment.paid_date) : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <div className="flex items-start gap-3 border-y border-border/60 py-5">
            <Calendar className="mt-0.5 size-4 text-muted-foreground" />
            <div><p className="text-sm font-medium">No payment history</p><p className="mt-1 text-xs text-muted-foreground">Rent payments recorded against this tenant will appear here.</p></div>
          </div>
        )}
      </Section>

      <Section title="Documents & agreements" description="Files, tenant portal access and electronic signatures.">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0 border-b border-border/50 pb-5 lg:border-b-0 lg:pb-0">
            <h3 className="mb-3 text-xs font-semibold text-foreground">Tenant portal</h3>
            <LazyMount><TenantPortalCard tenantId={tenant.id} /></LazyMount>
          </div>
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold"><FileText className="size-3.5" /> Documents</div>
            <LazyMount><TenantDocuments tenant={tenant} payments={recentPayments} tenantId={tenant.id} /></LazyMount>
          </div>
        </div>
      </Section>

      <Section title="Communications" description="Reminders and signed-document activity.">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0 border-b border-border/50 pb-5 lg:border-b-0 lg:pb-0">
            <h3 className="mb-3 text-xs font-semibold">SMS reminders</h3>
            <LazyMount><TenantSmsCard tenantId={tenant.id} /></LazyMount>
          </div>
          <div className="min-w-0">
            <h3 className="mb-3 text-xs font-semibold">Electronic signatures</h3>
            <LazyMount><TenantSignatures tenantId={tenant.id} /></LazyMount>
          </div>
        </div>
      </Section>

      {tenant.notes ? (
        <Section title="Internal notes" description="Private notes visible to authorised workspace members.">
          <p className="whitespace-pre-wrap border-y border-border/60 py-3 text-[13px] leading-6 text-muted-foreground">{tenant.notes}</p>
        </Section>
      ) : null}
    </div>
  )
}
