"use client"

import { useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { SignInAuthScreen } from "@firebase-oss/ui-react"
import type { UserCredential } from "firebase/auth"
import { establishFirebaseSession } from "@/lib/auth/firebase-browser-session"

function safeNextPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard"
  if (/[\u0000-\u001f\u007f]/.test(value) || /^\/[a-z][a-z0-9+.-]*:/i.test(value)) return "/dashboard"
  return value
}

export function FirebaseSignIn() {
  const router = useRouter()
  const search = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSignIn(credential: UserCredential) {
    setPending(true)
    setError(null)
    try {
      if (!credential.user.emailVerified) {
        setError("Verify your email address before signing in.")
        return
      }
      const result = await establishFirebaseSession(credential.user)
      if (!result.ok) throw new Error(result.message || "Firebase session could not be established.")
      router.replace(safeNextPath(search.get("next")))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not establish your Bower session.")
    } finally {
      setPending(false)
    }
  }

  return <div aria-busy={pending}>
    {error ? <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p> : null}
    <SignInAuthScreen onSignIn={onSignIn} />
  </div>
}
