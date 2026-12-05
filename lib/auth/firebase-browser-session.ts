"use client"

import type { User } from "firebase/auth"

export interface FirebaseSessionResult {
  ok: boolean
  code?: string
  message?: string
}

export async function establishFirebaseSession(
  user: User,
  legacyAccessToken?: string,
): Promise<FirebaseSessionResult> {
  let idToken = await user.getIdToken()

  const send = async (token: string) => {
    const response = await fetch("/api/auth/session", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        idToken: token,
        ...(legacyAccessToken ? { legacyAccessToken } : {}),
      }),
    })
    const data = await response.json().catch(() => ({}))
    return {
      response,
      data: data as { code?: string; error?: string },
    }
  }

  let result = await send(idToken)
  if (result.data.code === "ROLE_REFRESH_REQUIRED") {
    idToken = await user.getIdToken(true)
    result = await send(idToken)
  }

  if (!result.response.ok) {
    return {
      ok: false,
      code: result.data.code,
      message: result.data.error || "Could not establish a secure Bower session",
    }
  }

  return { ok: true }
}
