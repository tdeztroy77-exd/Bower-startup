import { withAuth, successResponse, errorResponse, dbError } from "@/lib/api"
import { resolveActiveWorkspace, WorkspaceAuthError } from "@/lib/workspaces/context"

export const GET = withAuth(async (request, { supabase, userId }) => {
  try {
    const workspaceId = new URL(request.url).searchParams.get("workspace_id")
    const workspace = await resolveActiveWorkspace(supabase, userId, workspaceId)
    const { data, error } = await supabase
      .from("document_categories")
      .select("id, workspace_id, name, description, color, sort_order, created_at, updated_at")
      .eq("workspace_id", workspace.id)
      .is("archived_at", null)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })

    if (error) return dbError("app/api/document-categories/route.ts:get", error, 500)
    return successResponse({ workspace, categories: data ?? [] })
  } catch (error) {
    if (error instanceof WorkspaceAuthError) return errorResponse(error.message, error.status)
    return dbError("app/api/document-categories/route.ts:get", error, 500)
  }
})

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => null)
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name) return errorResponse("A category name is required", 400)
  if (name.length > 120) return errorResponse("Category names must be 120 characters or fewer", 400)

  try {
    const workspace = await resolveActiveWorkspace(
      supabase,
      userId,
      typeof body?.workspace_id === "string" ? body.workspace_id : null,
    )
    const { data, error } = await supabase
      .from("document_categories")
      .insert({
        workspace_id: workspace.id,
        name,
        description: typeof body.description === "string" ? body.description.trim() || null : null,
        color: typeof body.color === "string" ? body.color.trim() || null : null,
        sort_order: Number.isInteger(body.sort_order) ? body.sort_order : 0,
        created_by: userId,
      })
      .select("id, workspace_id, name, description, color, sort_order, created_at, updated_at")
      .single()

    if (error) {
      if (error.code === "23505") return errorResponse("A category with this name already exists in this workspace", 409)
      return dbError("app/api/document-categories/route.ts:post", error, 500)
    }
    return successResponse(data, 201)
  } catch (error) {
    if (error instanceof WorkspaceAuthError) return errorResponse(error.message, error.status)
    return dbError("app/api/document-categories/route.ts:post", error, 500)
  }
})
