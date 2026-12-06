"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { signOutAllDevices } from "@/lib/actions/settings"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"

export function SignOutAllDevicesButton() {
  const router = useRouter()
  const { signOut } = useFirebaseAuth()
  const [pending, setPending] = useState(false)

  async function handleClick() {
    if (pending) return
    setPending(true)
    let fullyRevoked = false
    try {
      const result = await signOutAllDevices()
      fullyRevoked = "success" in result && result.success
    } catch {
      // Still clear this browser if server-side revocation fails.
    }
    await signOut()
    router.replace(fullyRevoked ? "/auth/login" : "/auth/login?signout=partial")
    router.refresh()
  }

  return <Button type="button" variant="outline" size="sm" disabled={pending} onClick={handleClick} className="rounded-lg border-destructive/30 bg-card text-destructive hover:bg-destructive/[0.06] hover:text-destructive">
    {pending ? "Revoking sessions…" : "Sign out all devices"}
  </Button>
}
