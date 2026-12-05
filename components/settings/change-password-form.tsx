"use client"

import { useState, type FormEvent } from "react"
import { updatePassword as updateFirebasePassword } from "firebase/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"

export function ChangePasswordForm() {
  const { user } = useFirebaseAuth()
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
      if (!user) throw new Error("Sign in again before changing your password.")
      if (password.length < 8) throw new Error("Use at least 8 characters.")
      await updateFirebasePassword(user, password)
      setPassword("")
      setSuccess(true)
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      setError(
        code === "auth/requires-recent-login"
          ? "For security, sign out and sign back in before changing your password."
          : code === "auth/weak-password"
            ? "Choose a stronger password."
            : cause instanceof Error
              ? cause.message
              : "Could not update your password.",
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      {success ? <p role="status" className="text-xs text-success">Your Firebase password was updated.</p> : null}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="new_password">New password</Label>
          <Input
            id="new_password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
            autoComplete="new-password"
          />
          <p className="text-[11px] leading-4 text-muted-foreground">At least eight characters.</p>
        </div>
      </div>
      <Button type="submit" size="sm" disabled={pending} className="rounded-lg">
        {pending ? "Updating…" : "Update password"}
      </Button>
    </form>
  )
}
