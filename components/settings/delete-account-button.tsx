"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"

export function DeleteAccountButton() {
  const [busy, setBusy] = useState(false)
  const router = useRouter()
  async function handle() {
    if (!confirm("Delete your account permanently? This cannot be undone.")) return
    setBusy(true)
    const res = await fetch("/api/account/delete", { method: "POST" })
    if (res.ok) {
      router.push("/login")
      router.refresh()
    } else {
      const data = await res.json().catch(() => ({}))
      alert(data.error ?? "Could not delete account.")
      setBusy(false)
    }
  }
  return (
    <Button variant="destructive" size="sm" className="rounded-lg" onClick={handle} disabled={busy}>
      {busy ? "Deleting…" : "Delete account"}
    </Button>
  )
}