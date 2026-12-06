"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  updateProfile,
} from "firebase/auth"
import { Loader2, MailCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { COMPANY_DEPARTMENTS } from "@/lib/company/types"
import { getFirebaseAuth } from "@/lib/firebase/client"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"
import { establishFirebaseSession } from "@/lib/auth/firebase-browser-session"
import { createLegacyClient } from "@/lib/supabase/client"

export function AcceptInviteForm({
  token,
  email,
  defaultName,
  companyName,
  role,
}: {
  token: string
  email: string
  defaultName?: string | null
  companyName: string
  role: string
}) {
  const router = useRouter()
  const { user, status } = useFirebaseAuth()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [name, setName] = useState(defaultName ?? "")
  const [password, setPassword] = useState("")
  const [department, setDepartment] = useState("")
  const [jobTitle, setJobTitle] = useState("")

  const invitePath = `/auth/accept-invite?token=${encodeURIComponent(token)}`
  const loginHref = `/auth/login?next=${encodeURIComponent(invitePath)}`
  const getContinueUrl = () => `${window.location.origin}${invitePath}`

  async function acceptInvitation() {
    const response = await fetch("/api/invitations/accept", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token,
        name: name.trim() || undefined,
        department: department || undefined,
        job_title: jobTitle.trim() || undefined,
      }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data?.error ?? "Could not accept this invitation")
    router.push("/dashboard/company")
    router.refresh()
  }

  async function establishIdentity(firebaseUser: import("firebase/auth").User, suppliedPassword: string) {
    let result = await establishFirebaseSession(firebaseUser)
    if (result.code !== "LEGACY_ACCOUNT_LINK_REQUIRED") return result

    // If a previous Supabase session is still present, use it as proof first.
    const legacy = createLegacyClient()
    let legacyToken = (await legacy.auth.getSession()).data.session?.access_token ?? null

    if (!legacyToken) {
      const { data, error: legacyError } = await legacy.auth.signInWithPassword({
        email,
        password: suppliedPassword,
      })
      if (!legacyError) legacyToken = data.session?.access_token ?? null
    }

    if (legacyToken) {
      try {
        result = await establishFirebaseSession(firebaseUser, legacyToken)
      } finally {
        await legacy.auth.signOut()
      }
    }
    return result
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    setNotice(null)

    try {
      if (user && status === "authenticated") {
        await acceptInvitation()
        return
      }

      if (user && status === "legacy-link-required") {
        setNotice("Connect your existing Bower account first. Sign in to verify the previous account, then return to this invitation.")
        return
      }

      let firebaseUser = user
      if (!firebaseUser) {
        try {
          const credential = await createUserWithEmailAndPassword(getFirebaseAuth(), email, password)
          firebaseUser = credential.user
          if (name.trim()) await updateProfile(firebaseUser, { displayName: name.trim() })
        } catch (cause) {
          if ((cause as { code?: string })?.code !== "auth/email-already-in-use") throw cause
          firebaseUser = (await signInWithEmailAndPassword(getFirebaseAuth(), email, password)).user
        }
      }

      if (!firebaseUser) throw new Error("Could not establish your Firebase account.")

      if (!firebaseUser.emailVerified) {
        await sendEmailVerification(firebaseUser, { url: getContinueUrl() })
        setNotice("Check your email and verify your address. This invitation will be waiting when you return.")
        return
      }

      const sessionResult = await establishIdentity(firebaseUser, password)
      if (!sessionResult.ok) {
        if (sessionResult.code === "EMAIL_VERIFICATION_REQUIRED") {
          setNotice("Firebase is still updating your email verification. Wait a moment and return to this invitation.")
          return
        }
        if (sessionResult.code === "LEGACY_ACCOUNT_LINK_REQUIRED") {
          setNotice("This email already has a Bower account. Sign in with that account to connect your existing records, then return to this invitation.")
          return
        }
        throw new Error(sessionResult.message || "Could not establish your Bower session.")
      }

      await acceptInvitation()
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      setError(
        code === "auth/invalid-credential" || code === "auth/wrong-password"
          ? "That password did not match this Firebase account. If you already use Bower, sign in first and connect your previous account."
          : code === "auth/weak-password"
            ? "Choose a password with at least 8 characters."
            : cause instanceof Error
              ? cause.message
              : "Could not accept this invitation. Please try again.",
      )
    } finally {
      setPending(false)
    }
  }

  const isReady = Boolean(user && status === "authenticated")
  const needsLegacyLink = status === "legacy-link-required"
  const needsVerification = status === "email-verification-required"

  return (
    <form onSubmit={onSubmit} className="mt-7 space-y-4">
      {error ? (
        <div className="rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3.5 py-2.5 text-[12.5px] text-destructive">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-success/20 bg-success/[0.07] px-3.5 py-2.5 text-[12.5px] text-success">
          <MailCheck className="mt-0.5 size-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="email" className="text-[12.5px]">Work email</Label>
        <Input id="email" type="email" value={email} readOnly disabled className="h-10 rounded-xl bg-muted/50" />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="name" className="text-[12.5px]">Your name</Label>
        <Input id="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Ada Kamau" autoComplete="name" className="h-10 rounded-xl" />
      </div>

      {!isReady && !needsLegacyLink && !needsVerification && (
        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-[12.5px]">Password</Label>
          <Input id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" placeholder="••••••••" className="h-10 rounded-xl" />
          <p className="text-[11px] leading-5 text-muted-foreground">
            Create your Bower password, or use your existing Firebase password.
          </p>
        </div>
      )}

      {needsVerification && (
        <div className="space-y-2">
          <p className="text-[12px] text-muted-foreground">
            Verify your email from the link we sent. Return here afterwards to finish joining {companyName}.
          </p>
          {user ? (
            <Button
              type="button"
              variant="outline"
              className="w-full rounded-xl"
              onClick={async () => {
                try {
                  await sendEmailVerification(user, { url: getContinueUrl() })
                  setNotice("A new verification email has been sent.")
                } catch {
                  setError("Could not resend the verification email. Please try again shortly.")
                }
              }}
            >
              Resend verification email
            </Button>
          ) : null}
        </div>
      )}

      {needsLegacyLink && (
        <div className="rounded-xl border border-border bg-muted/30 p-3 text-[12.5px] text-muted-foreground">
          Your existing Bower account needs to be connected before this invitation can be accepted.
          <Link href={loginHref} className="mt-2 inline-block font-semibold text-primary underline underline-offset-2">
            Sign in and connect your existing account
          </Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="department" className="text-[12.5px]">Department</Label>
          <select id="department" value={department} onChange={(event) => setDepartment(event.target.value)} className="h-10 w-full rounded-xl border border-input bg-input px-3 text-[13.5px] text-foreground">
            <option value="">Select…</option>
            {COMPANY_DEPARTMENTS.map((item) => (
              <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="job-title" className="text-[12.5px]">Job title</Label>
          <Input id="job-title" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} maxLength={120} placeholder="Property manager" className="h-10 rounded-xl" />
        </div>
      </div>

      {!needsLegacyLink && (
        <Button type="submit" disabled={pending || status === "loading" || status === "syncing" || needsVerification} className="h-10 w-full rounded-xl">
          {pending || status === "syncing" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Joining…</> : isReady ? `Join ${companyName}` : needsVerification ? "Verify your email first" : `Continue to join ${companyName}`}
        </Button>
      )}

      <p className="text-[11px] leading-5 text-muted-foreground">
        You will join <span className="font-medium text-foreground">{companyName}</span> as{" "}
        <span className="font-medium text-foreground">{role}</span>.
      </p>
    </form>
  )
}
