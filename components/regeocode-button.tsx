"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"

type GeocodeBatch = {
  error?: string
  updated: number
  unmatched: number
  remaining: number
  batchSize: number
  nextCursor: string | null
}

export function RegeocodeButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")

  async function run() {
    setBusy(true)
    setMessage("")
    let updated = 0
    let remaining = 0
    let unmatched = 0
    let afterId: string | null = null

    try {
      while (true) {
        const response: Response = await fetch("/api/properties/geocode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ afterId }),
        })
        const data: GeocodeBatch = await response.json()
        if (!response.ok) throw new Error(data.error || "Unable to update locations")

        updated += data.updated
        unmatched += data.unmatched
        remaining = data.remaining
        afterId = data.nextCursor
        setMessage(`${updated} updated · ${unmatched} unmatched · ${remaining} still need coordinates`)

        if (!afterId || data.batchSize < 2) break
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to update locations")
    } finally {
      router.refresh()
      setBusy(false)
    }
  }

  return <div className="flex items-center gap-2">
    <Button type="button" variant="outline" size="sm" onClick={run} disabled={busy}>
      <RefreshCw className={`mr-2 size-3.5 ${busy ? "animate-spin" : ""}`} /> {busy ? "Updating locations" : "Update locations"}
    </Button>
    {message && <span className="text-xs text-muted-foreground" role="status">{message}</span>}
  </div>
}
