"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StatusPill } from "@/components/dashboard/status-pill"

export function TwoFactorManager() {
  const [enabled, setEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [secret, setSecret] = useState<string | null>(null)
  const [otpauth, setOtpauth] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/auth/2fa/status").then((r) => r.json()).then((d) => setEnabled(Boolean(d.enabled))).finally(() => setLoading(false))
  }, [])

  async function setup() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/auth/2fa/setup", { method: "POST" })
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      setSecret(data.secret)
      setOtpauth(data.otpauth)
    } else {
      setMessage(data.error || "Setup failed")
    }
    setBusy(false)
  }

  async function verify() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/auth/2fa/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      setEnabled(true)
      setSecret(null)
      setOtpauth(null)
      setCode("")
      setBackupCodes(data.backupCodes || [])
    } else {
      setMessage(data.error || "Verification failed")
    }
    setBusy(false)
  }

  async function disable() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/auth/2fa/disable", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      setEnabled(false)
      setCode("")
      setBackupCodes(null)
      setMessage("Two-factor authentication disabled.")
    } else {
      setMessage(data.error || "Disable failed")
    }
    setBusy(false)
  }

  if (loading) return <p className="px-5 py-4 text-[13px] text-muted-foreground">Loading...</p>

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex items-center gap-2">
        <StatusPill tone={enabled ? "success" : "neutral"} dot>{enabled ? "Enabled" : "Disabled"}</StatusPill>
      </div>
      {message ? <p className="text-[12px] text-muted-foreground">{message}</p> : null}

      {!enabled && !secret ? (
        <Button size="sm" className="rounded-lg" onClick={setup} disabled={busy}>Enable 2FA</Button>
      ) : null}

      {secret ? (
        <div className="space-y-2 rounded-lg border border-border/60 p-3">
          <p className="text-[12px] text-muted-foreground">Add this secret to your authenticator app:</p>
          <code className="block break-all rounded bg-secondary px-2 py-1 text-[12px]">{secret}</code>
          {otpauth ? <p className="text-[11px] text-muted-foreground break-all">{otpauth}</p> : null}
          <div className="flex gap-2">
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit code" />
            <Button size="sm" className="rounded-lg" onClick={verify} disabled={busy || !code.trim()}>Verify</Button>
          </div>
        </div>
      ) : null}

      {backupCodes ? (
        <div className="space-y-2 rounded-lg border border-border/60 p-3">
          <p className="text-[12px] text-muted-foreground">Save these backup codes:</p>
          <div className="grid grid-cols-2 gap-1 text-[12px] font-mono">
            {backupCodes.map((c) => <span key={c}>{c}</span>)}
          </div>
        </div>
      ) : null}

      {enabled ? (
        <div className="flex gap-2">
          <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code to disable" />
          <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={disable} disabled={busy || !code.trim()}>Disable 2FA</Button>
        </div>
      ) : null}
    </div>
  )
}
