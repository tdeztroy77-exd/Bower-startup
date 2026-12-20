"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { StatusPill } from "@/components/dashboard/status-pill"

type Props = { connected: boolean; accountEmail: string | null }

export function QuickBooksConnection({ connected, accountEmail }: Props) {
  const [isConnected, setIsConnected] = useState(connected)
  const [label, setLabel] = useState(accountEmail)
  const [busy, setBusy] = useState(false)

  async function disconnect() {
    if (!confirm("Disconnect QuickBooks?")) return
    setBusy(true)
    const res = await fetch("/api/connections/quickbooks/disconnect", { method: "POST" })
    if (res.ok) { setIsConnected(false); setLabel(null) }
    setBusy(false)
  }

  return (
    <div className="flex items-center justify-between px-5 py-3">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-foreground">QuickBooks</p>
        {isConnected && label ? <p className="text-[12px] text-muted-foreground">Realm {label}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        {isConnected ? (
          <>
            <StatusPill tone="success" dot>Connected</StatusPill>
            <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={disconnect} disabled={busy}>Disconnect</Button>
          </>
        ) : (
          <>
            <StatusPill tone="neutral" dot>Not connected</StatusPill>
            <Button asChild size="sm" className="rounded-lg"><a href="/api/connections/quickbooks">Connect</a></Button>
          </>
        )}
      </div>
    </div>
  )
}
