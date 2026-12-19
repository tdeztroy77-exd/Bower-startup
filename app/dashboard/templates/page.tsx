"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Archive, Download, FileText, Loader2, Plus, Save, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { apiFetch } from "@/lib/api/client"

type TemplateVersion = {
  id: string
  version_number: number
  content_format: string
  content: unknown
  content_sha256: string
}
type Template = {
  id: string
  name: string
  description: string | null
  current_version: TemplateVersion | null
  updated_at: string
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value
  if (value === null || value === undefined) return ""
  return JSON.stringify(value, null, 2)
}

export default function TemplatesPage() {
  const router = useRouter()
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [contentFormat, setContentFormat] = useState("text/plain")
  const [content, setContent] = useState("")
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

  function newTemplate() {
    setSelectedId(null)
    setName("")
    setDescription("")
    setContentFormat("text/plain")
    setContent("")
    setError(null)
    setMessage(null)
  }

  function selectTemplate(template: Template) {
    setSelectedId(template.id)
    setName(template.name)
    setDescription(template.description || "")
    setContentFormat(template.current_version?.content_format || "text/plain")
    setContent(contentText(template.current_version?.content))
    setError(null)
    setMessage(null)
  }

  function parseContent(): unknown {
    if (contentFormat === "application/json") {
      try { return JSON.parse(content) }
      catch { throw new Error("The content is not valid JSON") }
    }
    return content
  }

  async function saveTemplate() {
    if (!name.trim()) { setError("Enter a template name"); return }
    setBusy("save")
    setError(null)
    setMessage(null)
    try {
      const body = { name: name.trim(), description, content_format: contentFormat, content: parseContent() }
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

  async function useTemplate() {
    if (!selected) return
    setBusy("use")
    setError(null)
    try {
      const created = await apiFetch<{ id: string }>("/api/documents", {
        method: "POST",
        body: {
          name: selected.name,
          content_format: selected.current_version?.content_format || contentFormat,
          content: selected.current_version?.content ?? parseContent(),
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
      anchor.download = name.trim().replace(/[^a-zA-Z0-9._-]+/g, "_") + ".docx"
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
      newTemplate()
      await load()
      setMessage("Template archived. Existing documents and revisions were kept.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not archive template")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Documents"
        title="Templates"
        description="Create, save and reuse your own workspace templates."
        actions={<Button onClick={newTemplate} className="rounded-lg"><Plus className="mr-1.5 size-4" />New template</Button>}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(220px,0.7fr)_minmax(0,1.3fr)]">
        <Panel title="Saved templates" description="Only templates saved in this workspace appear here.">
          {!templates ? (
            <p className="text-sm text-muted-foreground">Loading templates…</p>
          ) : templates.length === 0 ? (
            <div className="py-8 text-center">
              <FileText className="mx-auto size-5 text-muted-foreground" />
              <p className="mt-2 text-sm font-medium">No saved templates</p>
              <p className="mt-1 text-xs text-muted-foreground">Start with a blank template and save it when it is ready.</p>
            </div>
          ) : (
            <div className="space-y-1">
              {templates.map((template) => (
                <button key={template.id} onClick={() => selectTemplate(template)}
                  className={"w-full rounded-lg px-3 py-2.5 text-left transition-colors " +
                    (selectedId === template.id ? "bg-secondary text-foreground" : "hover:bg-muted/60")}>
                  <span className="block truncate text-[13px] font-medium">{template.name}</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {template.current_version ? "Revision " + template.current_version.version_number : "No saved revision"}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel title={selectedId ? "Edit template" : "New template"} description="Write your own content. Saving creates a reusable, versioned workspace template."
          action={selectedId ? <Button variant="ghost" size="sm" onClick={archiveTemplate} disabled={busy !== null}><Archive className="mr-1.5 size-3.5" />Archive</Button> : null}>
          <div className="space-y-4">
            {error ? <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p> : null}
            {message ? <p role="status" className="rounded-lg bg-muted px-3 py-2 text-xs text-foreground">{message}</p> : null}
            <div className="space-y-1.5">
              <Label htmlFor="template-name">Name</Label>
              <Input id="template-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={160} placeholder="Name this template" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-description">Description</Label>
              <Input id="template-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Optional description" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-format">Content format</Label>
              <Select value={contentFormat} onValueChange={setContentFormat}>
                <SelectTrigger id="template-format"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="text/plain">Plain text</SelectItem>
                  <SelectItem value="text/markdown">Markdown</SelectItem>
                  <SelectItem value="application/json">Structured JSON</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-content">Content</Label>
              <Textarea id="template-content" value={content} onChange={(event) => setContent(event.target.value)}
                rows={16} placeholder="Write or paste your own template content here." className="font-mono text-xs" />
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button onClick={saveTemplate} disabled={busy !== null || !name.trim()}>
                {busy === "save" ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Save className="mr-1.5 size-4" />}
                Save template
              </Button>
              {selected ? (
                <>
                  <Button variant="outline" onClick={useTemplate} disabled={busy !== null}>
                    {busy === "use" ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Copy className="mr-1.5 size-4" />}
                    Create document
                  </Button>
                  <Button variant="outline" onClick={exportTemplate} disabled={busy !== null}>
                    {busy === "export" ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Download className="mr-1.5 size-4" />}
                    Export DOCX
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  )
}
