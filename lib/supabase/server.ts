import { cookies } from "next/headers"
import { createServerClient } from "@supabase/ssr"
import { createFirebaseServerContextFromToken } from "@/lib/supabase/firebase-server"
import { getFirebaseSessionCookieName } from "@/lib/auth/firebase-session"

// Supabase's public key is safe in the browser. RLS, not key secrecy, protects data.
export const isSupabaseConfigured =
  typeof process.env.NEXT_PUBLIC_SUPABASE_URL === "string" &&
  process.env.NEXT_PUBLIC_SUPABASE_URL.length > 0 &&
  Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  )

/**
 * Server-side data client.
 *
 * When a verified Firebase cookie is present, application queries use the
 * Firebase JWT and RLS. The small auth compatibility surface returns the
 * verified Firebase identity with Bower's canonical UUID so existing server
 * consumers can migrate without changing every query in one deployment.
 *
 * Without a Firebase cookie, the legacy Supabase SSR client remains available
 * during the controlled account migration window.
 */
export async function createClient() {
  const cookieStore = await cookies()
  const firebaseToken = cookieStore.get(getFirebaseSessionCookieName())?.value

  if (firebaseToken) {
    const context = await createFirebaseServerContextFromToken(firebaseToken, true)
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

  if (!isSupabaseConfigured) {
    console.error("[supabase] Missing server environment variables")
    return unavailableClient() as any
  }

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            )
          } catch {
            // Server Components cannot write cookies. Proxy refreshes legacy sessions.
          }
        },
      },
    },
  )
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
