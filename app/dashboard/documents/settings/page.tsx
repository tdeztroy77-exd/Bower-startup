"use client"

import { useEffect, useState } from "react"
import { Loader2, Save } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { apiFetch } from "@/lib/api/client"
import { formatFileSize } from "@/lib/utils"

type Settings = {
  max_upload_bytes: number
  allowed_mime_types: string[]
  export_formats: string[]
  default_reminder_days_before: number | null
  retention_days: number | null
  esign_consent_text: string
  esign_consent_version: string
  can_manage: boolean
}

const UPLOAD_TYPES = [
  ["application/pdf", "PDF"],
  ["application/msword", "Word (.doc)"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Word (.docx)"],
  ["image/jpeg", "JPEG"],
  ["image/png", "PNG"],
  ["image/gif", "GIF"],
  ["image/webp", "WebP"],
  ["text/plain", "Plain text"],
] as const

export default function DocumentSettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [reminder, setReminder] = useState("")
  const [allowedTypes, setAllowedTypes] = useState<string[]>([])
  const [docxExport, setDocxExport] = useState(true)
  const [consentText, setConsentText] = useState("")
  const [consentVersion, setConsentVersion] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    apiFetch<Settings>("/api/documents/settings")
      .then((value) => {
        setSettings(value)
        setReminder(value.default_reminder_days_before === null ? "" : String(value.default_reminder_days_before))
        setAllowedTypes(value.allowed_mime_types || [])
        setDocxExport(Boolean(value.export_formats?.includes("docx") || value.export_formats?.includes("application/vnd.openxmlformats-officedocument.wordprocessingml.document")))
        setConsentText(value.esign_consent_text || "")
        setConsentVersion(value.esign_consent_version || "")
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load document settings"))
  }, [])

  function toggleMimeType(type: string) {
    const current = allowedTypes.length ? allowedTypes : UPLOAD_TYPES.map(([mime]) => mime)
    const next = current.includes(type) ? current.filter((value) => value !== type) : [...current, type]
    setAllowedTypes(next.length === UPLOAD_TYPES.length ? [] : next)
  }

  async function save() {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const result = await apiFetch<Settings>("/api/documents/settings", {
        method: "PUT",
        body: {
          default_reminder_days_before: reminder === "" ? null : Number(reminder),
          allowed_mime_types: allowedTypes,
          export_formats: docxExport ? ["docx"] : [],
          esign_consent_text: consentText,
          esign_consent_version: consentVersion,
        },
      })
      setSettings(result)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save document settings")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Documents" title="Document settings" description="Controls saved in this workspace and shared by its members." />
      {!settings ? (
        <p role="status" className="text-sm text-muted-foreground">Loading settings…</p>
      ) : (
        <>
          {!settings.can_manage ? <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Only workspace owners and admins can change these settings.</p> : null}
          {error ? <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p> : null}
          {saved ? <p role="status" className="rounded-lg bg-muted px-3 py-2 text-xs text-foreground">Settings saved.</p> : null}

          <Panel title="Uploads and reminders" description="File handling and expiry reminders for this workspace.">
            <div className="space-y-4">
              <div>
                <Label>Maximum upload size</Label>
                <p className="mt-1 text-sm font-medium">{formatFileSize(Number(settings.max_upload_bytes))}</p>
                <p className="mt-1 text-xs text-muted-foreground">This limit is inherited from the private Storage bucket and cannot exceed its server-side limit.</p>
              </div>
              <div className="space-y-2">
                <Label>Allowed upload formats</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {UPLOAD_TYPES.map(([mime, label]) => {
                    const enabled = allowedTypes.length === 0 || allowedTypes.includes(mime)
                    return (
                      <label key={mime} className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={enabled} disabled={!settings.can_manage}
                          onChange={() => toggleMimeType(mime)} className="size-4 accent-[var(--primary)]" />
                        {label}
                      </label>
                    )
                  })}
                </div>
                <p className="text-[11px] text-muted-foreground">Leaving every format enabled stores an empty allow-list; the application still validates the file's actual type.</p>
              </div>
              <div className="max-w-xs space-y-1.5">
                <Label htmlFor="default-reminder">Default expiry reminder (days)</Label>
                <Input id="default-reminder" type="number" min={0} max={365} value={reminder}
                  onChange={(event) => setReminder(event.target.value)} disabled={!settings.can_manage} placeholder="No default" />
              </div>
            </div>
          </Panel>

          <Panel title="Export formats" description="Formats available to the workspace's saved templates.">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={docxExport} disabled={!settings.can_manage}
                onChange={(event) => setDocxExport(event.target.checked)} className="size-4 accent-[var(--primary)]" />
              Microsoft Word (.docx)
            </label>
          </Panel>

          <Panel title="Electronic-signing consent" description="This exact text and version are shown to signers and recorded with the signature.">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="consent-version">Consent version</Label>
                <Input id="consent-version" value={consentVersion} onChange={(event) => setConsentVersion(event.target.value)}
                  maxLength={80} disabled={!settings.can_manage} placeholder="e.g. 2026-01" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="consent-text">Consent text</Label>
                <Textarea id="consent-text" value={consentText} onChange={(event) => setConsentText(event.target.value)}
                  rows={7} maxLength={12000} disabled={!settings.can_manage}
                  placeholder="Write the electronic-signing consent wording your workspace will use." />
              </div>
            </div>
          </Panel>

          {settings.can_manage ? (
            <div className="flex justify-end">
              <Button onClick={save} disabled={busy}>
                {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Save className="mr-1.5 size-4" />}
                Save settings
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
