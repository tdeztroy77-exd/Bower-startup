import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { decryptWorkspaceEsignConsentText, encryptWorkspaceEsignConsentText } from "@/lib/documents/content-crypto"

const EXPORT_FORMATS = new Set(["docx"])
const MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "text/plain",
])

export const GET = withAuth(async (_req, { supabase, userId }) => {
  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    const { data, error } = await supabase.from("workspace_document_settings")
      .select("max_upload_bytes, allowed_mime_types, export_formats, default_export_format, retention_days, default_reminder_days_before, esign_consent_text_ciphertext, esign_consent_text_sha256, esign_consent_version, esign_consent_updated_at, updated_at")
      .eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (error) return dbError("document settings read", error, 500)
    if (!data) return errorResponse("Document settings are not configured", 503)
    return successResponse({
      max_upload_bytes: data.max_upload_bytes,
      allowed_mime_types: data.allowed_mime_types || [],
      export_formats: data.export_formats || [],
      default_export_format: data.default_export_format,
      retention_days: data.retention_days,
      default_reminder_days_before: data.default_reminder_days_before,
      esign_consent_text: data.esign_consent_text_ciphertext
        ? decryptWorkspaceEsignConsentText(data.esign_consent_text_ciphertext)
        : "",
      esign_consent_text_sha256: data.esign_consent_text_sha256,
      esign_consent_version: data.esign_consent_version || "",
      esign_consent_updated_at: data.esign_consent_updated_at,
      updated_at: data.updated_at,
      can_manage: ["owner", "admin"].includes(workspace.membershipRole),
    })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})

export const PUT = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object") throw new HttpError("Settings payload is required", 400)
  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    if (!["owner", "admin"].includes(workspace.membershipRole)) {
      return errorResponse("Only workspace owners and admins can change document settings", 403)
    }

    const update: Record<string, unknown> = { updated_by: userId, updated_at: new Date().toISOString() }
    if (body.default_reminder_days_before !== undefined) {
      const value = body.default_reminder_days_before
      if (value === null || value === "") update.default_reminder_days_before = null
      else {
        const days = Number(value)
        if (!Number.isInteger(days) || days < 0 || days > 365) throw new HttpError("Default reminder days must be between 0 and 365", 400)
        update.default_reminder_days_before = days
      }
    }
    if (body.export_formats !== undefined) {
      if (!Array.isArray(body.export_formats) || body.export_formats.some((format: unknown) => typeof format !== "string" || !EXPORT_FORMATS.has(format))) {
        throw new HttpError("One or more export formats are not supported", 400)
      }
      update.export_formats = [...new Set(body.export_formats)]
    }
    if (body.allowed_mime_types !== undefined) {
      if (!Array.isArray(body.allowed_mime_types) || body.allowed_mime_types.some((mime: unknown) => typeof mime !== "string" || !MIME_TYPES.has(mime))) {
        throw new HttpError("One or more upload formats are not supported", 400)
      }
      update.allowed_mime_types = [...new Set(body.allowed_mime_types)]
    }
    if (body.retention_days !== undefined) {
      const value = body.retention_days
      if (value === null || value === "") update.retention_days = null
      else {
        const days = Number(value)
        if (!Number.isInteger(days) || days < 0 || days > 36500) throw new HttpError("Retention days must be between 0 and 36500", 400)
        update.retention_days = days
      }
    }

    const hasConsentText = Object.prototype.hasOwnProperty.call(body, "esign_consent_text")
    const hasConsentVersion = Object.prototype.hasOwnProperty.call(body, "esign_consent_version")
    if (hasConsentText !== hasConsentVersion) throw new HttpError("Consent text and its version must be saved together", 400)
    if (hasConsentText) {
      const text = typeof body.esign_consent_text === "string" ? body.esign_consent_text.trim() : ""
      const version = typeof body.esign_consent_version === "string" ? body.esign_consent_version.trim() : ""
      if (!text && !version) {
        update.esign_consent_text_ciphertext = null
        update.esign_consent_text_sha256 = null
        update.esign_consent_version = null
        update.esign_consent_updated_at = null
      } else {
        if (!text || text.length > 12000 || !version || version.length > 80) {
          throw new HttpError("Provide consent text and a version label (maximum 80 characters)", 400)
        }
        const encrypted = encryptWorkspaceEsignConsentText(text)
        update.esign_consent_text_ciphertext = encrypted.ciphertext
        update.esign_consent_text_sha256 = encrypted.sha256
        update.esign_consent_version = version
        update.esign_consent_updated_at = new Date().toISOString()
      }
    }

    const { data, error } = await supabase.from("workspace_document_settings")
      .update(update).eq("workspace_id", workspace.workspaceId)
      .select("max_upload_bytes, allowed_mime_types, export_formats, default_export_format, retention_days, default_reminder_days_before, esign_consent_text_ciphertext, esign_consent_text_sha256, esign_consent_version, esign_consent_updated_at, updated_at")
      .single()
    if (error) return dbError("document settings update", error, 500)
    return successResponse({
      max_upload_bytes: data.max_upload_bytes,
      allowed_mime_types: data.allowed_mime_types || [],
      export_formats: data.export_formats || [],
      default_export_format: data.default_export_format,
      retention_days: data.retention_days,
      default_reminder_days_before: data.default_reminder_days_before,
      esign_consent_text: data.esign_consent_text_ciphertext ? decryptWorkspaceEsignConsentText(data.esign_consent_text_ciphertext) : "",
      esign_consent_text_sha256: data.esign_consent_text_sha256,
      esign_consent_version: data.esign_consent_version || "",
      esign_consent_updated_at: data.esign_consent_updated_at,
      updated_at: data.updated_at,
      can_manage: true,
    })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    if (error instanceof HttpError) throw error
    throw error
  }
})
