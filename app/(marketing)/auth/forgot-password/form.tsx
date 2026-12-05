"use client"

import { useState, type FormEvent } from "react"
import { sendPasswordResetEmail } from "firebase/auth"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { KeyRound, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react"
import Link from "next/link"
import { getFirebaseAuth } from "@/lib/firebase/client"

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("")
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      await sendPasswordResetEmail(getFirebaseAuth(), email.trim(), {
        url: `${process.env.NEXT_PUBLIC_APP_URL || window.location.origin}/auth/login?reset=success`,
      })
    } catch (cause) {
      // Keep the response generic so the form does not disclose whether an
      // address has a Firebase account.
      const code = (cause as { code?: string })?.code
      if (code !== "auth/user-not-found" && code !== "auth/invalid-email") {
        setError("We could not send the reset email right now. Please try again shortly.")
        setPending(false)
        return
      }
    }
    setSent(true)
    setPending(false)
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="space-y-1">
        <div className="flex justify-center mb-2"><KeyRound className="h-10 w-10 text-primary" /></div>
        <CardTitle className="text-center text-[22px] font-semibold tracking-[-0.02em]">Reset your password</CardTitle>
        <CardDescription className="text-center">Enter your email and we’ll send a reset link if the account exists.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          {sent && (
            <div className="flex items-start gap-2 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>If the address is on file, you’ll receive a reset email shortly. Check your spam folder too.</span>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email" className="h-10 rounded-xl" />
          </div>
          <Button type="submit" disabled={pending} className="h-10 w-full rounded-xl">
            {pending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending…</> : "Send reset link"}
          </Button>
          <div className="text-center text-sm text-muted-foreground">
            <Link href="/auth/login" className="inline-flex items-center gap-1 text-primary hover:underline"><ArrowLeft className="h-3 w-3" />Back to sign in</Link>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
