import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import {
  CompanyAuthError,
  listCompanyContexts,
  loadCompanyById,
  loadMembership,
} from "@/lib/company/auth"

const ACTIVE_COMPANY_COOKIE = "bower-active-company-id"
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365

/** Read every company workspace the identity can access and its current selection. */
export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const contexts = await listCompanyContexts(supabase, userId)
    const cookieStore = await cookies()
    const storedId = cookieStore.get(ACTIVE_COMPANY_COOKIE)?.value
    const selected = contexts.find((context) => context.company.id === storedId) ?? contexts[0] ?? null

    return NextResponse.json({
      activeCompanyId: selected?.company.id ?? null,
      workspaces: contexts.map(({ company, member }) => ({
        id: company.id,
        name: company.name,
        role: member.role,
      })),
    })
  } catch (error) {
    if (error instanceof CompanyAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return dbError("app/api/company/active/route.ts:get", error, 500)
  }
})

/** Set the active company only after validating canonical membership. */
export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.company_id === "string" ? body.company_id.trim() : ""
  if (!companyId) return errorResponse("A company_id is required", 400)

  try {
    const company = await loadCompanyById(supabase, companyId)
    if (!company) return errorResponse("Company workspace not found", 404)

    const membership = company.owner_id === userId
      ? true
      : Boolean(await loadMembership(supabase, userId, companyId))
    if (!membership) return errorResponse("You are not a member of this company workspace", 403)

    const cookieStore = await cookies()
    cookieStore.set(ACTIVE_COMPANY_COOKIE, companyId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    })

    return NextResponse.json({ ok: true, activeCompanyId: companyId })
  } catch (error) {
    if (error instanceof CompanyAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return dbError("app/api/company/active/route.ts:set", error, 500)
  }
})
