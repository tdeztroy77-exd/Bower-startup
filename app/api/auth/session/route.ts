import { NextResponse, type NextRequest } from "next/server"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { ensureFirebaseAuthenticatedRole, verifyFirebaseIdToken } from "@/lib/firebase/admin"
import { BOWER_FIREBASE_PROJECT_ID } from "@/lib/auth/firebase-contract"
import {
  decideFirebaseIdentityProvisioning,
  isFirebaseProvisionedUser,
} from "@/lib/auth/identity-provisioning"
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

function isDuplicateUserError(message: string) {
  const value = message.toLowerCase()
  return value.includes("already") || value.includes("registered") || value.includes("exists")
}

export async function POST(request: NextRequest) {
  if (!isAllowedRequestOrigin(request.headers.get("origin"), request.url)) {
    return json({ error: "Untrusted request origin" }, 403)
  }

  const rateLimit = checkRateLimit(`firebase-session:${clientIdentifier(request)}`, 40, 10 * 60_000)
  if (!rateLimit.ok) {
    return json({ error: "Too many session attempts. Try again shortly." }, 429)
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: "Content-Type must be application/json" }, 415)
  }

  const body = await request.json().catch(() => null) as
    | { idToken?: unknown; legacyAccessToken?: unknown }
    | null
  const idToken = typeof body?.idToken === "string" ? body.idToken : ""
  const legacyAccessToken =
    typeof body?.legacyAccessToken === "string" ? body.legacyAccessToken : null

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
  ) {
    return json({ error: "Firebase token belongs to an unexpected project" }, 401)
  }

  if (!decoded.email || !decoded.email_verified) {
    return json(
      { error: "Verify your email address before continuing", code: "EMAIL_VERIFICATION_REQUIRED" },
      403,
    )
  }

  if (decoded.role !== "authenticated") {
    try {
      await ensureFirebaseAuthenticatedRole(decoded.uid)
    } catch (error) {
      console.error("[auth/session] could not set Firebase role claim", error)
      return json({ error: "Authentication setup is temporarily unavailable" }, 503)
    }
    return json(
      { error: "Refresh your Firebase token and retry", code: "ROLE_REFRESH_REQUIRED" },
      409,
    )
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
      console.error("[auth/session] existing account lookup failed", emailLookupError)
      return json({ error: "Identity bridge is not ready", code: "IDENTITY_BRIDGE_UNAVAILABLE" }, 503)
    }

    if (typeof existingUserId === "string") {
      const { data: existingAuthData, error: adminLookupError } =
        await service.auth.admin.getUserById(existingUserId)
      if (adminLookupError || !existingAuthData.user) {
        console.error("[auth/session] existing canonical user lookup failed")
        return json({ error: "Could not verify the existing Bower account" }, 503)
      }

      let decision = decideFirebaseIdentityProvisioning({
        existingUserId,
        firebaseUid: decoded.uid,
        provisionedFirebaseUid: isFirebaseProvisionedUser(
          existingAuthData.user.app_metadata,
          decoded.uid,
        )
          ? decoded.uid
          : null,
      })

      if (decision.kind === "legacy-proof-required" && legacyAccessToken) {
        if (legacyAccessToken.length > 16_384) {
          return json({ error: "The existing Bower account could not be verified" }, 401)
        }

        const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
        const publishableKey =
          process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        if (!supabaseUrl || !publishableKey) {
          return json({ error: "Supabase is not configured" }, 503)
        }

        const legacyClient = createSupabaseClient(supabaseUrl, publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        })
        const { data: legacyData, error: legacyError } =
          await legacyClient.auth.getUser(legacyAccessToken)

        if (
          legacyError ||
          !legacyData.user ||
          (legacyData.user.email ?? "").toLowerCase() !== decoded.email.toLowerCase()
        ) {
          return json({ error: "The existing Bower account could not be verified" }, 401)
        }

        decision = decideFirebaseIdentityProvisioning({
          existingUserId,
          firebaseUid: decoded.uid,
          verifiedLegacyUserId: legacyData.user.id,
        })
      }

      if (decision.kind === "legacy-proof-required") {
        return json(
          {
            error: "This email already has a Bower account. Verify that account to connect it.",
            code: "LEGACY_ACCOUNT_LINK_REQUIRED",
          },
          409,
        )
      }
      if (decision.kind === "reject") {
        return json({ error: "The existing Bower account could not be verified" }, 401)
      }

      if (decision.kind === "create-new") {
        return json({ error: "Existing account resolution was inconsistent" }, 503)
      }

      if (decision.kind === "repair-link" || decision.kind === "link-existing") {
        const { data: linkedId, error: createLinkError } = await service.rpc(
          "link_firebase_identity" as any,
          { p_firebase_uid: decoded.uid, p_user_id: decision.userId } as any,
        )
        if (createLinkError || linkedId !== decision.userId) {
          console.error("[auth/session] existing identity link failed", createLinkError)
          return json({ error: "Could not connect the existing Bower account" }, 409)
        }
      }

      canonicalUserId = decision.userId
    } else {
      // A genuinely new Firebase user receives a canonical auth.users row.
      // Existing accounts are never auto-linked on email equality alone.
      const { data: created, error: createError } = await service.auth.admin.createUser({
        email: decoded.email,
        email_confirm: true,
        app_metadata: { auth_provider: "firebase", firebase_uid: decoded.uid },
        user_metadata: {
          full_name: decoded.name || decoded.email.split("@")[0],
        },
      })

      if (createError || !created.user) {
        const message = createError?.message ?? "Unknown user provisioning error"
        if (createError && isDuplicateUserError(message)) {
          // Another request may have created this same Firebase identity but
          // not yet completed its bridge insert. Repair only when trusted
          // Admin metadata proves it is the same Firebase UID.
          const { data: duplicateUserId, error: duplicateLookupError } = await service.rpc(
            "find_bower_user_id_by_email" as any,
            { p_email: decoded.email } as any,
          )
          if (duplicateLookupError || typeof duplicateUserId !== "string") {
            return json({ error: "Account setup is still in progress. Retry shortly." }, 503)
          }

          const { data: duplicateAuthData, error: duplicateAdminError } =
            await service.auth.admin.getUserById(duplicateUserId)
          if (duplicateAdminError || !duplicateAuthData.user) {
            return json({ error: "Account setup is still in progress. Retry shortly." }, 503)
          }

          const duplicateDecision = decideFirebaseIdentityProvisioning({
            existingUserId: duplicateUserId,
            firebaseUid: decoded.uid,
            provisionedFirebaseUid: isFirebaseProvisionedUser(
              duplicateAuthData.user.app_metadata,
              decoded.uid,
            )
              ? decoded.uid
              : null,
          })

          if (duplicateDecision.kind !== "repair-link") {
            return json(
              {
                error: "This email already has a Bower account. Verify that account to connect it.",
                code: "LEGACY_ACCOUNT_LINK_REQUIRED",
              },
              409,
            )
          }

          const { data: linkedId, error: createLinkError } = await service.rpc(
            "link_firebase_identity" as any,
            { p_firebase_uid: decoded.uid, p_user_id: duplicateUserId } as any,
          )
          if (createLinkError || linkedId !== duplicateUserId) {
            console.error("[auth/session] concurrent identity repair failed", createLinkError)
            return json({ error: "Could not finish account setup" }, 503)
          }
          canonicalUserId = duplicateUserId
        } else {
          console.error("[auth/session] canonical user provisioning failed", createError)
          return json({ error: "Could not provision the Bower account" }, 503)
        }
      } else {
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
  }

  if (!canonicalUserId) {
    return json({ error: "Could not resolve the Bower account" }, 403)
  }

  const response = json({ ok: true })
  const cookieName = getFirebaseSessionCookieName()
  const cookieOptions = getFirebaseSessionCookieOptions(decoded.exp)
  if (cookieOptions.maxAge <= 0) {
    return json({ error: "Firebase ID token has expired" }, 401)
  }

  response.cookies.set(cookieName, idToken, cookieOptions)
  return response
}
