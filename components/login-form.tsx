"use client"

import { useEffect, useState, type FormEvent } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { signInWithEmailAndPassword, sendEmailVerification, reload, type User } from "firebase/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CheckCircle2, Loader2 } from "lucide-react"
import Link from "next/link"
import { getFirebaseAuth } from "@/lib/firebase/client"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"
import { establishFirebaseSession } from "@/lib/auth/firebase-browser-session"
import { createLegacyClient } from "@/lib/supabase/client"

function safeNextPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard"
  if (/[\u0000-\u001f\u007f]/.test(value)) return "/dashboard"
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return "/dashboard"
  return value
}
export default function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, status, message } = useFirebaseAuth()
  const [email, setEmail] = useState(user?.email ?? "")
  const [pendingFirebaseUser, setPendingFirebaseUser] = useState<User | null>(null)
  const [password, setPassword] = useState("")
  const [legacyPassword, setLegacyPassword] = useState("")
  const [needsLegacyPassword, setNeedsLegacyPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (user?.email) setEmail(user.email)
  }, [user?.email])

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(safeNextPath(searchParams.get("next")))
    }
  }, [status, router, searchParams])

  async function linkLegacyAccount(currentUser: import("firebase/auth").User, oldPassword: string) {
    const legacy = createLegacyClient()
    let legacyAccessToken = (await legacy.auth.getSession()).data.session?.access_token ?? null

    if (!legacyAccessToken) {
      const { data, error: legacyError } = await legacy.auth.signInWithPassword({
        email: currentUser.email ?? email,
        password: oldPassword,
      })
      if (legacyError || !data.session?.access_token) {
        throw new Error("That previous Bower password could not verify the existing account.")
      }
      legacyAccessToken = data.session.access_token
    }

    try {
      const result = await establishFirebaseSession(currentUser, legacyAccessToken)
      if (!result.ok) throw new Error(result.message || "Could not connect the existing account.")
      return true
    } finally {
      await legacy.auth.signOut()
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    setNotice(null)

    try {
      if (needsLegacyPassword || status === "legacy-link-required") {
        const currentUser = pendingFirebaseUser ?? user
        if (!currentUser) throw new Error("Your Firebase session expired. Sign in again.")
        await linkLegacyAccount(currentUser, legacyPassword)
        router.replace(safeNextPath(searchParams.get("next")))
        return
      }

      const credential = await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password)
      setPendingFirebaseUser(credential.user)
      await reload(credential.user)

      if (!credential.user.emailVerified) {
        await sendEmailVerification(credential.user, {
          url: `${window.location.origin}/auth/login?verified=true`,
        })
        setNotice("Please verify your email. We’ve sent you a fresh verification link.")
        return
      }

      const result = await establishFirebaseSession(credential.user)
      if (result.ok) {
        router.replace(safeNextPath(searchParams.get("next")))
        return
      }

      if (result.code === "EMAIL_VERIFICATION_REQUIRED") {
        setNotice("Firebase is still updating your email verification. Wait a moment, then try signing in again.")
        return
      }

      if (result.code === "LEGACY_ACCOUNT_LINK_REQUIRED") {
        // First try the same password. If the old Supabase account used a
        // different password, reveal a separate one-time migration field.
        try {
          await linkLegacyAccount(credential.user, password)
          router.replace(safeNextPath(searchParams.get("next")))
          return
        } catch {
          setNeedsLegacyPassword(true)
          setNotice("Your existing Bower records are safe. Enter the password you used before the Firebase sign-in update to connect them.")
          return
        }
      }

      throw new Error(result.message || "Could not establish a secure Bower session.")
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      const friendly =
        code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found"
          ? "Email or password is incorrect."
          : code === "auth/too-many-requests"
            ? "Too many attempts. Wait a little and try again."
            : cause instanceof Error
              ? cause.message
              : "Could not sign in. Please try again."
      setError(friendly)
    } finally {
      setPending(false)
    }
  }

  const justReset = searchParams.get("reset") === "success"
  const justVerified = searchParams.get("verified") === "true"
  const partialSignOut = searchParams.get("signout") === "partial"

  return (
    <div>
      <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground">Sign in</h1>
      <p className="mt-1.5 text-[13px] text-muted-foreground">Back to your portfolio.</p>

      <form onSubmit={handleSubmit} className="mt-7 space-y-4">
        {justReset && (
          <div className="flex items-start gap-2 rounded-xl border border-success/20 bg-success/[0.07] px-3.5 py-2.5 text-[12.5px] text-success">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>Password reset. Sign in with your new password.</span>
          </div>
        )}
        {justVerified && (
          <div className="flex items-start gap-2 rounded-xl border border-success/20 bg-success/[0.07] px-3.5 py-2.5 text-[12.5px] text-success">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>Email verified. You can sign in now.</span>
          </div>
        )}
        {partialSignOut && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3.5 py-2.5 text-[12.5px] text-destructive">
            This device has been signed out, but Bower could not confirm that every other device session was revoked. Please retry after your account configuration is restored.
          </div>
        )}
        {(error || (status === "error" ? message : null)) && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3.5 py-2.5 text-[12.5px] text-destructive">
            {error || message}
          </div>
        )}
        {(notice || (status === "email-verification-required" ? message : null)) && (
          <div className="rounded-xl border border-success/20 bg-success/[0.07] px-3.5 py-2.5 text-[12.5px] text-success">
            {notice || message}
          </div>
        )}

        {!needsLegacyPassword && status !== "legacy-link-required" && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-[12.5px]">Email</Label>
              <Input id="email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email" className="h-10 rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-[12.5px]">Password</Label>
                <Link href="/auth/forgot-password" className="text-[11.5px] font-medium text-muted-foreground hover:text-primary">Forgot password?</Link>
              </div>
              <Input id="password" name="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" className="h-10 rounded-xl" />
            </div>
          </>
        )}

        {(needsLegacyPassword || status === "legacy-link-required") && (
          <div className="space-y-1.5">
            <p className="text-sm text-muted-foreground">Connect your existing Bower account to preserve your properties, company memberships and records.</p>
            <Label htmlFor="legacy-password" className="text-[12.5px]">Previous Bower password</Label>
            <Input id="legacy-password" name="legacyPassword" type="password" value={legacyPassword} onChange={(event) => setLegacyPassword(event.target.value)} required autoComplete="current-password" className="h-10 rounded-xl" />
          </div>
        )}

        <Button type="submit" disabled={pending || status === "loading" || status === "syncing"} className="h-10 w-full rounded-xl">
          {pending || status === "syncing" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Signing in…</> : needsLegacyPassword || status === "legacy-link-required" ? "Connect existing account" : "Sign in"}
        </Button>
      </form>
    </div>
  )
}
