"use client"

import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { KeyRound } from "lucide-react"

export function ResetPasswordForm() {
  return (
    <Card className="w-full max-w-md">
      <CardHeader className="space-y-1">
        <div className="mb-2 flex justify-center"><KeyRound className="h-10 w-10 text-primary" /></div>
        <CardTitle className="text-center text-2xl font-bold">Password reset</CardTitle>
        <CardDescription className="text-center">
          Password reset links are securely handled by Firebase. Open the link in your email to choose a new password.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild className="w-full"><Link href="/auth/login">Return to sign in</Link></Button>
      </CardContent>
    </Card>
  )
}
