import { createBrowserClient } from "@supabase/ssr"
import { onIdTokenChanged, signOut as firebaseSignOut } from "firebase/auth"
import { createFirebaseSupabaseClient } from "@/lib/supabase/firebase-client"
import { getFirebaseAuth } from "@/lib/firebase/client"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey)

/**
 * The browser data client uses Firebase ID tokens for Supabase RLS.
 * Supabase Auth is exposed only through a small compatibility adapter so
 * existing components can read the canonical Bower user while they migrate.
 */
export function createClient() {
  if (!isSupabaseConfigured) {
    console.error("[supabase] Missing browser environment variables")
    return unavailableClient() as any
  }

  const client = createFirebaseSupabaseClient(async () => {
    try {
      return (await getFirebaseAuth().currentUser?.getIdToken()) ?? null
    } catch {
      return null
    }
  })

  const getCurrentUser = async () => {
    let firebaseUser
    try {
      firebaseUser = getFirebaseAuth().currentUser
    } catch {
      firebaseUser = null
    }
    if (!firebaseUser) return { data: { user: null }, error: null }

    const { data: canonicalUserId, error } = await client.rpc("current_bower_user_id")
    if (error || typeof canonicalUserId !== "string") {
      return { data: { user: null }, error: error ?? { message: "Bower identity is not linked" } }
    }

    return {
      data: {
        user: {
          id: canonicalUserId,
          aud: "authenticated",
          role: "authenticated",
          email: firebaseUser.email,
          email_confirmed_at: firebaseUser.emailVerified
            ? firebaseUser.metadata.creationTime ?? new Date().toISOString()
            : null,
          phone: firebaseUser.phoneNumber,
          app_metadata: { provider: "firebase", providers: ["firebase"] },
          user_metadata: {
            full_name: firebaseUser.displayName,
            avatar_url: firebaseUser.photoURL,
          },
          identities: [],
        },
      },
      error: null,
    }
  }

  const getCurrentSession = async () => {
    let firebaseUser
    try {
      firebaseUser = getFirebaseAuth().currentUser
    } catch {
      firebaseUser = null
    }
    if (!firebaseUser) return { data: { session: null }, error: null }

    const userResult = await getCurrentUser()
    if (!userResult.data.user) {
      return { data: { session: null }, error: userResult.error }
    }

    const token = await firebaseUser.getIdToken()
    const tokenResult = await firebaseUser.getIdTokenResult()
    return {
      data: {
        session: {
          access_token: token,
          refresh_token: "",
          token_type: "bearer",
          expires_at: Math.floor(new Date(tokenResult.expirationTime).getTime() / 1000),
          expires_in: Math.max(0, Math.floor((new Date(tokenResult.expirationTime).getTime() - Date.now()) / 1000)),
          user: userResult.data.user,
        },
      },
      error: null,
    }
  }

  const authCompatibility = {
    getUser: getCurrentUser,
    getSession: getCurrentSession,
    onAuthStateChange: (callback: (event: string, session: any) => void) => {
      let previousUid: string | null = null
      let firstEvent = true
      try {
        const notify = async (event: string) => {
          const sessionResult = await getCurrentSession()
          callback(event, sessionResult.data.session)
        }
        const unsubscribeFirebase = onIdTokenChanged(getFirebaseAuth(), async (firebaseUser) => {
          const event = !firebaseUser
            ? previousUid ? "SIGNED_OUT" : "INITIAL_SESSION"
            : previousUid && previousUid !== firebaseUser.uid
              ? "SIGNED_IN"
              : firstEvent ? "SIGNED_IN" : "TOKEN_REFRESHED"
          firstEvent = false
          previousUid = firebaseUser?.uid ?? null
          await notify(event)
        })
        const onSessionReady = () => { void notify("SIGNED_IN") }
        if (typeof window !== "undefined") {
          window.addEventListener("bower:firebase-session-ready", onSessionReady)
        }
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                unsubscribeFirebase()
                if (typeof window !== "undefined") {
                  window.removeEventListener("bower:firebase-session-ready", onSessionReady)
                }
              },
            },
          },
        }
      } catch {
        callback("INITIAL_SESSION", null)
        return { data: { subscription: { unsubscribe: () => undefined } } }
      }
    },
    signOut: async () => {
      try {
        await firebaseSignOut(getFirebaseAuth())
      } catch {
        // Clear the server cookie even if the browser SDK is unavailable.
      }
      await fetch("/api/auth/signout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => undefined)
      return { error: null }
    },
  }

  return new Proxy(client as any, {
    get(target, property) {
      if (property === "auth") return authCompatibility
      const value = Reflect.get(target, property, target)
      return typeof value === "function" ? value.bind(target) : value
    },
  })
}

/** Legacy Supabase Auth client used only to prove ownership during migration. */
export function createLegacyClient() {
  if (!isSupabaseConfigured) return unavailableClient() as any
  return createBrowserClient(supabaseUrl!, supabaseKey!)
}

// Singleton accessor retained for existing client components.
export const supabase = createClient()

export function unavailableClient() {
  const unavailable = { message: "Supabase is not configured" }
  return {
    auth: {
      getUser: () => Promise.resolve({ data: { user: null }, error: unavailable }),
      getSession: () => Promise.resolve({ data: { session: null }, error: unavailable }),
      signInWithPassword: () =>
        Promise.resolve({ data: null, error: { message: "Supabase not configured" } }),
      signUp: () => Promise.resolve({ data: null, error: { message: "Supabase not configured" } }),
      signOut: () => Promise.resolve({ error: unavailable }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
    },
    from: () => ({
      select: () => ({ eq: () => Promise.resolve({ data: null, error: unavailable }) }),
      insert: () => Promise.resolve({ data: null, error: unavailable }),
      update: () => ({ eq: () => Promise.resolve({ data: null, error: unavailable }) }),
      delete: () => ({ eq: () => Promise.resolve({ error: unavailable }) }),
    }),
    storage: {
      from: () => ({
        upload: () => Promise.resolve({ data: null, error: { message: "Supabase not configured" } }),
        remove: () => Promise.resolve({ data: null, error: null }),
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
      }),
    },
    channel: () => unavailableChannel(),
    removeChannel: () => Promise.resolve("ok"),
  }
}

export function unavailableChannel(): any {
  const channel: any = {
    on: () => channel,
    subscribe: (callback?: (status: string) => void) => {
      callback?.("CHANNEL_ERROR")
      return channel
    },
    unsubscribe: () => Promise.resolve("ok"),
    track: () => Promise.resolve("ok"),
    untrack: () => Promise.resolve("ok"),
    presenceState: () => ({}),
    send: () => Promise.resolve("ok"),
  }
  return channel
}
