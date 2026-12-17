"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ClipboardList, Plus, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { StatusPill } from "@/components/dashboard/status-pill"
import { SearchInput } from "@/components/search-input"
import { formatDate } from "@/lib/utils"

type ApplicationStatus =
  | "draft" | "submitted" | "in_review" | "information_required" | "screening"
  | "offer_pending" | "offer_accepted" | "offer_declined" | "rejected"
  | "withdrawn" | "expired" | "converted"

type ApplicationRow = {
  id: string
  application_reference: string
  status: ApplicationStatus
  source: string
  property_id: string
  unit_id: string | null
  requested_move_in_date: string | null
  assigned_reviewer_id: string | null
  submitted_at: string | null
  created_at: string
  property?: { name: string; address?: string | null; city?: string | null; county?: string | null } | null
  unit?: { unit_code?: string | null; name?: string | null } | null
}

const PAGE_SIZE = 25
const filters: Array<{ label: string; value: ApplicationStatus | "all" }> = [
  { label: "All", value: "all" },
  { label: "Draft", value: "draft" },
  { label: "Submitted", value: "submitted" },
  { label: "In review", value: "in_review" },
  { label: "Info required", value: "information_required" },
  { label: "Screening", value: "screening" },
  { label: "Offer pending", value: "offer_pending" },
  { label: "Accepted", value: "offer_accepted" },
  { label: "Declined", value: "offer_declined" },
  { label: "Rejected", value: "rejected" },
  { label: "Withdrawn", value: "withdrawn" },
  { label: "Expired", value: "expired" },
  { label: "Converted", value: "converted" },
]

function statusLabel(status: string) {
  return status.replaceAll("_", " ")
}

function applicationTone(status: string): "success" | "warning" | "danger" | "info" | "neutral" | "brand" {
  if (["converted", "offer_accepted"].includes(status)) return "success"
  if (["information_required", "screening", "offer_pending"].includes(status)) return "warning"
  if (["rejected", "withdrawn", "offer_declined", "expired"].includes(status)) return "danger"
  if (["submitted", "in_review"].includes(status)) return "info"
  return "neutral"
}

export default function ApplicationsPage() {
  const [applications, setApplications] = useState<ApplicationRow[]>([])
  const [status, setStatus] = useState<ApplicationStatus | "all">("all")
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError(null)
      const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) })
      if (status !== "all") params.set("status", status)
      try {
        const response = await fetch(`/api/applications?${params.toString()}`, { cache: "no-store" })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || "Applications could not be loaded.")
        if (!active) return
        setApplications(result.data ?? [])
        setTotal(result.total ?? 0)
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Applications could not be loaded.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [page, status])

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return applications
    return applications.filter((application) => [
      application.application_reference,
      application.property?.name,
      application.property?.address,
      application.property?.city,
      application.property?.county,
      application.unit?.unit_code,
      application.unit?.name,
      application.source,
    ].some((value) => String(value ?? "").toLowerCase().includes(term)))
  }, [applications, query])

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="space-y-5">
      <h1 className="sr-only">Rental applications</h1>
      <PageHeader
        description="Applications, screening and leasing decisions across your portfolio."
        actions={
          <Button asChild size="sm">
            <Link href="/dashboard/tenants/applications/new"><Plus className="size-4" />New application</Link>
          </Button>
        }
      />

      {error ? (
        <div role="alert" className="border-y border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div>
      ) : null}

      <div className="space-y-3 border-y border-border/70 py-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter applications by status">
          {filters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={status === filter.value}
              onClick={() => { setStatus(filter.value); setPage(1) }}
              className={status === filter.value
                ? "rounded-md bg-primary/10 px-2.5 py-1.5 text-[11px] font-semibold text-primary"
                : "rounded-md px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput value={query} onChange={setQuery} placeholder="Search reference, property or unit…" className="w-full sm:max-w-[340px]" />
          <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground sm:justify-end">
            <span className="tabular-nums">{filtered.length} shown · {total} total</span>
            <button type="button" onClick={() => { setPage(1); setQuery("") }} className="inline-flex items-center gap-1.5 hover:text-foreground">
              <RefreshCw className="size-3.5" />Reset view
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <p role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">Loading applications…</p>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-y border-border/70 py-16 text-center">
          <ClipboardList className="mb-3 size-6 text-muted-foreground" />
          <p className="text-sm font-semibold">{total === 0 ? "No applications yet" : "No matching applications"}</p>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {total === 0 ? "Start an application against one of your properties or units." : "Try another reference, property or status filter."}
          </p>
          {total === 0 ? (
            <Button asChild size="sm" className="mt-4"><Link href="/dashboard/tenants/applications/new"><Plus className="size-4" />New application</Link></Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-x-auto border-b border-border/70">
          <table className="w-full min-w-[850px] text-left">
            <thead>
              <tr className="border-b border-border/70 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                <th className="px-3 py-3">Application</th>
                <th className="px-3 py-3">Property / unit</th>
                <th className="px-3 py-3">Stage</th>
                <th className="px-3 py-3">Move-in requested</th>
                <th className="px-3 py-3">Received</th>
                <th className="px-3 py-3">Reviewer</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((application) => (
                <tr key={application.id} className="border-b border-border/50 last:border-0 transition-colors hover:bg-muted/30">
                  <td className="px-3 py-3.5">
                    <Link href={`/dashboard/tenants/applications/${application.id}`} className="text-[13px] font-semibold text-foreground hover:text-primary">
                      {application.application_reference}
                    </Link>
                    <p className="mt-0.5 text-[11px] text-muted-foreground capitalize">{application.source.replaceAll("_", " ")}</p>
                  </td>
                  <td className="px-3 py-3.5">
                    <p className="text-[13px]">{application.property?.name || "Property unavailable"}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {application.unit?.unit_code ? `Unit ${application.unit.unit_code}` : application.unit?.name || "No unit selected"}
                    </p>
                  </td>
                  <td className="px-3 py-3.5">
                    <StatusPill tone={applicationTone(application.status)} dot>{statusLabel(application.status)}</StatusPill>
                  </td>
                  <td className="px-3 py-3.5 text-xs tabular-nums text-muted-foreground">{formatDate(application.requested_move_in_date)}</td>
                  <td className="px-3 py-3.5 text-xs tabular-nums text-muted-foreground">{formatDate(application.submitted_at || application.created_at)}</td>
                  <td className="px-3 py-3.5 text-xs text-muted-foreground">{application.assigned_reviewer_id ? "Assigned" : "Unassigned"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-border/70 pt-3">
        <p className="text-xs tabular-nums text-muted-foreground">Page {page} of {pageCount}</p>
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>
            <ChevronLeft className="size-4" />Previous
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={page >= pageCount || loading} onClick={() => setPage((value) => value + 1)}>
            Next<ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
