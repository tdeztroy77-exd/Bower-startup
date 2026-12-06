"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { SignInAuthScreen, SignUpAuthScreen } from "@firebase-oss/ui-react"
import { sendEmailVerification, signOut as firebaseSignOut, type UserCredential } from "firebase/auth"
import { Loader2, MailCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { COMPANY_DEPARTMENTS } from "@/lib/company/types"
import { getFirebaseAuth } from "@/lib/firebase/client"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"
import { establishFirebaseSession } from "@/lib/auth/firebase-browser-session"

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
  const [mode, setMode] = useState<"signin" | "signup">("signin")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [name, setName] = useState(defaultName ?? "")
  const [department, setDepartment] = useState("")
  const [jobTitle, setJobTitle] = useState("")

  const invitePath = `/auth/accept-invite?token=${encodeURIComponent(token)}`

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

  async function onFirebaseSignIn(credential: UserCredential) {
    setPending(true)
    setError(null)
    try {
      if (!credential.user.emailVerified) throw new Error("Verify your Firebase email address before accepting this invitation.")
      const result = await establishFirebaseSession(credential.user)
      if (!result.ok) throw new Error(result.message || "Could not establish your Bower session.")
      await acceptInvitation()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in and accept this invitation.")
    } finally {
      setPending(false)
    }
  }

  async function onFirebaseSignUp(credential: UserCredential) {
    setError(null)
    try {
      await sendEmailVerification(credential.user, { url: window.location.origin + invitePath })
      await firebaseSignOut(getFirebaseAuth())
      setNotice("Your Firebase account is created. Verify your email, return to this invitation, and sign in to accept it.")
      setMode("signin")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the verification email.")
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      if (!user || status !== "authenticated") throw new Error("Sign in with Firebase before accepting this invitation.")
      await acceptInvitation()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not accept this invitation.")
    } finally {
      setPending(false)
    }
  }

  if (!user || status !== "authenticated") {
    return (
      <section className="mt-7 space-y-4">
        <p className="text-sm text-muted-foreground">This invitation is for <strong className="text-foreground">{email}</strong>. Authenticate with Firebase to continue.</p>
        {error ? <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3.5 py-2.5 text-sm text-destructive">{error}</p> : null}
        {notice ? <div role="status" className="flex items-start gap-2 rounded-xl border border-success/20 bg-success/[0.07] px-3.5 py-2.5 text-sm text-success"><MailCheck className="mt-0.5 size-4 shrink-0" /><span>{notice}</span></div> : null}
        <div className="flex gap-2 border-b border-border pb-2">
          <button type="button" onClick={() => setMode("signin")} className={mode === "signin" ? "border-b-2 border-primary px-3 py-2 text-sm font-semibold" : "px-3 py-2 text-sm text-muted-foreground"}>Sign in</button>
          <button type="button" onClick={() => setMode("signup")} className={mode === "signup" ? "border-b-2 border-primary px-3 py-2 text-sm font-semibold" : "px-3 py-2 text-sm text-muted-foreground"}>Create account</button>
        </div>
        {pending ? <p className="text-sm text-muted-foreground"><Loader2 className="mr-2 inline size-4 animate-spin" />Completing Firebase authentication…</p> : null}
        {mode === "signin" ? <SignInAuthScreen onSignIn={onFirebaseSignIn} /> : <SignUpAuthScreen onSignUp={onFirebaseSignUp} />}
      </section>
    )
  }

  return (
    <form onSubmit={onSubmit} className="mt-7 space-y-4">
      {error ? <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3.5 py-2.5 text-sm text-destructive">{error}</p> : null}
      <div className="space-y-1.5">
        <Label htmlFor="invite-email" className="text-[12.5px]">Work email</Label>
        <Input id="invite-email" type="email" value={user.email ?? email} readOnly disabled className="h-10 rounded-xl bg-muted/50" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="invite-name" className="text-[12.5px]">Your name</Label>
        <Input id="invite-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Your name" autoComplete="name" className="h-10 rounded-xl" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="department" className="text-[12.5px]">Department</Label>
          <select id="department" value={department} onChange={(event) => setDepartment(event.target.value)} className="h-10 w-full rounded-xl border border-input bg-input px-3 text-[13.5px] text-foreground">
            <option value="">Select…</option>
            {COMPANY_DEPARTMENTS.map((item) => <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="job-title" className="text-[12.5px]">Job title</Label>
          <Input id="job-title" value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} maxLength={120} placeholder="Property manager" className="h-10 rounded-xl" />
        </div>
      </div>
      <Button type="submit" disabled={pending} className="h-10 w-full rounded-xl">
        {pending ? <><Loader2 className="mr-2 size-4 animate-spin" />Joining…</> : `Join ${companyName}`}
      </Button>
      <p className="text-[11px] leading-5 text-muted-foreground">You will join <span className="font-medium text-foreground">{companyName}</span> as <span className="font-medium text-foreground">{role}</span>.</p>
    </form>
  )
}
