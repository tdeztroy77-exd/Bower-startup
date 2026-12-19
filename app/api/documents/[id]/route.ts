import { withAuth, successResponse, errorResponse, pickFields, blankToNull, HttpError, dbError } from "@/lib/api"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { decryptDocumentContent, decryptDocumentOriginalFileName } from "@/lib/documents/content-crypto"
import { resolveDocumentWorkspaceForDocument, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { createDocumentSignedUrl, toDocumentStoragePath } from "@/lib/documents/storage"

const FIELDS = ["name", "title", "type", "category_id", "property_id", "tenant_id", "unit_id", "management_arrangement_id", "notes", "expiry_date", "reminder_days_before"] as const

function handleWorkspaceError(error: unknown) {
  if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
  throw error
}

function decryptTenantRelation(value: unknown): unknown {
  if (!value) return value
  if (Array.isArray(value)) {
    return value.map((tenant) => decryptRow("tenants", tenant as Record<string, any>))
  }
  if (typeof value === "object") {
    return decryptRow("tenants", value as Record<string, any>)
  }
  return value
}

export const GET = withAuth(async (_req, { supabase, userId }, params) => {
  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const { data, error } = await supabase.from("documents")
      .select("*, properties(name, address), tenants(full_name), property_units(unit_code, name)")
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).maybeSingle()
    if (error) return dbError("document detail", error, 500)
    if (!data) return errorResponse("Document not found", 404)

    const safe = decryptRow("documents", data as Record<string, any>)
    safe.tenants = decryptTenantRelation(safe.tenants)

    let version: Record<string, any> | null = null
    if (data.current_version_id) {
      const result = await supabase.from("document_versions")
        .select("id, version_number, storage_bucket, storage_path, mime_type, file_size, checksum_sha256, content_format, content_ciphertext, content_sha256, original_file_name_ciphertext, created_at")
        .eq("id", data.current_version_id).eq("workspace_id", workspace.workspaceId).maybeSingle()
      if (result.error) return dbError("document current version", result.error, 500)
      if (result.data) {
        const {
          content_ciphertext: contentCiphertext,
          original_file_name_ciphertext: originalFileNameCiphertext,
          ...versionMetadata
        } = result.data
        version = {
          ...versionMetadata,
          content: contentCiphertext
            ? decryptDocumentContent(contentCiphertext, result.data.content_sha256 ?? undefined)
            : null,
          original_file_name: originalFileNameCiphertext
            ? decryptDocumentOriginalFileName(originalFileNameCiphertext)
            : null,
        }
      }
    }

    const path = version?.storage_path || toDocumentStoragePath(safe.file_url)
    return successResponse({
      ...safe,
      current_version: version,
      storage_path: path,
      file_url: path ? await createDocumentSignedUrl(supabase, path) : null,
      file_size: version?.file_size ?? safe.file_size ?? null,
      mime_type: version?.mime_type ?? safe.mime_type ?? null,
    })
  } catch (error) {
    return handleWorkspaceError(error)
  }
})

export const PUT = withAuth(async (req, { supabase, userId }, params) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, FIELDS)
  if (!Object.keys(fields).length) throw new HttpError("No fields to update", 400)

  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const update: Record<string, any> = { ...fields }
    if (fields.title !== undefined && fields.name === undefined) update.name = blankToNull(fields.title)

    for (const key of ["property_id", "tenant_id", "unit_id", "management_arrangement_id", "category_id", "notes", "expiry_date"] as const) {
      if (fields[key] !== undefined) update[key] = blankToNull(fields[key])
    }

    if (fields.reminder_days_before !== undefined) {
      const raw = blankToNull(fields.reminder_days_before)
      if (raw === null) {
        update.reminder_days_before = null
      } else {
        const reminderDays = Number(raw)
        if (!Number.isInteger(reminderDays) || reminderDays < 0 || reminderDays > 365) {
          throw new HttpError("Reminder days must be between 0 and 365", 400)
        }
        update.reminder_days_before = reminderDays
      }
    }

    delete update.title
    const { data, error } = await supabase.from("documents")
      .update(encryptRow("documents", update))
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null)
      .select("*").maybeSingle()

    if (error) return dbError("document update", error, 500)
    if (!data) return errorResponse("Document not found", 404)
    return successResponse(decryptRow("documents", data as Record<string, any>))
  } catch (error) {
    if (error instanceof HttpError) throw error
    return handleWorkspaceError(error)
  }
})

export const DELETE = withAuth(async (_req, { supabase, userId }, params) => {
  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const { data, error } = await supabase.from("documents")
      .update(encryptRow("documents", { deleted_at: new Date().toISOString() }))
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null)
      .select("id").maybeSingle()

    if (error) return dbError("document archive", error, 500)
    if (!data) return errorResponse("Document not found", 404)
    return successResponse({ success: true, archived: true })
  } catch (error) {
    return handleWorkspaceError(error)
  }
})
