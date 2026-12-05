"use client"

import { useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"
import { createLegacyClient } from "@/lib/supabase/client"

export function SignOutButton({
  children,
  className,
  ariaLabel,
}: {
  children: ReactNode
  className?: string
  ariaLabel?: string
}) {
  const router = useRouter()
  const { signOut } = useFirebaseAuth()
  const [pending, setPending] = useState(false)

  async function handleSignOut() {
    if (pending) return
    setPending(true)
    try {
      await signOut()
      await createLegacyClient().auth.signOut().catch(() => undefined)
    } finally {
      router.replace("/auth/login")
      router.refresh()
      setPending(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={pending}
      aria-label={ariaLabel}
      className={className}
    >
      {children}
    </button>
  )
}
