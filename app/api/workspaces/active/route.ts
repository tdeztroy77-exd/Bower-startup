import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import {
  ACTIVE_COMPANY_COOKIE,
  ACTIVE_WORKSPACE_COOKIE,
  WORKSPACE_COOKIE_MAX_AGE,
  loadWorkspaceContext,
  resolveActiveWorkspace,
  WorkspaceAuthError,
} from "@/lib/workspaces/context"

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: WORKSPACE_COOKIE_MAX_AGE,
}

export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const workspace = await resolveActiveWorkspace(supabase, userId)
    return NextResponse.json({ workspace })
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return dbError("app/api/workspaces/active/route.ts:get", error, 500)
  }
})

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => null)
  const workspaceId = typeof body?.workspace_id === "string" ? body.workspace_id.trim() : ""
  if (!workspaceId) return errorResponse("A workspace_id is required", 400)

  try {
    const workspace = await loadWorkspaceContext(supabase, userId, workspaceId)
    const cookieStore = await cookies()
    cookieStore.set(ACTIVE_WORKSPACE_COOKIE, workspace.id, cookieOptions)

    if (workspace.workspace_type === "company" && workspace.company_id) {
      cookieStore.set(ACTIVE_COMPANY_COOKIE, workspace.company_id, cookieOptions)
    } else {
      cookieStore.delete(ACTIVE_COMPANY_COOKIE)
    }

    return NextResponse.json({ ok: true, workspace })
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return dbError("app/api/workspaces/active/route.ts:set", error, 500)
  }
})
