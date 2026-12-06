import type { Metadata } from "next"
import { Suspense } from "react"
import { FirebaseSignIn } from "@/components/auth/firebase-sign-in"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Sign in — Bower", description: "Sign in securely with Firebase." }

export default function LoginPage() {
  return <main className="flex min-h-screen items-center justify-center bg-background px-5 py-12"><div className="w-full max-w-lg"><div className="mb-8 text-center"><p className="text-sm font-semibold tracking-wide text-primary">BOWER</p><h1 className="mt-3 text-2xl font-semibold">Sign in to Bower</h1><p className="mt-2 text-sm text-muted-foreground">Authentication is securely provided by Firebase.</p></div><Suspense fallback={<p className="text-center text-sm text-muted-foreground">Loading Firebase Authentication…</p>}><FirebaseSignIn /></Suspense></div></main>
}
