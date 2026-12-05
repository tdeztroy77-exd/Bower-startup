"use client"

import { useState, type FormEvent } from "react"
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword as updateFirebasePassword,
} from "firebase/auth"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useFirebaseAuth } from "@/components/auth/firebase-auth-provider"

export function ChangePasswordForm() {
  const { user } = useFirebaseAuth()
  const [password, setPassword] = useState("")
  const [currentPassword, setCurrentPassword] = useState("")
  const [needsReauth, setNeedsReauth] = useState(false)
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

      if (needsReauth) {
        if (!user.email || !currentPassword) {
          throw new Error("Enter your current password to confirm this change.")
        }
        const credential = EmailAuthProvider.credential(user.email, currentPassword)
        await reauthenticateWithCredential(user, credential)
      }

      await updateFirebasePassword(user, password)
      setPassword("")
      setCurrentPassword("")
      setNeedsReauth(false)
      setSuccess(true)
    } catch (cause) {
      const code = (cause as { code?: string })?.code
      if (code === "auth/requires-recent-login") {
        setNeedsReauth(true)
        setError("Confirm your current password to continue.")
      } else if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
        setError("Your current password is incorrect.")
      } else if (code === "auth/weak-password") {
        setError("Choose a stronger password.")
      } else {
        setError(cause instanceof Error ? cause.message : "Could not update your password.")
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      {success ? <p role="status" className="text-xs text-success">Your Firebase password was updated.</p> : null}
      {needsReauth ? (
        <div className="space-y-1.5">
          <Label htmlFor="current_password">Current password</Label>
          <Input
            id="current_password"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
            autoComplete="current-password"
          />
        </div>
      ) : null}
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
