"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Download, FileText, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { apiFetch } from "@/lib/api/client"
import { formatDate, formatFileSize } from "@/lib/utils"

type TenantDocument = {
  id: string
  name: string | null
  type: string | null
  file_url: string | null
  file_size: number | null
  mime_type: string | null
  created_at: string | null
}

export function TenantDocuments({
  tenantId,
  tenant: _tenant,
  payments: _payments,
}: {
  tenantId?: string
  tenant?: any
  payments?: unknown[]
}) {
  const [documents, setDocuments] = useState<TenantDocument[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nationalId, setNationalId] = useState("")

  useEffect(() => {
    if (!tenantId) return
    let active = true
    fetch(`/api/tenants/${tenantId}/personal-data`, { cache: "no-store" })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload) => {
        const data = payload?.data ?? payload
        const identifier = data?.identifiers?.find((item: any) => item.identifier_type === "national_id" && item.value)
        if (active) setNationalId(typeof identifier?.value === "string" ? identifier.value : "")
      })
      .catch(() => { if (active) setNationalId("") })
    return () => { active = false }
  }, [tenantId])

  const load = useCallback(async () => {
    if (!tenantId) {
      setDocuments([])
      setLoading(false)
      return
    }
    try {
      const rows = await apiFetch<TenantDocument[]>("/api/documents?tenant_id=" + encodeURIComponent(tenantId))
      setDocuments(Array.isArray(rows) ? rows : [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load tenant documents")
    } finally {
      setLoading(false)
    }
  }, [tenantId])

  useEffect(() => { void load() }, [load])

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Documents saved against this tenant record.</p>
        <Button asChild size="sm" className="h-8 rounded-lg text-xs">
          <Link href={"/dashboard/documents/upload?tenant_id=" + encodeURIComponent(tenantId || "")}>
            <Plus className="mr-1.5 size-3.5" />Add document
          </Link>
        </Button>
      </div>
      {loading ? (
        <div role="status" className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />Loading documents…
        </div>
      ) : error ? (
        <p role="alert" className="py-3 text-xs text-destructive">{error}</p>
      ) : documents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center">
          <FileText className="mx-auto size-5 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No documents saved</p>
          <p className="mt-1 text-xs text-muted-foreground">Upload a document or create one from a template saved in this workspace.</p>
        </div>
      ) : (
        <div className="divide-y divide-border/70">
          {documents.map((item) => (
            <div key={item.id} className="flex items-center gap-3 py-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <FileText className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <Link href={"/dashboard/documents/" + item.id} className="block truncate text-[13px] font-medium hover:underline">
                  {item.name || "Untitled document"}
                </Link>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {[item.type, item.created_at ? formatDate(item.created_at) : null, item.file_size ? formatFileSize(item.file_size) : null].filter(Boolean).join(" · ")}
                </p>
              </div>
              {item.file_url ? (
                <Button asChild size="sm" variant="ghost" className="h-8 rounded-lg">
                  <a href={item.file_url} target="_blank" rel="noreferrer"><Download className="size-3.5" />Open</a>
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
