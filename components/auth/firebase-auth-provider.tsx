"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import {
  onIdTokenChanged,
  reload,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth"
import { getFirebaseAuth } from "@/lib/firebase/client"
import { establishFirebaseSession, type FirebaseSessionResult } from "@/lib/auth/firebase-browser-session"

export type FirebaseAuthStatus =
  | "loading"
  | "unavailable"
  | "signed-out"
  | "syncing"
  | "authenticated"
  | "email-verification-required"
  | "legacy-link-required"
  | "error"

interface FirebaseAuthContextValue {
  user: User | null
  status: FirebaseAuthStatus
  message: string | null
  syncSession: (legacyAccessToken?: string) => Promise<FirebaseSessionResult>
  signOut: () => Promise<void>
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null)

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<FirebaseAuthStatus>("loading")
  const [message, setMessage] = useState<string | null>(null)

  const syncUser = useCallback(async (currentUser: User, legacyAccessToken?: string) => {
    if (!currentUser.emailVerified) {
      setStatus("email-verification-required")
      setMessage("Verify your email address to finish signing in.")
      return { ok: false, code: "EMAIL_VERIFICATION_REQUIRED" } satisfies FirebaseSessionResult
    }

    setStatus("syncing")
    const result = await establishFirebaseSession(currentUser, legacyAccessToken)

    if (result.ok) {
      setStatus("authenticated")
      setMessage(null)
    } else if (result.code === "EMAIL_VERIFICATION_REQUIRED") {
      setStatus("email-verification-required")
      setMessage(result.message ?? "Verify your email address to finish signing in.")
    } else if (result.code === "LEGACY_ACCOUNT_LINK_REQUIRED") {
      setStatus("legacy-link-required")
      setMessage(result.message ?? "Verify your existing Bower account to connect your data.")
    } else {
      setStatus("error")
      setMessage(result.message ?? "Could not establish a secure Bower session.")
    }

    return result
  }, [])

  useEffect(() => {
    let unsubscribe: (() => void) | undefined

    try {
      const auth = getFirebaseAuth()
      unsubscribe = onIdTokenChanged(auth, async (nextUser) => {
        setUser(nextUser)
        setMessage(null)

        if (!nextUser) {
          setStatus("signed-out")
          return
        }

        try {
          await reload(nextUser)
          if (!nextUser.emailVerified) {
            setStatus("email-verification-required")
            setMessage("Check your inbox and verify your email address.")
            return
          }
          await syncUser(nextUser)
        } catch (error) {
          console.error("[auth] Firebase session synchronization failed", error)
          setStatus("error")
          setMessage("Could not verify your Bower session. Please sign in again.")
        }
      })
    } catch (error) {
      console.error("[auth] Firebase client is unavailable", error)
      setStatus("unavailable")
      setMessage("Firebase Authentication is not configured for this deployment.")
    }

    return () => unsubscribe?.()
  }, [syncUser])

  const syncSession = useCallback(
    async (legacyAccessToken?: string) => {
      if (!user) {
        return { ok: false, code: "SIGNED_OUT", message: "Sign in before continuing." }
      }
      try {
        return await syncUser(user, legacyAccessToken)
      } catch (error) {
        console.error("[auth] Could not synchronize Firebase session", error)
        setStatus("error")
        const result = {
          ok: false,
          code: "SESSION_SYNC_FAILED",
          message: "Could not establish a secure Bower session. Please try again.",
        }
        setMessage(result.message)
        return result
      }
    },
    [syncUser, user],
  )

  const signOut = useCallback(async () => {
    try {
      await firebaseSignOut(getFirebaseAuth())
    } finally {
      await fetch("/api/auth/signout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => undefined)
      setUser(null)
      setStatus("signed-out")
      setMessage(null)
    }
  }, [])

  const value = useMemo(
    () => ({ user, status, message, syncSession, signOut }),
    [user, status, message, syncSession, signOut],
  )

  return <FirebaseAuthContext.Provider value={value}>{children}</FirebaseAuthContext.Provider>
}

export function useFirebaseAuth() {
  const value = useContext(FirebaseAuthContext)
  if (!value) {
    throw new Error("useFirebaseAuth must be used inside FirebaseAuthProvider")
  }
  return value
}
