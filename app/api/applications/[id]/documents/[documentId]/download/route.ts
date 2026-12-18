import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service"
import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id) || !UUID_PATTERN.test(params.documentId)) {
    return errorResponse("Invalid application or document id", 400)
  }
  const [privateAccess, manageAccess] = await Promise.all([
    supabase.rpc("application_has_permission", { p_application_id: params.id, p_permission: "view_private_data" }),
    supabase.rpc("application_has_permission", { p_application_id: params.id, p_permission: "manage_documents" }),
  ])
  if (privateAccess.error) return dbError("applications/download-private-permission", privateAccess.error, 503)
  if (manageAccess.error) return dbError("applications/download-manage-permission", manageAccess.error, 503)
  if (privateAccess.data !== true && manageAccess.data !== true) return errorResponse("You do not have permission to download this document.", 403)

  const { data: document, error } = await supabase
    .from("application_documents")
    .select("storage_bucket, storage_object_path, mime_type, file_size_bytes")
    .eq("application_id", params.id)
    .eq("id", params.documentId)
    .maybeSingle()
  if (error) return dbError("applications/find-document", error, 503)
  if (!document) return errorResponse("Document not found", 404)

  if (!isServiceRoleConfigured()) return errorResponse("Secure document downloads are not configured.", 503)
  const service = createServiceClient()
  if (!service) return errorResponse("Secure document downloads are not configured.", 503)

  const { data: signed, error: signError } = await service.storage
    .from(document.storage_bucket)
    .createSignedUrl(document.storage_object_path, 60, { download: true })
  if (signError || !signed?.signedUrl) return dbError("applications/sign-document-download", signError, 503)

  const { error: auditError } = await supabase.rpc("record_application_document_download", {
    p_application_id: params.id,
    p_document_id: params.documentId,
  })
  if (auditError) return dbError("applications/audit-document-download", auditError, 503)

  const response = successResponse({
    url: signed.signedUrl,
    expires_in: 60,
    mime_type: document.mime_type,
    file_size_bytes: document.file_size_bytes,
  })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
})
