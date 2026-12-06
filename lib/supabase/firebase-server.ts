import "server-only"

import { cookies } from "next/headers"
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js"
import { getFirebaseSessionCookieName } from "@/lib/auth/firebase-session"
import {
  BOWER_FIREBASE_PROJECT_ID,
  FIREBASE_AUTHENTICATED_ROLE,
  type VerifiedFirebaseIdentity,
} from "@/lib/auth/firebase-contract"
import { verifyFirebaseIdToken } from "@/lib/firebase/admin"
import { createServiceClient } from "@/lib/supabase/service"

export interface FirebaseServerContext {
  supabase: SupabaseClient
  accessToken: string
  expiresAt: number
  user: {
    id: string
    email: string | null
    email_confirmed_at: string | null
    user_metadata: Record<string, unknown>
    app_metadata: Record<string, unknown>
  }
  identity: VerifiedFirebaseIdentity
}

/**
 * Verify a Firebase ID token, resolve its canonical Bower UUID, and create a
 * request-scoped Supabase client that forwards the same Firebase JWT to RLS.
 */
export async function createFirebaseServerContextFromToken(
  token: string,
  checkRevoked = true,
): Promise<FirebaseServerContext | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseKey || !token) return null

  let decoded
  try {
    decoded = await verifyFirebaseIdToken(token, checkRevoked)
  } catch {
    return null
  }

  if (
    decoded.aud !== BOWER_FIREBASE_PROJECT_ID ||
    decoded.iss !== `https://securetoken.google.com/${BOWER_FIREBASE_PROJECT_ID}` ||
    decoded.role !== FIREBASE_AUTHENTICATED_ROLE ||
    !decoded.email_verified
  ) {
    return null
  }

  const service = createServiceClient()
  if (!service) return null

  const { data: canonicalUserId, error } = await service.rpc(
    "resolve_firebase_identity",
    { p_firebase_uid: decoded.uid },
  )
  if (error || typeof canonicalUserId !== "string") return null

  const identity: VerifiedFirebaseIdentity = {
    firebaseUid: decoded.uid,
    email: decoded.email ?? null,
    emailVerified: Boolean(decoded.email_verified),
    issuedAt: decoded.iat,
    expiresAt: decoded.exp,
    role: FIREBASE_AUTHENTICATED_ROLE,
  }

  const supabase = createSupabaseClient(supabaseUrl, supabaseKey, {
    accessToken: async () => token,
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  })

  return {
    supabase,
    accessToken: token,
    expiresAt: decoded.exp,
    user: {
      id: canonicalUserId,
      email: decoded.email ?? null,
      email_confirmed_at: decoded.email_verified
        ? new Date(decoded.auth_time * 1000).toISOString()
        : null,
      user_metadata: {
        full_name: decoded.name ?? null,
        email: decoded.email ?? null,
      },
      app_metadata: { provider: "firebase", providers: ["firebase"] },
    },
    identity,
  }
}

/** Resolve the Firebase cookie for the current Server Component/Route Handler. */
export async function createFirebaseServerContext(): Promise<FirebaseServerContext | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(getFirebaseSessionCookieName())?.value
  if (!token) return null
  return createFirebaseServerContextFromToken(token, true)
}
