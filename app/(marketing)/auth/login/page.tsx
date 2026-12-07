import type { Metadata } from "next"
import { Suspense } from "react"
import { FirebaseSignIn } from "@/components/auth/firebase-sign-in"
import { AuthQuotePanel } from "@/components/auth/auth-quote-panel"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Sign in — Bower", description: "Sign in to your Bower workspace." }

const signInTestimonial = {
  quote: "The month used to end with two days of copying figures. Now the statement is already waiting when I sit down.",
  handle: "@kettle_and_keys",
  role: "Property manager",
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-2">
      <section className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-20">
        <div className="mx-auto w-full max-w-sm">
          <p className="text-sm font-semibold tracking-wide text-primary">BOWER</p>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">Welcome back</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Sign in to your workspace.</p>
          <div className="mt-8">
            <Suspense fallback={<p className="text-sm text-muted-foreground">Loading sign-in…</p>}>
              <FirebaseSignIn />
            </Suspense>
          </div>
        </div>
      </section>
      <AuthQuotePanel testimonial={signInTestimonial} tone="sage" />
    </main>
  )
}
