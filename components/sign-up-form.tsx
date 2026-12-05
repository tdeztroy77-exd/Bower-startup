"use client"

import { useState, type FormEvent } from "react"
import { createUserWithEmailAndPassword, sendEmailVerification } from "firebase/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2 } from "lucide-react"
import Link from "next/link"
import { getFirebaseAuth } from "@/lib/firebase/client"

export default function SignUpForm() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    setSuccess(false)

    try {
      const credential = await createUserWithEmailAndPassword(
        getFirebaseAuth(),
        email.trim(),
        password,
      )
      await sendEmailVerification(credential.user, {
        url: `${process.env.NEXT_PUBLIC_APP_URL || window.location.origin}/auth/login?verified=true`,
      })
      setSuccess(true)
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      setError(
        code === "auth/email-already-in-use"
          ? "An account with that email already exists. Try signing in instead."
          : code === "auth/weak-password"
            ? "Choose a stronger password with at least 8 characters."
            : code === "auth/too-many-requests"
              ? "Too many attempts. Wait a little and try again."
              : cause instanceof Error
                ? cause.message
                : "Could not create your account. Please try again.",
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-foreground">
        Start your free trial
      </h1>
      <p className="mt-1.5 text-[13px] text-muted-foreground">
        14 days of full access. No card required.
      </p>

      <form onSubmit={handleSubmit} className="mt-7 space-y-4">
        {error && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3.5 py-2.5 text-[12.5px] text-destructive">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-xl border border-success/20 bg-success/[0.07] px-3.5 py-2.5 text-[12.5px] text-success">
            Account created. Check your inbox and verify your email before signing in.
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-[12.5px]">Work email</Label>
          <Input id="email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email" className="h-10 rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-[12.5px]">Password</Label>
          <Input id="password" name="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" className="h-10 rounded-xl" />
          <p className="text-[11px] text-muted-foreground">At least 8 characters.</p>
        </div>

        <Button type="submit" disabled={pending} className="h-10 w-full rounded-xl">
          {pending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating your workspace…</> : "Create your workspace"}
        </Button>

        <p className="text-[11px] leading-5 text-muted-foreground">
          By creating an account you agree to our{" "}
          <Link href="/legal/terms" className="underline decoration-border underline-offset-2 hover:text-foreground">terms</Link>
          {" "}and{" "}
          <Link href="/legal/privacy" className="underline decoration-border underline-offset-2 hover:text-foreground">privacy policy</Link>.
        </p>
      </form>
    </div>
  )
}
