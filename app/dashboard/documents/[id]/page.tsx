"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import {
  ArrowLeft,
  Download,
  Eye,
  FileText,
  File,
  ImageIcon,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { StatusPill } from "@/components/dashboard/status-pill"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { DeleteButton } from "@/components/delete-button"
import { apiFetch } from "@/lib/api/client"
import { formatDate, formatFileSize, tenantName } from "@/lib/utils"

type DeliveryRow = { id: string; recipient_email: string | null; channel: string; status: string; subject: string | null; failure_details: string | null; created_at: string; document_version_id: string }
import { Input } from "@/components/ui/input"

function fileIcon(mimeType?: string | null, className = "size-4") {
  if (mimeType?.startsWith("image/")) return <ImageIcon className={className} strokeWidth={1.9} />
  if (mimeType?.includes("pdf")) return <FileText className={className} strokeWidth={1.9} />
  return <File className={className} strokeWidth={1.9} />
}

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>()
  const [document, setDocument] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [recipientEmail, setRecipientEmail] = useState("")
  const [signatureLink, setSignatureLink] = useState<string | null>(null)
  const [signatureBusy, setSignatureBusy] = useState(false)
  const [signatureError, setSignatureError] = useState<string | null>(null)
  const [signatureDeliveryMessage, setSignatureDeliveryMessage] = useState<string | null>(null)
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([])

  useEffect(() => {
    if (!params?.id) return
    const fetchDocument = async () => {
      try {
        const data = await apiFetch<any>(`/api/documents/${encodeURIComponent(params.id)}`)
        if (!data) setNotFound(true)
        else {
          setDocument(data)
          const history = await apiFetch<DeliveryRow[]>("/api/documents/" + encodeURIComponent(params.id) + "/deliveries").catch(() => [])
          setDeliveries(Array.isArray(history) ? history : [])
        }
      } catch (error) {
        console.error("[bower] fetch document error", error)
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    }
    fetchDocument()
  }, [params?.id])

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2.5 border-y border-border/60 bg-muted/20 py-16 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading document
      </div>
    )
  }

  if (notFound || !document) {
    return (
      <Panel bodyClassName="p-0">
        <EmptyBlock
          icon={FileText}
          title="Document not found"
          description="It may have been deleted, or the link is out of date."
          actionHref="/dashboard/documents"
          actionLabel="Back to documents"
        />
      </Panel>
    )
  }

  const isImage = document.mime_type?.startsWith("image/")
  const editableContent = document.current_version?.content
  const hasEditableContent = Boolean(document.current_version?.content_format)

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Vault"
        title={document.name || "Untitled document"}
        description={`Uploaded ${formatDate(document.created_at)}`}
        actions={
          <>
            <Button asChild variant="ghost" size="sm" className="rounded-lg text-muted-foreground hover:text-foreground">
              <Link href="/dashboard/documents">
                <ArrowLeft /> Documents
              </Link>
            </Button>
            {document.current_version?.id ? (
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={async () => {
                try {
                  const response = await fetch("/api/documents/" + document.id + "/export", { method: "POST", credentials: "same-origin" })
                  if (!response.ok) throw new Error("DOCX export is not available for this workspace")
                  const blob = await response.blob()
                  const url = URL.createObjectURL(blob)
                  const anchor = window.document.createElement("a")
                  anchor.href = url
                  anchor.download = (document.name || "document").replace(/[^a-zA-Z0-9._-]+/g, "_") + ".docx"
                  anchor.click()
                  URL.revokeObjectURL(url)
                } catch (error) { console.error("[bower] document export failed", error) }
              }}>
                <Download /> Export DOCX
              </Button>
            ) : null}
            {document.file_url ? (
              <>
                <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
                  <a href={document.file_url} target="_blank" rel="noopener noreferrer">
                    <Eye /> View
                  </a>
                </Button>
                <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
                  <a href={document.file_url} download>
                    <Download /> Download
                  </a>
                </Button>
              </>
            ) : null}
            <DeleteButton
              endpoint={`/api/documents/${document.id}`}
              resource="document"
              redirectTo="/dashboard/documents"
            />
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title="Preview"
          bodyClassName="p-4"
          action={
            <span className="text-xs text-muted-foreground">
              {document.mime_type || "Unknown type"}
            </span>
          }
        >
          <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/30 p-6 text-center">
            {isImage && document.file_url ? (
              <img
                src={document.file_url}
                alt={document.name || "Document preview"}
                className="mx-auto h-auto max-w-full rounded-lg"
              />
            ) : hasEditableContent ? (
              <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap break-words text-left text-[12px] leading-6 text-foreground">
                {typeof editableContent === "string" ? editableContent : JSON.stringify(editableContent, null, 2)}
              </pre>
            ) : (
              <div className="flex flex-col items-center gap-3 py-4">
                <span className="grid size-12 place-items-center rounded-2xl bg-card text-muted-foreground">
                  {fileIcon(document.mime_type, "size-5")}
                </span>
                <div>
                  <p className="text-[13px] font-medium text-foreground">
                    {document.name || "Untitled document"}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {document.mime_type || "Unknown type"} · {formatFileSize(document.file_size)}
                  </p>
                </div>
                {document.file_url ? (
                  <Button asChild size="sm" className="rounded-lg">
                    <a href={document.file_url} target="_blank" rel="noopener noreferrer">
                      <Eye /> Open document
                    </a>
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">No file attached to this record.</p>
                )}
              </div>
            )}
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title="Document details">
            <dl className="divide-y divide-border/70">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-[13px] text-muted-foreground">Type</dt>
                <dd>
                  <StatusPill tone="neutral">{document.type || "—"}</StatusPill>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-[13px] text-muted-foreground">File size</dt>
                <dd className="text-[13px] font-medium text-foreground tabular">
                  {formatFileSize(document.file_size)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-[13px] text-muted-foreground">Uploaded</dt>
                <dd className="text-[13px] font-medium text-foreground tabular">
                  {formatDate(document.created_at)}
                </dd>
              </div>
              {document.expiry_date ? (
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-[13px] text-muted-foreground">Expires</dt>
                  <dd className="text-[13px] font-medium text-foreground tabular">
                    {formatDate(document.expiry_date)}
                  </dd>
                </div>
              ) : null}
            </dl>

            {document.notes ? (
              <div className="mt-3 border-t border-border/70 pt-3">
                <p className="text-xs font-medium text-muted-foreground">Notes</p>
                <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-foreground">
                  {document.notes}
                </p>
              </div>
            ) : null}
          </Panel>

          {document.properties || document.tenants ? (
            <Panel title="Associated with">
              <div className="space-y-3">
                {document.properties ? (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Property</p>
                    <Link
                      href={`/dashboard/properties/${document.properties.id}`}
                      className="text-[13px] font-medium text-primary hover:underline"
                    >
                      {document.properties.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">{document.properties.address}</p>
                  </div>
                ) : null}
                {document.tenants ? (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Tenant</p>
                    <p className="text-[13px] font-medium text-foreground">
                      {tenantName(document.tenants)}
                    </p>
                  </div>
                ) : null}
              </div>
            </Panel>
          ) : null}
        </div>
      </div>

      {deliveries.length ? (
        <Panel title="Delivery history" description="Recorded sends for saved document revisions.">
          <div className="divide-y divide-border/70">
            {deliveries.map((delivery) => (
              <div key={delivery.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{delivery.recipient_email || "Recipient"}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {delivery.channel} · {formatDate(delivery.created_at)} · revision {delivery.document_version_id.slice(0, 8)}
                  </p>
                  {delivery.failure_details ? <p className="mt-1 text-[11px] text-destructive">{delivery.failure_details}</p> : null}
                </div>
                <StatusPill tone={delivery.status === "delivered" ? "success" : delivery.status === "failed" ? "danger" : "neutral"}>
                  {delivery.status}
                </StatusPill>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {document.mime_type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" && document.current_version?.id ? (
        <Panel title="Electronic signature" description="Create a signing link for this exact saved revision.">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor="signature-recipient" className="text-xs font-medium text-muted-foreground">Recipient email</label>
              <Input id="signature-recipient" type="email" value={recipientEmail}
                onChange={(event) => { setRecipientEmail(event.target.value); setSignatureLink(null); setSignatureDeliveryMessage(null) }}
                placeholder="name@example.com" />
            </div>
            <Button disabled={signatureBusy || !recipientEmail.trim()} onClick={async () => {
              setSignatureBusy(true)
              setSignatureError(null)
              setSignatureLink(null)
              try {
                const result = await apiFetch<{ url: string; delivered: boolean; delivery_reason?: string | null }>("/api/esign", {
                  method: "POST",
                  body: {
                    document_id: document.id,
                    document_version_id: document.current_version.id,
                    recipient_email: recipientEmail.trim(),
                  },
                })
                setSignatureLink(result.url)
                setSignatureDeliveryMessage(result.delivered ? "Signing link emailed to the recipient." : result.delivery_reason || "Email was not delivered. Copy the link to share it.")
              } catch (cause) {
                setSignatureError(cause instanceof Error ? cause.message : "Could not create the signing link")
              } finally {
                setSignatureBusy(false)
              }
            }}>
              {signatureBusy ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
              Create signing link
            </Button>
          </div>
          {signatureError ? <p role="alert" className="mt-3 text-xs text-destructive">{signatureError}</p> : null}
          {signatureDeliveryMessage ? <p role="status" className="mt-3 text-xs text-muted-foreground">{signatureDeliveryMessage}</p> : null}
          {signatureLink ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <span className="min-w-0 flex-1 truncate text-xs text-foreground">{signatureLink}</span>
              <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(signatureLink)}>Copy link</Button>
            </div>
          ) : null}
        </Panel>
      ) : null}
    </div>
  )
}
