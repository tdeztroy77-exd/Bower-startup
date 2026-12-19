import { withAuth, successResponse, errorResponse, pickFields, blankToNull, HttpError, dbError } from "@/lib/api"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { createDocumentSignedUrl, toDocumentStoragePath } from "@/lib/documents/storage"
const FIELDS = ["name","title","type","category_id","property_id","tenant_id","unit_id","management_arrangement_id","notes","expiry_date","reminder_days_before"] as const
function handleWorkspaceError(error: unknown) {
  if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
  throw error
}
export const GET = withAuth(async (_req, { supabase }, params) => {
  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    const { data, error } = await supabase.from("documents")
      .select("*, properties(name, address), tenants(full_name), property_units(unit_code, name)")
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).maybeSingle()
    if (error) return dbError("document detail", error, 500)
    if (!data) return errorResponse("Document not found", 404)
    const safe = decryptRow("documents", data as Record<string, any>)
    const relation = safe.tenants
    if (Array.isArray(relation)) safe.tenants = relation.map((tenant: any) => tenant ? decryptRow("tenants", tenant) : tenant)
    else if (relation && typeof relation === "object") safe.tenants = decryptRow("tenants", relation)
    let version: Record<string, any> | null = null
    if (data.current_version_id) {
      const result = await supabase.from("document_versions")
        .select("id, version_number, storage_bucket, storage_path, mime_type, file_size, checksum_sha256, content_format, created_at")
        .eq("id", data.current_version_id).eq("workspace_id", workspace.workspaceId).maybeSingle()
      if (result.error) return dbError("document current version", result.error, 500)
      version = result.data
    }
    const path = version?.storage_path || toDocumentStoragePath(safe.file_url)
    return successResponse({ ...safe, current_version: version, storage_path: path,
      file_url: path ? await createDocumentSignedUrl(supabase, path) : null,
      file_size: version?.file_size ?? safe.file_size ?? null,
      mime_type: version?.mime_type ?? safe.mime_type ?? null })
  } catch (error) { return handleWorkspaceError(error) }
})
export const PUT = withAuth(async (req, { supabase }, params) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, FIELDS)
  if (!Object.keys(fields).length) throw new HttpError("No fields to update", 400)
  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    const update: Record<string, any> = { ...fields }
    if (fields.title !== undefined && fields.name === undefined) update.name = blankToNull(fields.title)
    for (const key of ["property_id","tenant_id","unit_id","management_arrangement_id","category_id","notes","expiry_date"] as const) {
      if (fields[key] !== undefined) update[key] = blankToNull(fields[key])
    }
    if (fields.reminder_days_before !== undefined) update.reminder_days_before = Math.max(0, Math.min(365, Number(fields.reminder_days_before) || 0))
    delete update.title
    const { data, error } = await supabase.from("documents").update(encryptRow("documents", update))
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).select("*").maybeSingle()
    if (error) return dbError("document update", error, 500)
    if (!data) return errorResponse("Document not found", 404)
    return successResponse(decryptRow("documents", data as Record<string, any>))
  } catch (error) { return handleWorkspaceError(error) }
})
export const DELETE = withAuth(async (_req, { supabase }, params) => {
  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    const { data, error } = await supabase.from("documents").update({ deleted_at: new Date().toISOString() })
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).select("id").maybeSingle()
    if (error) return dbError("document archive", error, 500)
    if (!data) return errorResponse("Document not found", 404)
    return successResponse({ success: true, archived: true })
  } catch (error) { return handleWorkspaceError(error) }
})
