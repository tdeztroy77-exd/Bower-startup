import { NextResponse, type NextRequest } from "next/server"
import { getRouteAccessPolicy } from "@/lib/auth/route-policy"
import { getFirebaseSessionCookieName } from "@/lib/auth/firebase-session"
import { createFirebaseServerContextFromToken } from "@/lib/supabase/firebase-server"

export async function updateFirebaseSession(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const policy = getRouteAccessPolicy(pathname)

  // Public pages and independently authenticated callback/bootstrap routes
  // do not need a session lookup. Keep verification work on protected paths.
  if (
    policy.isExternalApi ||
    (!policy.isDashboard && !policy.isAuthPage && !policy.requiresApiSession)
  ) {
    return NextResponse.next()
  }

  const token = request.cookies.get(getFirebaseSessionCookieName())?.value

  // Firebase is the only interactive identity provider. Missing cookies never
  // fall back to Supabase Auth; protected requests fail closed.
  if (!token) {
    if (policy.isDashboard) return NextResponse.redirect(loginUrl(request, pathname + search))
    if (policy.requiresApiSession) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    return NextResponse.next()
  }

  const context = await createFirebaseServerContextFromToken(token, true)
  if (!context) {
    const response = policy.isDashboard
      ? NextResponse.redirect(loginUrl(request, pathname + search))
      : policy.requiresApiSession
        ? NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        : NextResponse.next()

    response.cookies.set(getFirebaseSessionCookieName(), "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    })
    response.headers.set("Cache-Control", "no-store")
    return response
  }

  const user = context.user

  if (policy.isAuthPage) {
    const next = safeNextPath(new URLSearchParams(search).get("next")) || "/dashboard"
    return NextResponse.redirect(new URL(next, request.url))
  }

  if (policy.isDashboard && !user.email_confirmed_at) {
    const url = new URL("/auth/verify-email", request.url)
    url.searchParams.set("email", user.email || "")
    return NextResponse.redirect(url)
  }

  if (
    policy.isDashboard &&
    pathname !== "/dashboard/billing" &&
    !pathname.startsWith("/dashboard/billing/")
  ) {
    try {
      const { data: subStatus } = await context.supabase.rpc(
        "subscription_status" as any,
        { p_user: user.id } as any,
      )
      const status = Array.isArray(subStatus) ? subStatus[0] : subStatus
      if (status && (status as any).is_active === false) {
        const url = new URL("/dashboard/billing", request.url)
        url.searchParams.set("reason", (status as any).reason || "expired")
        return NextResponse.redirect(url)
      }
    } catch {
      // Preserve the existing best-effort subscription navigation gate.
    }
  }

  return NextResponse.next()
}

function loginUrl(request: NextRequest, next: string) {
  const url = new URL("/auth/login", request.url)
  url.searchParams.set("next", next)
  return url
}

function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return ""
  if (/[\u0000-\u001f\u007f]/.test(value)) return ""
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return ""
  return value
}
