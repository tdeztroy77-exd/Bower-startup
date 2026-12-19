import { withAuth, successResponse, errorResponse, pickFields, blankToNull, HttpError, dbError } from "@/lib/api"
import type { NextRequest } from "next/server"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"
import { decryptDocumentOriginalFileName, encryptDocumentContent } from "@/lib/documents/content-crypto"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { createDocumentSignedUrl, toDocumentStoragePath } from "@/lib/documents/storage"

const FIELDS = ["name", "title", "type", "category_id", "property_id", "tenant_id", "unit_id", "management_arrangement_id", "notes", "expiry_date", "reminder_days_before"] as const

function decryptTenantRelation(value: unknown): unknown {
  if (!value) return value
  if (Array.isArray(value)) return value.map((tenant) => decryptRow("tenants", tenant as Record<string, any>))
  if (typeof value === "object") return decryptRow("tenants", value as Record<string, any>)
  return value
}

function parseReminderDays(value: unknown): number | null {
  const raw = blankToNull(value)
  if (raw === null) return null
  const days = Number(raw)
  if (!Number.isInteger(days) || days < 0 || days > 365) {
    throw new HttpError("Reminder days must be between 0 and 365", 400)
  }
  return days
}

export const GET = withAuth(async (req: NextRequest, { supabase, userId }) => {
  try {
    const params = new URL(req.url).searchParams
    const workspace = await resolveDocumentWorkspace(supabase, userId, params.get("workspace_id"))
    let query = supabase.from("documents")
      .select("*, properties(name, address), tenants(full_name), property_units(unit_code, name)")
      .eq("workspace_id", workspace.workspaceId).is("deleted_at", null)
      .order("created_at", { ascending: false })

    for (const key of ["property_id", "tenant_id", "unit_id", "category_id", "type"] as const) {
      const value = params.get(key)
      if (value) query = query.eq(key, value)
    }

    const { data, error } = await query
    if (error) return dbError("documents list", error, 500)
    const rows = (Array.isArray(data) ? data : []) as Record<string, any>[]
    const ids = rows.map((row) => row.current_version_id).filter((id): id is string => Boolean(id))
    const versions = new Map<string, Record<string, any>>()

    if (ids.length) {
      const result = await supabase.from("document_versions")
        .select("id, workspace_id, document_id, version_number, storage_bucket, storage_path, mime_type, file_size, checksum_sha256, content_format, original_file_name_ciphertext, created_at")
        .eq("workspace_id", workspace.workspaceId).in("id", ids)
      if (result.error) return dbError("document versions list", result.error, 500)
      for (const version of result.data || []) {
        const { original_file_name_ciphertext: originalFileNameCiphertext, ...metadata } = version
        versions.set(version.id, {
          ...metadata,
          original_file_name: originalFileNameCiphertext
            ? decryptDocumentOriginalFileName(originalFileNameCiphertext)
            : null,
        })
      }
    }

    const output = await Promise.all(rows.map(async (row) => {
      const safe = decryptRow("documents", row)
      safe.tenants = decryptTenantRelation(safe.tenants)
      const version = versions.get(String(row.current_version_id)) || null
      const path = version?.storage_path || toDocumentStoragePath(safe.file_url)
      return {
        ...safe,
        current_version: version,
        storage_path: path,
        file_url: path ? await createDocumentSignedUrl(supabase, path) : null,
        file_size: version?.file_size ?? safe.file_size ?? null,
        mime_type: version?.mime_type ?? safe.mime_type ?? null,
      }
    }))

    return successResponse(output)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})

export const POST = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const body = await req.json().catch(() => null)
  const fields = pickFields<Record<string, any>>(body, FIELDS)
  const rawName = typeof fields.name === "string" ? fields.name : typeof fields.title === "string" ? fields.title : ""
  const name = rawName.trim()
  if (!name) throw new HttpError("Document name is required", 400)
  if (name.length > 240) throw new HttpError("Document name is too long", 400)

  try {
    const workspace = await resolveDocumentWorkspace(
      supabase,
      userId,
      typeof body?.workspace_id === "string" ? body.workspace_id : null,
    )
    const { data: settings, error: settingsError } = await supabase.from("workspace_document_settings")
      .select("default_reminder_days_before")
      .eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (settingsError) return dbError("document workspace settings", settingsError, 500)
    if (!settings) return errorResponse("Document workspace settings are not configured", 503)

    const reminderDays = fields.reminder_days_before === undefined
      ? settings.default_reminder_days_before
      : parseReminderDays(fields.reminder_days_before)

    const insert = {
      user_id: userId,
      workspace_id: workspace.workspaceId,
      name,
      type: blankToNull(fields.type),
      category_id: blankToNull(fields.category_id),
      property_id: blankToNull(fields.property_id),
      tenant_id: blankToNull(fields.tenant_id),
      unit_id: blankToNull(fields.unit_id),
      management_arrangement_id: blankToNull(fields.management_arrangement_id),
      notes: blankToNull(fields.notes),
      expiry_date: blankToNull(fields.expiry_date),
      reminder_days_before: reminderDays,
      file_url: null,
      file_size: null,
      mime_type: null,
    }

    const { data, error } = await supabase.from("documents")
      .insert(encryptRow("documents", insert)).select("*").single()
    if (error) return dbError("document create", error, 500)

    if (Object.prototype.hasOwnProperty.call(body || {}, "content")) {
      const contentFormat = typeof body?.content_format === "string" ? body.content_format.trim() : ""
      if (!contentFormat || contentFormat.length > 80) {
        await supabase.from("documents").update(encryptRow("documents", { deleted_at: new Date().toISOString() })).eq("id", data.id)
        throw new HttpError("A valid content format is required for editable document content", 400)
      }
      const encryptedContent = encryptDocumentContent(body.content)
      const { data: version, error: versionError } = await supabase.from("document_versions").insert({
        workspace_id: workspace.workspaceId,
        document_id: data.id,
        version_number: 1,
        content_format: contentFormat,
        content_ciphertext: encryptedContent.ciphertext,
        content_sha256: encryptedContent.sha256,
        created_by: userId,
      }).select("id, version_number, content_format, content_sha256, created_at").single()
      if (versionError || !version) {
        await supabase.from("documents").update(encryptRow("documents", { deleted_at: new Date().toISOString() })).eq("id", data.id)
        return dbError("document content revision", versionError || { message: "Content revision insert returned no row" }, 500)
      }
      return successResponse({
        ...decryptRow("documents", data as Record<string, any>),
        current_version: { ...version, content: body.content },
      }, 201)
    }

    return successResponse(decryptRow("documents", data as Record<string, any>), 201)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
