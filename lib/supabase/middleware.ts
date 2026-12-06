import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"
import { getRouteAccessPolicy } from "@/lib/auth/route-policy"

/**
 * Legacy Supabase-session fallback used only while existing Bower accounts
 * are being linked to Firebase. Firebase sessions are handled by proxy.ts.
 *
 * Missing Supabase configuration fails closed for protected pages and APIs.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  const { pathname, search } = request.nextUrl
  const { isDashboard, isAuthPage, requiresApiSession } =
    getRouteAccessPolicy(pathname)

  if (!supabaseUrl || !supabaseKey) {
    if (isDashboard) {
      const url = new URL("/auth/login", request.url)
      url.searchParams.set("next", pathname + search)
      return NextResponse.redirect(url)
    }
    if (requiresApiSession) {
      return NextResponse.json(
        { error: "Authentication is not configured" },
        { status: 503, headers: { "content-type": "application/json" } },
      )
    }
    return response
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        )
      },
    },
  })

  // IMPORTANT: must use getUser() not getSession() — getSession() trusts
  // the cookie contents without validation, getUser() hits the auth server.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Already authenticated users shouldn't see login / sign-up again.
  // The `next` value is sanitized to prevent open-redirect attacks.
  if (user && isAuthPage) {
    const redirectTo = safeNextPath(searchParamsGet(search, "next")) || "/dashboard"
    return NextResponse.redirect(new URL(redirectTo, request.url))
  }

  // Unauthenticated access to protected areas
  if (!user && isDashboard) {
    const url = new URL("/auth/login", request.url)
    url.searchParams.set("next", pathname + search)
    return NextResponse.redirect(url)
  }

  if (!user && requiresApiSession) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "content-type": "application/json" } },
    )
  }

  // Email verification gate for the dashboard
  if (user && isDashboard && !user.email_confirmed_at) {
    const url = new URL("/auth/verify-email", request.url)
    url.searchParams.set("email", user.email || "")
    return NextResponse.redirect(url)
  }

  // Subscription gate: any authenticated user hitting /dashboard/** (except
  // /dashboard/billing which is the "your trial ended" page) must have an
  // active subscription. The check is best-effort — we don't block API
  // requests here, only UI navigation. We use a one-shot `getUser()`-level
  // fetch to the subscription_status RPC via a server client. If the
  // RPC isn't installed yet (migrations not run), we allow the request
  // through to keep the dev experience smooth.
  if (user && isDashboard && pathname !== "/dashboard/billing" && !pathname.startsWith("/dashboard/billing/")) {
    try {
      const { data: subStatus } = await supabase.rpc("subscription_status" as any, { p_user: user.id } as any)
      const s = Array.isArray(subStatus) ? subStatus[0] : subStatus
      if (s && (s as any).is_active === false) {
        const url = new URL("/dashboard/billing", request.url)
        url.searchParams.set("reason", (s as any).reason || "expired")
        return NextResponse.redirect(url)
      }
    } catch {
      // Subscriptions table not installed or RPC missing — let it pass
    }
  }

  return response
}

function searchParamsGet(search: string, key: string): string | null {
  if (!search) return null
  const params = new URLSearchParams(search)
  return params.get(key)
}

/**
 * Strictly sanitize a "next" redirect target so we can't be tricked into
 * bouncing users off-site (e.g. /auth/login?next=//evil.com).
 * Only same-origin relative paths are allowed.
 */
function safeNextPath(value: string | null | undefined): string {
  if (!value || typeof value !== "string") return ""
  if (!value.startsWith("/") || value.startsWith("//")) return ""
  if (/[\u0000-\u001f\u007f]/.test(value)) return ""
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return ""
  return value
}
