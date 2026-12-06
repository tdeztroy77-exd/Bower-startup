import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { createFirebaseServerContext } from "@/lib/supabase/firebase-server"
import { createServiceClient } from "@/lib/supabase/service"
import { checkRateLimit, clientIdentifier } from "@/lib/api/rate-limit"
import { errorResponse } from "@/lib/api"
import { hashToken, normalizeEmail } from "@/lib/company/invitations"
import { isAllowedRequestOrigin } from "@/lib/auth/firebase-session"

export const runtime = "nodejs"

const AcceptSchema = z.object({
  token: z.string().trim().min(32).max(256),
  name: z.string().trim().min(1).max(120).optional(),
  department: z.string().trim().max(80).optional(),
  job_title: z.string().trim().max(120).optional(),
})

function rpcErrorStatus(message: string): number {
  const value = message.toLowerCase()
  if (value.includes("invitation_not_found")) return 404
  if (value.includes("invitation_expired")) return 410
  if (value.includes("invitation_not_pending")) return 409
  if (value.includes("invitation_user_required")) return 400
  return 400
}

/**
 * The invitation token selects the pending invitation; a verified Firebase
 * session proves the invitee's identity. Account creation and sign-in happen
 * through Firebase before this endpoint is called.
 */
export async function POST(request: NextRequest) {
  const limit = checkRateLimit(`invite-accept:${clientIdentifier(request)}`, 10, 10 * 60_000)
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(limit.resetInSeconds) } },
    )
  }

  if (!isAllowedRequestOrigin(request.headers.get("origin"), request.url)) {
    return errorResponse("Untrusted request origin", 403)
  }

  const parsed = AcceptSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    )
  }

  const context = await createFirebaseServerContext()
  if (!context) {
    return errorResponse("Sign in with a verified Firebase account before accepting this invitation", 401)
  }

  const service = createServiceClient()
  if (!service) return errorResponse("Invitation acceptance is not configured", 503)

  const tokenHash = hashToken(parsed.data.token)
  const { data: invitation, error: lookupError } = await service
    .from("company_invitations")
    .select("id, company_id, email, name, role, status, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  if (lookupError) {
    console.error("[api/invitations/accept] lookup failed", lookupError)
    return errorResponse("Could not validate this invitation", 500)
  }
  if (!invitation) return errorResponse("This invitation link is not valid", 404)
  if (invitation.status === "accepted") return errorResponse("This invitation has already been used", 409)
  if (invitation.status === "revoked") return errorResponse("This invitation was revoked", 410)

  if (new Date(invitation.expires_at).getTime() <= Date.now()) {
    await service
      .from("company_invitations")
      .update({ status: "expired" })
      .eq("id", invitation.id)
      .eq("status", "pending")
    return errorResponse("This invitation has expired", 410)
  }

  const inviteEmail = normalizeEmail(invitation.email)
  const signedInEmail = normalizeEmail(context.user.email ?? "")
  if (!signedInEmail || signedInEmail !== inviteEmail) {
    return errorResponse("Sign in with the email address this invitation was sent to", 403)
  }

  const { data: accepted, error: acceptError } = await service.rpc(
    "accept_company_invitation" as any,
    {
      p_token_hash: tokenHash,
      p_user_id: context.user.id,
      p_name: parsed.data.name ?? null,
      p_department: parsed.data.department ?? null,
      p_job_title: parsed.data.job_title ?? null,
    } as any,
  )

  if (acceptError) {
    const status = rpcErrorStatus(acceptError.message || "")
    console.error("[api/invitations/accept] accept failed", acceptError.message)
    return errorResponse(
      status === 404
        ? "This invitation link is not valid"
        : status === 410
          ? "This invitation has expired"
          : status === 409
            ? "This invitation has already been used"
            : "Could not accept this invitation",
      status,
    )
  }

  const result = (accepted as any) ?? {}
  return NextResponse.json({
    ok: true,
    company_slug: result.company_slug ?? null,
    company_name: result.company_name ?? null,
    member_name: result.member_name ?? null,
    role: result.role ?? null,
  })
}
