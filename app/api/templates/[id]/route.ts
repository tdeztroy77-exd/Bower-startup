import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { encryptDocumentTemplateContent, decryptDocumentTemplateContent } from "@/lib/documents/content-crypto"

async function loadTemplate(supabase: any, userId: string, id: string) {
  const { data, error } = await supabase.from("document_templates")
    .select("id, workspace_id, name, description, current_version_id, created_at, updated_at")
    .eq("id", id).is("archived_at", null).maybeSingle()
  if (error) throw new Error("Could not load template")
  if (!data) return null
  const workspace = await resolveDocumentWorkspace(supabase, userId, data.workspace_id)
  let version: Record<string, any> | null = null
  if (data.current_version_id) {
    const result = await supabase.from("document_template_versions")
      .select("id, version_number, content_format, content_ciphertext, content_sha256, variable_schema, created_at")
      .eq("id", data.current_version_id).eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (result.error) throw new Error("Could not load template revision")
    if (result.data) {
      version = {
        id: result.data.id,
        version_number: result.data.version_number,
        content_format: result.data.content_format,
        content: decryptDocumentTemplateContent(result.data.content_ciphertext, result.data.content_sha256),
        content_sha256: result.data.content_sha256,
        variable_schema: result.data.variable_schema,
        created_at: result.data.created_at,
      }
    }
  }
  return { template: data, workspace, version }
}

export const GET = withAuth<{ id: string }>(async (_req, { supabase, userId }, params) => {
  try {
    const loaded = await loadTemplate(supabase, userId, params.id)
    if (!loaded) return errorResponse("Template not found", 404)
    return successResponse({ ...loaded.template, current_version: loaded.version })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    return errorResponse(error instanceof Error ? error.message : "Could not load template", 500)
  }
})

export const PUT = withAuth<{ id: string }>(async (req, { supabase, userId }, params) => {
  const body = await req.json().catch(() => null)
  const hasContent = Object.prototype.hasOwnProperty.call(body || {}, "content")
  const contentFormat = typeof body?.content_format === "string" ? body.content_format.trim() : ""
  if (hasContent && (!contentFormat || contentFormat.length > 80)) throw new HttpError("A valid content format is required", 400)
  if (body?.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 160)) {
    throw new HttpError("Template name is required and must be 160 characters or fewer", 400)
  }
  if (body?.variable_schema !== undefined && !Array.isArray(body.variable_schema)) {
    throw new HttpError("Template variable schema must be an array", 400)
  }
  try {
    const loaded = await loadTemplate(supabase, userId, params.id)
    if (!loaded) return errorResponse("Template not found", 404)
    const update: Record<string, unknown> = {}
    if (body.name !== undefined) update.name = body.name.trim()
    if (body.description !== undefined) update.description = typeof body.description === "string" ? body.description.trim() || null : null
    if (Object.keys(update).length) {
      const result = await supabase.from("document_templates").update(update)
        .eq("id", params.id).eq("workspace_id", loaded.workspace.workspaceId)
      if (result.error) return dbError("workspace template update", result.error, 500)
    }

    let version = loaded.version
    if (hasContent) {
      const { data: latest, error: latestError } = await supabase.from("document_template_versions")
        .select("version_number").eq("workspace_id", loaded.workspace.workspaceId).eq("template_id", params.id)
        .order("version_number", { ascending: false }).limit(1)
      if (latestError) return dbError("workspace template revision lookup", latestError, 500)
      const encrypted = encryptDocumentTemplateContent(body.content)
      const { data, error } = await supabase.from("document_template_versions").insert({
        workspace_id: loaded.workspace.workspaceId,
        template_id: params.id,
        version_number: Number(latest?.[0]?.version_number || 0) + 1,
        content_format: contentFormat,
        content_ciphertext: encrypted.ciphertext,
        content_sha256: encrypted.sha256,
        variable_schema: Array.isArray(body.variable_schema) ? body.variable_schema : version?.variable_schema || [],
        created_by: userId,
      }).select("id, version_number, content_format, content_sha256, variable_schema, created_at").single()
      if (error || !data) return dbError("workspace template revision", error || { message: "Template revision insert returned no row" }, 500)
      version = { ...data, content: body.content }
    }

    const { data: refreshed, error: refreshError } = await supabase.from("document_templates")
      .select("id, workspace_id, name, description, current_version_id, created_at, updated_at")
      .eq("id", params.id).eq("workspace_id", loaded.workspace.workspaceId).single()
    if (refreshError) return dbError("workspace template refresh", refreshError, 500)
    return successResponse({ ...refreshed, current_version: version })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    return errorResponse(error instanceof Error ? error.message : "Could not update template", 500)
  }
})

export const DELETE = withAuth<{ id: string }>(async (_req, { supabase, userId }, params) => {
  try {
    const loaded = await loadTemplate(supabase, userId, params.id)
    if (!loaded) return errorResponse("Template not found", 404)
    const { data, error } = await supabase.from("document_templates")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", params.id).eq("workspace_id", loaded.workspace.workspaceId)
      .is("archived_at", null).select("id").maybeSingle()
    if (error) return dbError("workspace template archive", error, 500)
    if (!data) return errorResponse("Template not found", 404)
    return successResponse({ success: true, archived: true })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    return errorResponse(error instanceof Error ? error.message : "Could not archive template", 500)
  }
})
