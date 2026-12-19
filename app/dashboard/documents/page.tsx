"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { CalendarClock, Download, Eye, FileText, FileWarning, Files, ImageIcon, Loader2, Plus, Settings2, Layers } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { StatCard } from "@/components/dashboard/stat-card"
import { StatusPill } from "@/components/dashboard/status-pill"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { apiFetch } from "@/lib/api/client"
import { formatDate, formatFileSize, tenantName } from "@/lib/utils"

interface DocumentRow {
  id: string
  name: string | null
  type: string | null
  file_url: string | null
  file_size: number | null
  mime_type: string | null
  notes: string | null
  expiry_date: string | null
  reminder_days_before: number | null
  created_at: string | null
  current_version?: { id: string; content_format?: string | null; version_number?: number } | null
  properties?: { name?: string | null; address?: string | null } | null
  tenants?: { full_name?: string | null; first_name?: string | null; last_name?: string | null } | null
}

function daysUntil(dateStr?: string | null): number | null {
  if (!dateStr) return null
  const target = new Date(dateStr)
  if (Number.isNaN(target.getTime())) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const expiry = new Date(target.getFullYear(), target.getMonth(), target.getDate())
  return Math.round((expiry.getTime() - today.getTime()) / 86400000)
}

function ExpiryCell({ document }: { document: DocumentRow }) {
  const days = daysUntil(document.expiry_date)
  if (days === null) return <span className="text-xs text-muted-foreground">—</span>
  if (days < 0) return (
    <div className="flex flex-col items-start gap-1">
      <StatusPill tone="danger" dot>Expired</StatusPill>
      <span className="text-[11px] text-muted-foreground tabular">{formatDate(document.expiry_date)}</span>
    </div>
  )
  const window = document.reminder_days_before ?? 0
  if (days <= window) return (
    <div className="flex flex-col items-start gap-1">
      <StatusPill tone="warning" dot>{days === 0 ? "Expires today" : days + " days left"}</StatusPill>
      <span className="text-[11px] text-muted-foreground tabular">{formatDate(document.expiry_date)}</span>
    </div>
  )
  return <span className="text-[13px] text-muted-foreground tabular">{formatDate(document.expiry_date)}</span>
}

function FileIcon({ mimeType }: { mimeType?: string | null }) {
  return mimeType?.startsWith("image/")
    ? <ImageIcon className="size-4" strokeWidth={1.9} />
    : <FileText className="size-4" strokeWidth={1.9} />
}

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    apiFetch<DocumentRow[]>("/api/documents")
      .then((data) => setDocuments(Array.isArray(data) ? data : []))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load workspace documents"))
      .finally(() => setLoading(false))
  }, [])

  const expiringSoon = documents.filter((doc) => {
    const days = daysUntil(doc.expiry_date)
    return days !== null && days >= 0 && days <= (doc.reminder_days_before ?? 0)
  })
  const expired = documents.filter((doc) => {
    const days = daysUntil(doc.expiry_date)
    return days !== null && days < 0
  })

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Vault"
        title="Documents"
        description="Files and editable documents saved in this workspace."
        actions={
          <>
            <Button asChild size="sm" variant="outline" className="rounded-lg">
              <Link href="/dashboard/templates"><Layers />Templates</Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="rounded-lg">
              <Link href="/dashboard/documents/settings"><Settings2 />Settings</Link>
            </Button>
            <Button asChild size="sm" className="rounded-lg">
              <Link href="/dashboard/documents/upload"><Plus />Add document</Link>
            </Button>
          </>
        }
      />

      {error ? <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/[0.05] px-4 py-3 text-sm text-destructive">{error}</div> : null}

      {loading ? (
        <div className="flex items-center justify-center gap-2.5 border-y border-border/60 bg-muted/20 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />Loading documents
        </div>
      ) : (
        <>
          <div className="grid gap-px border-y border-border/60 bg-border/60 sm:grid-cols-3">
            <StatCard label="All documents" value={documents.length} icon={Files} hint="Saved in this workspace" />
            <StatCard label="Expiring soon" value={expiringSoon.length} icon={CalendarClock} hint="Within each document's reminder window" />
            <StatCard label="Expired" value={expired.length} icon={FileWarning} hint="Past the recorded expiry date" />
          </div>

          <Panel title="Workspace documents" description={documents.length + (documents.length === 1 ? " saved record" : " saved records")} bodyClassName="p-0">
            {documents.length === 0 ? (
              <EmptyBlock icon={FileText} title="No documents yet"
                description="Upload a file or create an editable document from a template saved in this workspace."
                actionHref="/dashboard/documents/upload" actionLabel="Add first document" />
            ) : (
              <div className="overflow-x-auto">
                <table className="pd-table min-w-[900px]">
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Custom label</th>
                      <th>Property</th>
                      <th>Size</th>
                      <th>Saved</th>
                      <th>Expiry</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((document) => (
                      <tr key={document.id}>
                        <td className="max-w-[300px]">
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted/70 text-muted-foreground">
                              <FileIcon mimeType={document.mime_type} />
                            </span>
                            <div className="min-w-0">
                              <Link href={"/dashboard/documents/" + document.id} className="block truncate text-[13px] font-medium text-foreground hover:text-primary hover:underline">
                                {document.name || "Untitled document"}
                              </Link>
                              {document.tenants ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{tenantName(document.tenants)}</p>
                                : document.notes ? <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{document.notes}</p> : null}
                            </div>
                          </div>
                        </td>
                        <td><span className="text-[12px] text-muted-foreground">{document.type || "—"}</span></td>
                        <td className="max-w-[180px]"><p className="truncate text-[13px] text-muted-foreground">{document.properties?.name || "—"}</p></td>
                        <td className="whitespace-nowrap text-[13px] text-muted-foreground tabular">{formatFileSize(document.file_size)}</td>
                        <td className="whitespace-nowrap text-[13px] text-muted-foreground tabular">{formatDate(document.created_at)}</td>
                        <td><ExpiryCell document={document} /></td>
                        <td>
                          <div className="flex items-center justify-end gap-0.5">
                            {document.file_url ? (
                              <>
                                <Button asChild variant="ghost" size="icon-sm" className="rounded-lg text-muted-foreground hover:text-primary">
                                  <a href={document.file_url} target="_blank" rel="noopener noreferrer" aria-label={"View " + (document.name || "document")}><Eye /></a>
                                </Button>
                                <Button asChild variant="ghost" size="icon-sm" className="rounded-lg text-muted-foreground hover:text-primary">
                                  <a href={document.file_url} download aria-label={"Download " + (document.name || "document")}><Download /></a>
                                </Button>
                              </>
                            ) : <span className="px-1.5 text-xs text-muted-foreground">{document.current_version?.content_format ? "Editable" : "No file"}</span>}
                            <Button asChild variant="ghost" size="icon-sm" className="rounded-lg text-muted-foreground hover:text-primary">
                              <Link href={"/dashboard/documents/" + document.id} aria-label={"Open " + (document.name || "document")}><FileText /></Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  )
}
