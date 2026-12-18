import { withAuth, successResponse, errorResponse, dbError } from "@/lib/api"
import { loadWorkspaceContext, resolveActiveWorkspace, WorkspaceAuthError } from "@/lib/workspaces/context"

type RouteParams = { id: string }

export const PATCH = withAuth(async (request, { supabase, userId }, params: RouteParams) => {
  const body = await request.json().catch(() => null)
  const { data: existing, error: loadError } = await supabase
    .from("document_categories")
    .select("id, workspace_id")
    .eq("id", params.id)
    .maybeSingle()

  if (loadError) return dbError("app/api/document-categories/[id]/route.ts:load", loadError, 500)
  if (!existing) return errorResponse("Document category not found", 404)

  try {
    await loadWorkspaceContext(supabase, userId, existing.workspace_id)
    const updates: Record<string, unknown> = {}
    if (typeof body?.name === "string") {
      const name = body.name.trim()
      if (!name || name.length > 120) return errorResponse("Category name must contain 1–120 characters", 400)
      updates.name = name
    }
    if (typeof body?.description === "string") updates.description = body.description.trim() || null
    if (typeof body?.color === "string") updates.color = body.color.trim() || null
    if (Number.isInteger(body?.sort_order)) updates.sort_order = body.sort_order

    if (Object.keys(updates).length === 0) return errorResponse("No category changes were supplied", 400)

    const { data, error } = await supabase
      .from("document_categories")
      .update(updates)
      .eq("id", params.id)
      .eq("workspace_id", existing.workspace_id)
      .select("id, workspace_id, name, description, color, sort_order, created_at, updated_at")
      .single()

    if (error) {
      if (error.code === "23505") return errorResponse("A category with this name already exists in this workspace", 409)
      return dbError("app/api/document-categories/[id]/route.ts:patch", error, 500)
    }
    return successResponse(data)
  } catch (error) {
    if (error instanceof WorkspaceAuthError) return errorResponse(error.message, error.status)
    return dbError("app/api/document-categories/[id]/route.ts:patch", error, 500)
  }
})

export const DELETE = withAuth(async (_request, { supabase, userId }, params: RouteParams) => {
  const { data: existing, error: loadError } = await supabase
    .from("document_categories")
    .select("id, workspace_id")
    .eq("id", params.id)
    .maybeSingle()

  if (loadError) return dbError("app/api/document-categories/[id]/route.ts:load-delete", loadError, 500)
  if (!existing) return errorResponse("Document category not found", 404)

  try {
    await loadWorkspaceContext(supabase, userId, existing.workspace_id)
    const { error } = await supabase
      .from("document_categories")
      .update({ archived_at: new Date().toISOString(), archived_by: userId })
      .eq("id", params.id)
      .eq("workspace_id", existing.workspace_id)

    if (error) return dbError("app/api/document-categories/[id]/route.ts:archive", error, 500)
    return successResponse({ id: params.id, archived: true })
  } catch (error) {
    if (error instanceof WorkspaceAuthError) return errorResponse(error.message, error.status)
    return dbError("app/api/document-categories/[id]/route.ts:delete", error, 500)
  }
})
