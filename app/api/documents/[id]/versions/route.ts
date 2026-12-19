import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { encryptDocumentContent, decryptDocumentOriginalFileName, decryptDocumentContent } from "@/lib/documents/content-crypto"
import { resolveDocumentWorkspaceForDocument, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { createDocumentSignedUrl } from "@/lib/documents/storage"

export const GET = withAuth<{ id: string }>(async (_req, { supabase, userId }, params) => {
  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const { data: document, error: documentError } = await supabase.from("documents")
      .select("current_version_id").eq("id", params.id).eq("workspace_id", workspace.workspaceId)
      .is("deleted_at", null).maybeSingle()
    if (documentError) return dbError("document version history", documentError, 500)
    if (!document) return errorResponse("Document not found", 404)

    const { data, error } = await supabase.from("document_versions")
      .select("id, version_number, content_format, content_ciphertext, content_sha256, storage_bucket, storage_path, mime_type, file_size, checksum_sha256, original_file_name_ciphertext, created_at")
      .eq("workspace_id", workspace.workspaceId).eq("document_id", params.id)
      .order("version_number", { ascending: false })
    if (error) return dbError("document version history", error, 500)

    const versions = await Promise.all((data || []).map(async (version: any) => {
      const { original_file_name_ciphertext: originalFileNameCiphertext, content_ciphertext: contentCiphertext, ...metadata } = version
      return {
        ...metadata,
        is_current: version.id === document.current_version_id,
        original_file_name: originalFileNameCiphertext
          ? decryptDocumentOriginalFileName(originalFileNameCiphertext)
          : null,
        content: contentCiphertext ? decryptDocumentContent(contentCiphertext, version.content_sha256) : null,
        file_url: version.storage_path ? await createDocumentSignedUrl(supabase, version.storage_path) : null,
      }
    }))
    return successResponse(versions)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})

export const POST = withAuth<{ id: string }>(async (req: NextRequest, { supabase, userId }, params) => {
  const body = await req.json().catch(() => null)
  if (!body || !Object.prototype.hasOwnProperty.call(body, "content")) {
    throw new HttpError("Document content is required", 400)
  }
  const contentFormat = typeof body.content_format === "string" ? body.content_format.trim() : ""
  if (!contentFormat || contentFormat.length > 80) {
    throw new HttpError("A valid content format is required", 400)
  }

  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const { data: latest, error: latestError } = await supabase.from("document_versions")
      .select("version_number").eq("workspace_id", workspace.workspaceId).eq("document_id", params.id)
      .order("version_number", { ascending: false }).limit(1)
    if (latestError) return dbError("document revision lookup", latestError, 500)

    const encrypted = encryptDocumentContent(body.content)
    const { data, error } = await supabase.from("document_versions").insert({
      workspace_id: workspace.workspaceId,
      document_id: params.id,
      version_number: Number(latest?.[0]?.version_number || 0) + 1,
      content_format: contentFormat,
      content_ciphertext: encrypted.ciphertext,
      content_sha256: encrypted.sha256,
      created_by: userId,
    }).select("id, version_number, content_format, content_sha256, created_at").single()

    if (error || !data) return dbError("document revision create", error || { message: "Revision insert returned no row" }, 500)
    return successResponse({ ...data, content: body.content }, 201)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
