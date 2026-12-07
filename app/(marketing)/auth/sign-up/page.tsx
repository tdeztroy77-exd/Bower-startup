import type { Metadata } from "next"
import { FirebaseSignUp } from "@/components/auth/firebase-sign-up"
import { AuthQuotePanel } from "@/components/auth/auth-quote-panel"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Create account — Bower", description: "Create your Bower account with Firebase Authentication." }

const signUpTestimonial = {
  quote: "We moved the whole portfolio over in an afternoon. Tenants pay from their phones and I stopped chasing anyone.",
  handle: "@lastmile_lettings",
  role: "Lettings agency owner",
}

export default function SignUpPage() {
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-2">
      <section className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-20">
        <div className="mx-auto w-full max-w-sm">
          <p className="text-sm font-semibold tracking-wide text-primary">BOWER</p>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-foreground">Create your account</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Authentication is securely provided by Firebase.</p>
          <div className="mt-8">
            <FirebaseSignUp />
          </div>
        </div>
      </section>
      <AuthQuotePanel testimonial={signUpTestimonial} tone="ink" />
    </main>
  )
}
