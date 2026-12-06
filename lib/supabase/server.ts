import { cookies } from "next/headers"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { createFirebaseServerContextFromToken } from "@/lib/supabase/firebase-server"
import { getFirebaseSessionCookieName } from "@/lib/auth/firebase-session"

export const isSupabaseConfigured =
  typeof process.env.NEXT_PUBLIC_SUPABASE_URL === "string" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL.length > 0 &&
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)

/**
 * Supabase is a data/RLS service only. A Firebase-verified ID token is the
 * only credential accepted for an authenticated Bower request. There is no
 * Supabase Auth cookie/session fallback.
 */
export async function createClient() {
  const cookieStore = await cookies()
  const token = cookieStore.get(getFirebaseSessionCookieName())?.value
  if (token) {
    const context = await createFirebaseServerContextFromToken(token, true)
    if (context) {
      const firebaseAuth = {
        getUser: async () => ({ data: { user: context.user }, error: null }),
        getSession: async () => ({
          data: {
            session: {
              access_token: context.accessToken,
              refresh_token: "",
              token_type: "bearer",
              expires_at: context.expiresAt,
              expires_in: Math.max(0, context.expiresAt - Math.floor(Date.now() / 1000)),
              user: context.user,
            },
          },
          error: null,
        }),
        signOut: async () => {
          cookieStore.delete(getFirebaseSessionCookieName())
          return { error: null }
        },
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe: () => undefined } },
        }),
      }
      return new Proxy(context.supabase as any, {
        get(target, property) {
          if (property === "auth") return firebaseAuth
          const value = Reflect.get(target, property, target)
          return typeof value === "function" ? value.bind(target) : value
        },
      })
    }
  }

  if (!isSupabaseConfigured) return unavailableClient() as any
  const client = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } },
  )
  const signedOutAuth = {
    getUser: async () => ({ data: { user: null }, error: null }),
    getSession: async () => ({ data: { session: null }, error: null }),
    signOut: async () => ({ error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
  }
  return new Proxy(client as any, {
    get(target, property) {
      if (property === "auth") return signedOutAuth
      const value = Reflect.get(target, property, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
}

function unavailableClient() {
  const unavailable = { message: "Supabase is not configured" }
  return {
    auth: {
      getUser: () => Promise.resolve({ data: { user: null }, error: unavailable }),
      getSession: () => Promise.resolve({ data: { session: null }, error: unavailable }),
    },
    from: () => ({
      select: () => ({ eq: () => Promise.resolve({ data: null, error: unavailable }) }),
      insert: () => Promise.resolve({ data: null, error: unavailable }),
      update: () => ({ eq: () => Promise.resolve({ data: null, error: unavailable }) }),
      delete: () => ({ eq: () => Promise.resolve({ error: unavailable }) }),
    }),
  }
}
