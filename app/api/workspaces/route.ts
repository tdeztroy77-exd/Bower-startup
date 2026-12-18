import { NextResponse } from "next/server"
import { withAuth, dbError } from "@/lib/api"
import { listUserWorkspaces, resolveActiveWorkspace, WorkspaceAuthError } from "@/lib/workspaces/context"

export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const [workspaces, active] = await Promise.all([
      listUserWorkspaces(supabase, userId),
      resolveActiveWorkspace(supabase, userId),
    ])
    return NextResponse.json({
      workspaces,
      activeWorkspaceId: active.id,
    })
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    return dbError("app/api/workspaces/route.ts", error, 500)
  }
})
