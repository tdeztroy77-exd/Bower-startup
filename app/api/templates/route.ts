import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { encryptDocumentTemplateContent, decryptDocumentTemplateContent } from "@/lib/documents/content-crypto"

export const GET = withAuth(async (req: NextRequest, { supabase, userId }) => {
  try {
    const params = new URL(req.url).searchParams
    const workspace = await resolveDocumentWorkspace(supabase, userId, params.get("workspace_id"))
    const { data: templates, error } = await supabase.from("document_templates")
      .select("id, workspace_id, name, description, current_version_id, created_at, updated_at")
      .eq("workspace_id", workspace.workspaceId).is("archived_at", null)
      .order("updated_at", { ascending: false })
    if (error) return dbError("workspace templates list", error, 500)

    const versionIds = (templates || []).map((item: any) => item.current_version_id).filter((id: any): id is string => Boolean(id))
    const versions = new Map<string, Record<string, any>>()
    if (versionIds.length) {
      const result = await supabase.from("document_template_versions")
        .select("id, workspace_id, template_id, version_number, content_format, content_ciphertext, content_sha256, variable_schema, created_at")
        .eq("workspace_id", workspace.workspaceId).in("id", versionIds)
      if (result.error) return dbError("workspace template revisions", result.error, 500)
      for (const version of result.data || []) {
        versions.set(version.id, {
          id: version.id,
          version_number: version.version_number,
          content_format: version.content_format,
          content: decryptDocumentTemplateContent(version.content_ciphertext, version.content_sha256),
          variable_schema: version.variable_schema,
          content_sha256: version.content_sha256,
          created_at: version.created_at,
        })
      }
    }

    return successResponse((templates || []).map((template: any) => ({
      ...template,
      current_version: versions.get(String(template.current_version_id)) || null,
    })))
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})

export const POST = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  const contentFormat = typeof body?.content_format === "string" ? body.content_format.trim() : ""
  if (!name || name.length > 160) throw new HttpError("Template name is required and must be 160 characters or fewer", 400)
  if (!contentFormat || contentFormat.length > 80) throw new HttpError("A valid content format is required", 400)
  if (!Object.prototype.hasOwnProperty.call(body || {}, "content")) throw new HttpError("Template content is required", 400)
  if (body?.variable_schema !== undefined && !Array.isArray(body.variable_schema)) {
    throw new HttpError("Template variable schema must be an array", 400)
  }

  try {
    const workspace = await resolveDocumentWorkspace(
      supabase, userId, typeof body?.workspace_id === "string" ? body.workspace_id : null,
    )
    const { data: template, error: templateError } = await supabase.from("document_templates").insert({
      workspace_id: workspace.workspaceId,
      created_by: userId,
      name,
      description: typeof body.description === "string" ? body.description.trim() || null : null,
    }).select("id, workspace_id, name, description, current_version_id, created_at, updated_at").single()
    if (templateError || !template) return dbError("workspace template create", templateError || { message: "Template insert returned no row" }, 500)

    const encrypted = encryptDocumentTemplateContent(body.content)
    const { data: version, error: versionError } = await supabase.from("document_template_versions").insert({
      workspace_id: workspace.workspaceId,
      template_id: template.id,
      version_number: 1,
      content_format: contentFormat,
      content_ciphertext: encrypted.ciphertext,
      content_sha256: encrypted.sha256,
      variable_schema: Array.isArray(body.variable_schema) ? body.variable_schema : [],
      created_by: userId,
    }).select("id, version_number, content_format, content_sha256, variable_schema, created_at").single()
    if (versionError || !version) {
      await supabase.from("document_templates").update({ archived_at: new Date().toISOString() })
        .eq("id", template.id).eq("workspace_id", workspace.workspaceId)
      return dbError("workspace template revision", versionError || { message: "Template revision insert returned no row" }, 500)
    }
    return successResponse({
      ...template,
      current_version: { ...version, content: body.content },
    }, 201)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
