"use client"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { FirebaseIdTokenProvider } from "@/lib/auth/firebase-contract"

/**
 * Create a browser Supabase DATA client authenticated with Firebase ID tokens.
 *
 * Do not use this client for Supabase Auth sign-in, sign-up, recovery or
 * sign-out. Firebase owns those identity flows. A new client may be created
 * once per browser application lifecycle and the token provider is evaluated
 * by Supabase when it needs an access token.
 *
 * The application uses this as its default browser data client. A separate
 * legacy client remains only for proving ownership of existing Supabase
 * accounts during the one-time Firebase identity migration.
 */
export function createFirebaseSupabaseClient(
  getFirebaseIdToken: FirebaseIdTokenProvider,
): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!url || !publishableKey) {
    throw new Error("Supabase public URL and publishable key are required")
  }

  return createClient(url, publishableKey, {
    accessToken: async () => {
      const token = await getFirebaseIdToken()
      return token || null
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  })
}
