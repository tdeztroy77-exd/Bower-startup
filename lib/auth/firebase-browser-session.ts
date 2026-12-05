"use client"

import type { User } from "firebase/auth"

export interface FirebaseSessionResult {
  ok: boolean
  code?: string
  message?: string
}

const inFlightSessions = new Map<string, Promise<FirebaseSessionResult>>()

export async function establishFirebaseSession(
  user: User,
  legacyAccessToken?: string,
): Promise<FirebaseSessionResult> {
  const idToken = await user.getIdToken()
  const key = `${user.uid}:${legacyAccessToken ?? ""}`
  const existing = inFlightSessions.get(key)
  if (existing) return existing

  const operation = (async () => {
    let token = idToken

    const send = async (currentToken: string) => {
      const response = await fetch("/api/auth/session", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idToken: currentToken,
          ...(legacyAccessToken ? { legacyAccessToken } : {}),
        }),
      })
      const data = await response.json().catch(() => ({}))
      return {
        response,
        data: data as { code?: string; error?: string },
      }
    }

    let result = await send(token)
    if (
      result.data.code === "ROLE_REFRESH_REQUIRED" ||
      result.data.code === "EMAIL_VERIFICATION_REQUIRED"
    ) {
      // A refreshed token carries the newly assigned role claim or verified
      // email claim after Firebase has updated the account record.
      token = await user.getIdToken(true)
      result = await send(token)
    }

    if (!result.response.ok) {
      return {
        ok: false,
        code: result.data.code,
        message: result.data.error || "Could not establish a secure Bower session",
      }
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("bower:firebase-session-ready"))
    }
    return { ok: true }
  })()

  inFlightSessions.set(key, operation)
  try {
    return await operation
  } finally {
    inFlightSessions.delete(key)
  }
}
