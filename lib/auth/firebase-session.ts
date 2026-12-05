export const FIREBASE_SESSION_MAX_AGE_SECONDS = 60 * 60

export function getFirebaseSessionCookieName(isProduction = process.env.NODE_ENV === "production") {
  return isProduction ? "__Host-bower_id_token" : "bower_id_token"
}

export function getFirebaseSessionCookieOptions(
  expiresAtSeconds: number,
  nowSeconds = Math.floor(Date.now() / 1000),
  isProduction = process.env.NODE_ENV === "production",
) {
  const maxAge = Math.max(
    0,
    Math.min(FIREBASE_SESSION_MAX_AGE_SECONDS, expiresAtSeconds - nowSeconds),
  )

  return {
    httpOnly: true as const,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/" as const,
    maxAge,
  }
}

export function isAllowedRequestOrigin(
  origin: string | null,
  requestUrl: string,
  configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL,
  isProduction = process.env.NODE_ENV === "production",
): boolean {
  if (!origin) return false

  let originValue: string
  try {
    const parsedOrigin = new URL(origin)
    if (parsedOrigin.origin !== origin) return false
    originValue = parsedOrigin.origin
  } catch {
    return false
  }

  let expectedOrigin: string | null = null
  try {
    if (configuredAppUrl) {
      expectedOrigin = new URL(configuredAppUrl).origin
    } else if (!isProduction || process.env.VERCEL_ENV !== "production") {
      expectedOrigin = new URL(requestUrl).origin
    }
  } catch {
    return false
  }

  if (expectedOrigin && originValue === expectedOrigin) return true

  // Vercel preview deployments use their own origin while inheriting the
  // production public app URL. Permit only the current preview request origin.
  if (process.env.VERCEL_ENV === "preview") {
    try {
      return originValue === new URL(requestUrl).origin
    } catch {
      return false
    }
  }

  return false
}
