"use client"

import type { ReactNode } from "react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import {
  Archive,
  ArrowLeft,
  Braces,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Loader2,
  Plus,
  Save,
  Search,
  Type,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SearchInput } from "@/components/search-input"
import { apiFetch } from "@/lib/api/client"
import { cn, formatDate } from "@/lib/utils"

type TemplateVersion = {
  id: string
  version_number: number
  content_format: string
  content: unknown
  content_sha256: string
  created_at?: string
}
type Template = {
  id: string
  name: string
  description: string | null
  current_version: TemplateVersion | null
  created_at?: string
  updated_at: string
}

type EditorDraft = {
  name: string
  description: string
  contentFormat: string
  content: string
}

type Starter = {
  id: string
  name: string
  description: string
  contentFormat: string
  kicker: string
  content: string
}

const STARTERS: Starter[] = [
  {
    id: "rent-reminder",
    kicker: "Notice",
    name: "Rent reminder notice",
    description: "A polite written reminder sent before or just after the rent due date.",
    contentFormat: "text/markdown",
    content: `# RENT REMINDER NOTICE

**Date:** {{today}}
**To:** {{tenant_name}}
**Property:** {{property_name}} · Unit {{unit_code}}

Dear {{tenant_name}},

This is a friendly reminder that rent of **KES {{rent_amount}}** for **{{period}}** is due on **{{due_date}}**.

- Pay to the paybill number stated in your tenancy agreement.
- Use your unit code as the account number.
- Keep the M-Pesa confirmation message as your receipt.

If you have already paid, thank you — please share the confirmation code with us so we can update your record.

If you are having difficulty paying on time, contact us before the due date. We can discuss a written payment plan.

Regards,
{{landlord_name}}
{{landlord_phone}}`,
  },
  {
    id: "move-in-checklist",
    kicker: "Inspection",
    name: "Move-in inspection checklist",
    description: "Record the condition of a unit at handover, room by room.",
    contentFormat: "text/markdown",
    content: `# MOVE-IN INSPECTION CHECKLIST

**Property:** {{property_name}}
**Unit:** {{unit_code}}
**Tenant:** {{tenant_name}}
**Date:** {{today}}

## 1. Keys and access
- [ ] Front door key
- [ ] Inner door key
- [ ] Gate remote or access card
- [ ] Meter key

## 2. Room-by-room condition

### Living room
- [ ] Walls and ceiling
- [ ] Floor
- [ ] Windows and locks
- [ ] Light fittings

### Kitchen
- [ ] Sink and taps
- [ ] Cabinets and counters
- [ ] Cooker point
- [ ] Drainage

### Bedrooms
- [ ] Doors and locks
- [ ] Windows
- [ ] Wardrobe fittings

### Bathroom
- [ ] Shower and taps
- [ ] Toilet and cistern
- [ ] Tiles and grout

## 3. Meter readings
- Electricity: __________
- Water: __________

## 4. Signatures
Tenant: ____________________   Landlord / agent: ____________________`,
  },
  {
    id: "welcome-letter",
    kicker: "Letter",
    name: "New tenant welcome letter",
    description: "Welcome a new tenant and set out how rent, repairs and contact work.",
    contentFormat: "text/markdown",
    content: `# WELCOME HOME

**Date:** {{today}}
**To:** {{tenant_name}}
**Property:** {{property_name}} · Unit {{unit_code}}

Dear {{tenant_name}},

Welcome to {{property_name}}. We are glad to have you with us.

## How to pay rent
Rent is due on the first day of each month. Pay by M-Pesa paybill and use your unit code as the account number. Always keep your confirmation message.

## Repairs and maintenance
Report any fault in writing as soon as you notice it. For urgent faults such as a burst pipe, a failed lock or exposed wiring, call us immediately and then send a written message.

## Contact
For questions about your tenancy, reach us on {{landlord_phone}} or {{landlord_email}}.

We wish you a happy stay.

Regards,
{{landlord_name}}`,
  },
  {
    id: "payment-plan",
    kicker: "Agreement",
    name: "Rent payment plan",
    description: "Put a short arrears repayment plan in writing and keep both sides clear.",
    contentFormat: "text/markdown",
    content: `# RENT PAYMENT PLAN

This plan is made on **{{today}}** between:

- **Landlord / agent:** {{landlord_name}}
- **Tenant:** {{tenant_name}}
- **Property:** {{property_name}} · Unit {{unit_code}}

## 1. Amount owed
Amount in arrears as at the date above: **KES {{amount_owed}}**

## 2. Repayment schedule
| Due date | Amount |
| --- | --- |
| {{date_1}} | KES {{amount_1}} |
| {{date_2}} | KES {{amount_2}} |
| {{date_3}} | KES {{amount_3}} |

## 3. Terms
1. Regular monthly rent of KES {{rent_amount}} remains due on the usual date.
2. Payments are applied to the oldest outstanding balance first.
3. If a scheduled payment is missed, the full remaining balance becomes due.
4. This plan is a record of good faith by both sides and does not remove any right either side has under the tenancy agreement.

## 4. Signatures
Tenant: ____________________   Landlord / agent: ____________________`,
  },
]

const FORMATS: { value: string; label: string; short: string }[] = [
  { value: "all", label: "All formats", short: "All" },
  { value: "text/plain", label: "Plain text", short: "Text" },
  { value: "text/markdown", label: "Markdown", short: "Markdown" },
  { value: "application/json", label: "Structured JSON", short: "JSON" },
]

function formatLabel(format?: string | null): string {
  switch (format) {
    case "text/plain":
      return "Plain text"
    case "text/markdown":
      return "Markdown"
    case "application/json":
      return "Structured JSON"
    default:
      return format || "Plain text"
  }
}

function FormatIcon({ format, className }: { format?: string | null; className?: string }) {
  if (format === "application/json") return <Braces className={className} strokeWidth={1.9} />
  if (format === "text/plain") return <Type className={className} strokeWidth={1.9} />
  return <FileText className={className} strokeWidth={1.9} />
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value
  if (value === null || value === undefined) return ""
  return JSON.stringify(value, null, 2)
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part, index) => {
      const key = `${keyPrefix}-${index}`
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={key} className="font-semibold text-foreground">
            {part.slice(2, -2)}
          </strong>
        )
      }
      return <span key={key}>{part}</span>
    })
}

function MarkdownBody({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n")
  const nodes: ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let listKey = 0

  const flush = () => {
    if (!list) return
    const key = `list-${listKey++}`
    if (list.ordered) {
      nodes.push(
        <ol key={key} className="my-1.5 list-decimal space-y-1 pl-5 text-[12.5px] leading-6 text-muted-foreground">
          {list.items.map((item, index) => (
            <li key={index}>{inline(item, `${key}-${index}`)}</li>
          ))}
        </ol>,
      )
    } else {
      nodes.push(
        <ul key={key} className="my-1.5 space-y-1 pl-1 text-[12.5px] leading-6 text-muted-foreground">
          {list.items.map((item, index) => (
            <li key={index} className="flex gap-2.5">
              <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-foreground/40" aria-hidden="true" />
              <span className="min-w-0">{inline(item, `${key}-${index}`)}</span>
            </li>
          ))}
        </ul>,
      )
    }
    list = null
  }

  lines.forEach((raw, index) => {
    const line = raw.trim()
    const unordered = raw.match(/^\s*[-*]\s+(.*)$/)
    const ordered = raw.match(/^\s*\d+[.)]\s+(.*)$/)
    if (unordered) {
      if (!list || list.ordered) {
        flush()
        list = { ordered: false, items: [] }
      }
      list.items.push(unordered[1])
      return
    }
    if (ordered) {
      if (!list || !list.ordered) {
        flush()
        list = { ordered: true, items: [] }
      }
      list.items.push(ordered[1])
      return
    }
    flush()
    if (!line) {
      nodes.push(<div key={`gap-${index}`} className="h-2" aria-hidden="true" />)
    } else if (line === "---" || line === "***") {
      nodes.push(<hr key={`rule-${index}`} className="my-3 border-border" />)
    } else if (line.startsWith("# ")) {
      nodes.push(
        <h2
          key={`h1-${index}`}
          className="font-display text-[22px] font-semibold leading-tight tracking-[-0.02em] text-foreground"
        >
          {line.slice(2)}
        </h2>,
      )
    } else if (line.startsWith("## ")) {
      nodes.push(
        <h3 key={`h2-${index}`} className="mt-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-foreground">
          {line.slice(3)}
        </h3>,
      )
    } else if (line.startsWith("### ")) {
      nodes.push(
        <h4 key={`h3-${index}`} className="mt-1.5 text-[12.5px] font-semibold text-foreground">
          {line.slice(4)}
        </h4>,
      )
    } else if (line.startsWith("- [ ] ")) {
      nodes.push(
        <p key={`check-${index}`} className="flex items-start gap-2 text-[12.5px] leading-6 text-muted-foreground">
          <span className="mt-0.5 inline-block size-3.5 shrink-0 rounded-[4px] border border-foreground/30" aria-hidden="true" />
          <span className="min-w-0">{inline(line.slice(6), `check-${index}`)}</span>
        </p>,
      )
    } else if (line.startsWith("|")) {
      nodes.push(
        <p key={`row-${index}`} className="font-mono text-[11.5px] leading-6 text-muted-foreground">
          {line}
        </p>,
      )
    } else {
      nodes.push(
        <p key={`p-${index}`} className="text-[12.5px] leading-6 text-muted-foreground">
          {inline(line, `p-${index}`)}
        </p>,
      )
    }
  })
  flush()

  return <div className="space-y-0.5">{nodes}</div>
}

function TemplateSheet({
  content,
  format,
  compact = false,
}: {
  content: string
  format: string
  compact?: boolean
}) {
  if (!content.trim()) {
    return (
      <div className="flex h-full min-h-[132px] flex-col items-center justify-center gap-2 p-6 text-center">
        <FileText className="size-5 text-muted-foreground/60" strokeWidth={1.7} />
        <p className="text-xs text-muted-foreground">Your preview will appear as you write.</p>
      </div>
    )
  }

  if (format === "application/json") {
    let parsed: unknown
    let valid = true
    try {
      parsed = JSON.parse(content)
    } catch {
      valid = false
    }
    if (!valid) {
      return (
        <div className="p-4">
          <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
            This content is not valid JSON yet. Fix the syntax to save it.
          </p>
          <pre className={cn("mt-3 overflow-hidden whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-muted-foreground", compact && "max-h-[88px]")}>
            {content}
          </pre>
        </div>
      )
    }
    return (
      <div className="p-4">
        <pre className={cn("overflow-hidden whitespace-pre-wrap break-words font-mono text-[11.5px] leading-5 text-foreground/80", compact && "max-h-[110px]")}>
          {JSON.stringify(parsed, null, 2)}
        </pre>
      </div>
    )
  }

  if (format === "text/markdown") {
    return (
      <div className={cn("p-4 sm:p-5", compact && "max-h-[140px] overflow-hidden")}>
        <MarkdownBody content={content} />
      </div>
    )
  }

  return (
    <div className={cn("p-4 sm:p-5", compact && "max-h-[140px] overflow-hidden")}>
      <p className="whitespace-pre-wrap break-words text-[12.5px] leading-6 text-muted-foreground">{content}</p>
    </div>
  )
}

function wordCount(content: string): number {
  const trimmed = content.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

export default function TemplatesPage() {
  const router = useRouter()
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [view, setView] = useState<"library" | "editor">("library")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<EditorDraft>({ name: "", description: "", contentFormat: "text/markdown", content: "" })
  const [formatFilter, setFormatFilter] = useState("all")
  const [query, setQuery] = useState("")
  const [busy, setBusy] = useState<"save" | "export" | "use" | "archive" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const selected = templates?.find((item) => item.id === selectedId) || null

  const load = useCallback(async () => {
    try {
      const rows = await apiFetch<Template[]>("/api/templates")
      setTemplates(Array.isArray(rows) ? rows : [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load saved templates")
      setTemplates([])
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return (templates || []).filter((template) => {
      const format = template.current_version?.content_format || "text/plain"
      const matchesFormat = formatFilter === "all" || format === formatFilter
      const matchesQuery = !term || [template.name, template.description || "", contentText(template.current_version?.content)]
        .some((value) => value.toLowerCase().includes(term))
      return matchesFormat && matchesQuery
    })
  }, [templates, formatFilter, query])

  const counts = useMemo(() => {
    const base: Record<string, number> = { all: templates?.length || 0 }
    for (const template of templates || []) {
      const format = template.current_version?.content_format || "text/plain"
      base[format] = (base[format] || 0) + 1
    }
    return base
  }, [templates])

  function openBlank(starter?: Starter) {
    setSelectedId(null)
    setDraft(
      starter
        ? { name: starter.name, description: starter.description, contentFormat: starter.contentFormat, content: starter.content }
        : { name: "", description: "", contentFormat: "text/markdown", content: "" },
    )
    setError(null)
    setMessage(null)
    setView("editor")
  }

  function openTemplate(template: Template) {
    setSelectedId(template.id)
    setDraft({
      name: template.name,
      description: template.description || "",
      contentFormat: template.current_version?.content_format || "text/plain",
      content: contentText(template.current_version?.content),
    })
    setError(null)
    setMessage(null)
    setView("editor")
  }

  function backToLibrary() {
    setView("library")
    setError(null)
    setMessage(null)
  }

  function parseContent(): unknown {
    if (draft.contentFormat === "application/json") {
      try { return JSON.parse(draft.content) }
      catch { throw new Error("The content is not valid JSON") }
    }
    return draft.content
  }

  async function saveTemplate() {
    if (!draft.name.trim()) { setError("Enter a template name"); return }
    setBusy("save")
    setError(null)
    setMessage(null)
    try {
      const body = {
        name: draft.name.trim(),
        description: draft.description,
        content_format: draft.contentFormat,
        content: parseContent(),
      }
      const saved = selectedId
        ? await apiFetch<Template>("/api/templates/" + selectedId, { method: "PUT", body })
        : await apiFetch<Template>("/api/templates", { method: "POST", body })
      setSelectedId(saved.id)
      await load()
      setMessage("Template saved. Its revision is available to reuse.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save template")
    } finally {
      setBusy(null)
    }
  }

  async function useTemplate(template: Template | null) {
    if (!template) return
    setBusy("use")
    setError(null)
    try {
      const created = await apiFetch<{ id: string }>("/api/documents", {
        method: "POST",
        body: {
          name: template.name,
          content_format: template.current_version?.content_format || "text/plain",
          content: template.current_version?.content ?? "",
        },
      })
      router.push("/dashboard/documents/" + created.id)
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a document from this template")
    } finally {
      setBusy(null)
    }
  }

  async function exportTemplate() {
    if (!selected) return
    setBusy("export")
    setError(null)
    try {
      const response = await fetch("/api/templates/" + selected.id + "/docx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ format: "docx" }),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        throw new Error(payload.error || "Could not export template")
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download = draft.name.trim().replace(/[^a-zA-Z0-9._-]+/g, "_") + ".docx"
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export template")
    } finally {
      setBusy(null)
    }
  }

  async function archiveTemplate() {
    if (!selectedId) return
    setBusy("archive")
    setError(null)
    try {
      await apiFetch("/api/templates/" + selectedId, { method: "DELETE" })
      await load()
      setView("library")
      setSelectedId(null)
      setMessage(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not archive template")
    } finally {
      setBusy(null)
    }
  }

  /* ── Editor view ───────────────────────────────────────────────────── */
  if (view === "editor") {
    const isNew = !selectedId
    return (
      <div className="dashboard-page-enter space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={backToLibrary}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" /> Templates
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {selected ? (
              <Button variant="ghost" size="sm" onClick={archiveTemplate} disabled={busy !== null} className="rounded-lg text-muted-foreground hover:text-destructive">
                <Archive className="mr-1.5 size-3.5" /> Archive
              </Button>
            ) : null}
            {selected ? (
              <>
                <Button variant="outline" size="sm" onClick={() => void useTemplate(selected)} disabled={busy !== null} className="rounded-lg bg-card">
                  {busy === "use" ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Copy className="mr-1.5 size-4" />}
                  Create document
                </Button>
                <Button variant="outline" size="sm" onClick={exportTemplate} disabled={busy !== null} className="rounded-lg bg-card">
                  {busy === "export" ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Download className="mr-1.5 size-4" />}
                  Export DOCX
                </Button>
              </>
            ) : null}
            <Button size="sm" onClick={saveTemplate} disabled={busy !== null || !draft.name.trim()} className="rounded-lg">
              {busy === "save" ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Save className="mr-1.5 size-4" />}
              Save template
            </Button>
          </div>
        </div>

        <header className="flex flex-col gap-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {isNew ? "New template" : `Editing · Revision ${selected?.current_version?.version_number ?? 1}`}
          </p>
          <h1 className="truncate text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[30px]">
            {draft.name.trim() || (isNew ? "Untitled template" : selected?.name || "Template")}
          </h1>
        </header>

        {error ? <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-2.5 text-xs text-destructive">{error}</p> : null}
        {message ? <p role="status" className="rounded-xl border border-border/70 bg-card px-4 py-2.5 text-xs text-foreground">{message}</p> : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <section className="rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(12,20,17,0.04)]">
            <div className="flex items-center justify-between border-b border-border/70 px-5 py-3.5">
              <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Details</h2>
              <span className="text-[11px] tabular-nums text-muted-foreground">{wordCount(draft.content)} words</span>
            </div>
            <div className="space-y-4 p-5">
              {isNew ? (
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Start from a starter</p>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTERS.map((starter) => (
                      <button
                        key={starter.id}
                        type="button"
                        onClick={() => setDraft({ name: starter.name, description: starter.description, contentFormat: starter.contentFormat, content: starter.content })}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                          draft.name === starter.name
                            ? "border-foreground bg-foreground text-background"
                            : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                        )}
                      >
                        {starter.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="template-name">Name</Label>
                <Input
                  id="template-name"
                  value={draft.name}
                  onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                  maxLength={160}
                  placeholder="Name this template"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="template-description">Description</Label>
                <Input
                  id="template-description"
                  value={draft.description}
                  onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
                  placeholder="What is this template for?"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="template-format">Content format</Label>
                <Select value={draft.contentFormat} onValueChange={(value) => setDraft((current) => ({ ...current, contentFormat: value }))}>
                  <SelectTrigger id="template-format"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="text/plain">Plain text</SelectItem>
                    <SelectItem value="text/markdown">Markdown</SelectItem>
                    <SelectItem value="application/json">Structured JSON</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="template-content">Content</Label>
                  <span className="text-[11px] text-muted-foreground">
                    {draft.contentFormat === "text/markdown" ? "Use # for headings, - for lists, **bold** for emphasis" : draft.contentFormat === "application/json" ? "Must be valid JSON" : "Plain text, line breaks are kept"}
                  </span>
                </div>
                <Textarea
                  id="template-content"
                  value={draft.content}
                  onChange={(event) => setDraft((current) => ({ ...current, content: event.target.value }))}
                  rows={20}
                  placeholder="Write or paste your own template content here."
                  className="font-mono text-xs leading-6"
                />
              </div>
            </div>
          </section>

          <section className="min-w-0 xl:sticky xl:top-16 xl:self-start">
            <div className="mb-2 flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Live preview</p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2 py-0.5 text-[11px] font-medium capitalize text-muted-foreground">
                <FormatIcon format={draft.contentFormat} className="size-3" />
                {formatLabel(draft.contentFormat)}
              </span>
            </div>
            <div className="rounded-2xl border border-border/70 bg-muted/50 p-3 sm:p-5">
              <div className="mx-auto min-h-[420px] max-w-[640px] rounded-xl border border-border/70 bg-card shadow-[0_10px_30px_-24px_rgba(0,0,0,0.4)]">
                <TemplateSheet content={draft.content} format={draft.contentFormat} />
              </div>
            </div>
          </section>
        </div>
      </div>
    )
  }

  /* ── Library view ──────────────────────────────────────────────────── */
  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 opacity-[0.07] lg:block">
          <div className="h-full w-full bg-[linear-gradient(to_right,#fff_1px,transparent_1px),linear-gradient(to_bottom,#fff_1px,transparent_1px)] bg-[size:44px_44px]" />
        </div>
        <div className="relative flex flex-col gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Documents</p>
            <h1 className="mt-2 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[40px]">Templates</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Write a template once, then turn it into a fresh document whenever you need it. Every save keeps its own revision.
            </p>
            <div className="mt-5">
              <Button onClick={() => openBlank()} size="sm" className="rounded-lg bg-white text-[#0a0a0a] hover:bg-white/90">
                <Plus className="mr-1.5 size-4" /> New template
              </Button>
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 lg:min-w-[340px]">
            <div className="bg-[#0a0a0a] px-4 py-3.5">
              <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">Saved</dt>
              <dd className="mt-1.5 text-[24px] font-semibold leading-none tabular text-white">{templates ? templates.length : "—"}</dd>
            </div>
            <div className="bg-[#0a0a0a] px-4 py-3.5">
              <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">Markdown</dt>
              <dd className="mt-1.5 text-[24px] font-semibold leading-none tabular text-white">{templates ? counts["text/markdown"] || 0 : "—"}</dd>
            </div>
            <div className="bg-[#0a0a0a] px-4 py-3.5">
              <dt className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/50">Revisions</dt>
              <dd className="mt-1.5 text-[24px] font-semibold leading-none tabular text-white">
                {templates ? templates.reduce((sum, item) => sum + (item.current_version?.version_number || 0), 0) : "—"}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-2.5 text-xs text-destructive">{error}</p>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter templates by format">
          {FORMATS.map((format) => {
            const active = formatFilter === format.value
            return (
              <button
                key={format.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFormatFilter(format.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  active ? "bg-[#0a0a0a] text-white" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {format.label}
                <span className={cn("tabular-nums", active ? "text-white/60" : "text-muted-foreground/70")}>{counts[format.value] || 0}</span>
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-3">
          <SearchInput value={query} onChange={setQuery} placeholder="Search templates…" className="w-full sm:w-[260px]" />
        </div>
      </div>

      {!templates ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="overflow-hidden rounded-2xl border border-border/70 bg-card">
              <div className="h-[168px] animate-pulse bg-muted/60" />
              <div className="space-y-2.5 p-4">
                <div className="h-3 w-1/2 animate-pulse rounded-full bg-muted" />
                <div className="h-2.5 w-3/4 animate-pulse rounded-full bg-muted/70" />
                <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-muted/70" />
              </div>
            </div>
          ))}
        </div>
      ) : templates.length === 0 ? (
        <div className="space-y-5">
          <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-8 text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
              <FileText className="size-5" strokeWidth={1.8} />
            </span>
            <p className="mt-3 text-sm font-semibold text-foreground">No saved templates yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] leading-5 text-muted-foreground">
              Start from one of the drafts below, or open a blank template. Saved templates appear here for the whole workspace.
            </p>
            <Button onClick={() => openBlank()} size="sm" variant="outline" className="mt-4 rounded-lg bg-card">
              <Plus className="mr-1.5 size-4" /> Blank template
            </Button>
          </div>
          <div>
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Start from a starter</p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {STARTERS.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  onClick={() => openBlank(starter)}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-lift"
                >
                  <div className="relative h-[168px] overflow-hidden border-b border-border/70 bg-muted/50 p-3">
                    <div className="h-full overflow-hidden rounded-xl border border-border/70 bg-card shadow-[0_10px_26px_-22px_rgba(0,0,0,0.4)]">
                      <TemplateSheet content={starter.content} format={starter.contentFormat} compact />
                    </div>
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 h-10 bg-gradient-to-t from-muted/80 to-transparent" />
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{starter.kicker}</p>
                    <p className="mt-1 text-[14px] font-semibold tracking-[-0.01em] text-foreground">{starter.name}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{starter.description}</p>
                    <span className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-semibold text-foreground">
                      Use this starter
                      <span className="transition-transform duration-200 group-hover:translate-x-0.5">→</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
          <Search className="mx-auto size-5 text-muted-foreground" />
          <p className="mt-2 text-sm font-semibold text-foreground">No templates match</p>
          <p className="mt-1 text-xs text-muted-foreground">Try another word, or clear the format filter.</p>
          <Button variant="outline" size="sm" className="mt-4 rounded-lg bg-card" onClick={() => { setQuery(""); setFormatFilter("all") }}>
            Clear filters
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between px-1">
            <p className="text-xs text-muted-foreground">
              {filtered.length} of {templates.length} {templates.length === 1 ? "template" : "templates"}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((template) => {
              const format = template.current_version?.content_format || "text/plain"
              const content = contentText(template.current_version?.content)
              return (
                <article
                  key={template.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-lift"
                >
                  <button
                    type="button"
                    onClick={() => openTemplate(template)}
                    aria-label={`Open ${template.name}`}
                    className="relative block h-[190px] overflow-hidden border-b border-border/70 bg-muted/50 p-3 text-left"
                  >
                    <div className="h-full overflow-hidden rounded-xl border border-border/70 bg-card shadow-[0_10px_26px_-22px_rgba(0,0,0,0.4)]">
                      <TemplateSheet content={content} format={format} compact />
                    </div>
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 h-12 bg-gradient-to-t from-muted/90 to-transparent" />
                    <span className="absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/95 px-2 py-0.5 text-[10.5px] font-semibold text-foreground shadow-sm">
                      <FormatIcon format={format} className="size-3" />
                      {formatLabel(format)}
                    </span>
                  </button>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-3">
                      <button type="button" onClick={() => openTemplate(template)} className="min-w-0 text-left">
                        <h2 className="break-words text-[15px] font-semibold leading-snug tracking-[-0.015em] text-foreground group-hover:underline group-hover:decoration-border group-hover:underline-offset-4">
                          {template.name}
                        </h2>
                      </button>
                      <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10.5px] font-semibold tabular text-muted-foreground">
                        v{template.current_version?.version_number || 1}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 min-h-[32px] text-xs leading-5 text-muted-foreground">
                      {template.description || "No description yet."}
                    </p>
                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[11px] text-muted-foreground">
                        <Clock className="size-3 shrink-0" />
                        <span className="truncate">Updated {formatDate(template.updated_at)}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => openTemplate(template)}
                          className="h-8 rounded-lg px-2.5 text-xs text-foreground hover:bg-muted"
                        >
                          Open
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => void useTemplate(template)}
                          className="h-8 rounded-lg bg-card px-2.5 text-xs"
                        >
                          {busy === "use" ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Copy className="mr-1 size-3.5" />}
                          Use
                        </Button>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {message ? (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-border/70 bg-card px-4 py-2.5 text-xs text-foreground">
          <Check className="size-3.5" /> {message}
        </p>
      ) : null}

    </div>
  )
}
