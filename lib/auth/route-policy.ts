/**
 * Pure route classification for the shared authentication boundary.
 *
 * Keep this policy independent of Firebase/Supabase SDKs so the routing
 * contract can be tested without network credentials or a live auth service.
 * Every external API exception must have its own route-level authentication.
 */
export interface RouteAccessPolicy {
  isDashboard: boolean
  isApi: boolean
  isExternalApi: boolean
  isAuthPage: boolean
  requiresApiSession: boolean
}

const EXTERNAL_API_PATHS = new Set([
  "/api/health",
  "/api/plans",
  "/api/cron/run",
  "/api/cron/billing",
  "/api/cron/late-fees",
  "/api/cron/sms",
  "/api/auth/session",
  "/api/auth/signout",
  "/api/mpesa/callback",
  "/api/payments/callback",
  "/api/mpesa/c2b/validation",
  "/api/mpesa/c2b/confirmation",
])

export function getRouteAccessPolicy(pathname: string): RouteAccessPolicy {
  const isDashboard = pathname.startsWith("/dashboard")
  const isApi = pathname.startsWith("/api/")
  const isExternalApi =
    EXTERNAL_API_PATHS.has(pathname) ||
    pathname.startsWith("/api/portal/") ||
    pathname.startsWith("/api/sign/") ||
    pathname.startsWith("/api/webhooks/")
  const isAuthPage =
    pathname.startsWith("/auth/login") ||
    pathname.startsWith("/auth/sign-up")

  return {
    isDashboard,
    isApi,
    isExternalApi,
    isAuthPage,
    requiresApiSession: isApi && !isExternalApi,
  }
}
