import type { Metadata } from "next"
import { FirebaseSignUp } from "@/components/auth/firebase-sign-up"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Create account — Bower", description: "Create your Bower account with Firebase Authentication." }

export default function SignUpPage() {
  return <main className="flex min-h-screen items-center justify-center bg-background px-5 py-12"><div className="w-full max-w-lg"><div className="mb-8 text-center"><p className="text-sm font-semibold tracking-wide text-primary">BOWER</p><h1 className="mt-3 text-2xl font-semibold">Create your account</h1><p className="mt-2 text-sm text-muted-foreground">Authentication is securely provided by Firebase.</p></div><FirebaseSignUp /></div></main>
}
