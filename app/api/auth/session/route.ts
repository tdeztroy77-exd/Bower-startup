import { NextResponse, type NextRequest } from "next/server"
import { ensureFirebaseAuthenticatedRole, verifyFirebaseIdToken } from "@/lib/firebase/admin"
import { BOWER_FIREBASE_PROJECT_ID } from "@/lib/auth/firebase-contract"
import {
  getFirebaseSessionCookieName,
  getFirebaseSessionCookieOptions,
  isAllowedRequestOrigin,
} from "@/lib/auth/firebase-session"
import { createServiceClient } from "@/lib/supabase/service"
import { checkRateLimit, clientIdentifier } from "@/lib/api/rate-limit"

export const runtime = "nodejs"

function json(data: Record<string, unknown>, status = 200) {
  const response = NextResponse.json(data, { status })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  response.headers.set("Pragma", "no-cache")
  return response
}

export async function POST(request: NextRequest) {
  if (!isAllowedRequestOrigin(request.headers.get("origin"), request.url)) {
    return json({ error: "Untrusted request origin" }, 403)
  }
  const rateLimit = await checkRateLimit(`firebase-session:${clientIdentifier(request)}`, 40, 10 * 60_000)
  if (!rateLimit.ok) return json({ error: "Too many session attempts. Try again shortly." }, 429)
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: "Content-Type must be application/json" }, 415)
  }

  const body = await request.json().catch(() => null) as { idToken?: unknown } | null
  const idToken = typeof body?.idToken === "string" ? body.idToken : ""
  if (!idToken || idToken.length > 16_384) {
    return json({ error: "A valid Firebase ID token is required" }, 400)
  }

  let decoded
  try {
    decoded = await verifyFirebaseIdToken(idToken, true)
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    const code = (error as { code?: string })?.code ?? ""
    if (
      message.includes("FIREBASE_SERVICE_ACCOUNT_JSON") ||
      message.includes("Firebase Admin credentials") ||
      message.includes("Firebase Admin credentials belong") ||
      code.startsWith("app/")
    ) {
      console.error("[auth/session] Firebase Admin is not configured correctly")
      return json({ error: "Firebase Authentication is not configured on the server" }, 503)
    }
    return json({ error: "Firebase authentication failed" }, 401)
  }

  if (
    decoded.aud !== BOWER_FIREBASE_PROJECT_ID ||
    decoded.iss !== `https://securetoken.google.com/${BOWER_FIREBASE_PROJECT_ID}`
  ) return json({ error: "Firebase token belongs to an unexpected project" }, 401)

  if (!decoded.email) {
    return json({ error: "A Firebase account with an email address is required" }, 403)
  }

  // Never provision or link a Supabase identity until Firebase confirms
  // ownership of the email address. This must apply to both new and existing
  // accounts, before any role or identity-bridge side effects occur.
  if (!decoded.email_verified) {
    return json({
      error: "Verify your email address before signing in to Bower.",
      code: "EMAIL_VERIFICATION_REQUIRED",
    }, 409)
  }

  if (decoded.role !== "authenticated") {
    try {
      await ensureFirebaseAuthenticatedRole(decoded.uid)
    } catch (error) {
      console.error("[auth/session] could not set Firebase role claim", error)
      return json({ error: "Authentication setup is temporarily unavailable" }, 503)
    }
    return json({ error: "Refresh your Firebase token and retry", code: "ROLE_REFRESH_REQUIRED" }, 409)
  }

  const service = createServiceClient()
  if (!service) return json({ error: "Authentication is not configured" }, 503)

  const { data: linkedUserId, error: linkLookupError } = await service.rpc(
    "resolve_firebase_identity",
    { p_firebase_uid: decoded.uid },
  )
  if (linkLookupError) {
    console.error("[auth/session] identity bridge lookup failed", linkLookupError)
    return json({ error: "Identity bridge is not ready", code: "IDENTITY_BRIDGE_UNAVAILABLE" }, 503)
  }

  let canonicalUserId = typeof linkedUserId === "string" ? linkedUserId : null

  if (!canonicalUserId) {
    const { data: existingUserId, error: emailLookupError } = await service.rpc(
      "find_bower_user_id_by_email" as any,
      { p_email: decoded.email } as any,
    )
    if (emailLookupError) {
      console.error("[auth/session] canonical account lookup failed", emailLookupError)
      return json({ error: "Identity bridge is not ready", code: "IDENTITY_BRIDGE_UNAVAILABLE" }, 503)
    }

    if (typeof existingUserId === "string") {
      const { data: existingAuthData, error: adminLookupError } =
        await service.auth.admin.getUserById(existingUserId)
      const existing = existingAuthData.user
      if (
        adminLookupError ||
        !existing ||
        (existing.email ?? "").toLowerCase() !== decoded.email.toLowerCase() ||
        !existing.email_confirmed_at
      ) {
        return json({
          error: "This existing Bower account needs administrator-assisted identity recovery. No records were changed.",
          code: "CANONICAL_IDENTITY_REVIEW_REQUIRED",
        }, 409)
      }

      // Both providers independently confirm control of the same email address.
      // This replaces the obsolete requirement for the user's former Supabase password.
      const { data: linkedId, error: createLinkError } = await service.rpc(
        "link_firebase_identity" as any,
        { p_firebase_uid: decoded.uid, p_user_id: existingUserId } as any,
      )
      if (createLinkError || linkedId !== existingUserId) {
        console.error("[auth/session] verified email identity link failed", createLinkError)
        return json({ error: "Could not connect the existing Bower account" }, 409)
      }
      canonicalUserId = existingUserId
    } else {
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email: decoded.email,
        email_confirm: true,
        app_metadata: { auth_provider: "firebase", firebase_uid: decoded.uid },
        user_metadata: { full_name: decoded.name || decoded.email.split("@")[0] },
      })
      if (createError || !created.user) {
        console.error("[auth/session] canonical user provisioning failed", createError)
        return json({ error: "Could not provision the Bower account" }, 503)
      }
      const { data: linkedId, error: createLinkError } = await service.rpc(
        "link_firebase_identity" as any,
        { p_firebase_uid: decoded.uid, p_user_id: created.user.id } as any,
      )
      if (createLinkError || linkedId !== created.user.id) {
        console.error("[auth/session] new identity link failed", createLinkError)
        return json({ error: "Could not finish account setup" }, 503)
      }
      canonicalUserId = created.user.id
    }
  }

  if (!canonicalUserId) return json({ error: "Could not resolve the Bower account" }, 403)

  const cookieOptions = getFirebaseSessionCookieOptions(decoded.exp)
  if (cookieOptions.maxAge <= 0) return json({ error: "Firebase ID token has expired" }, 401)
  const response = json({ ok: true })
  response.cookies.set(getFirebaseSessionCookieName(), idToken, cookieOptions)
  return response
}
