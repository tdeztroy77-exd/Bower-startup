import { NextResponse } from "next/server"
import { withAuth, errorResponse, dbError } from "@/lib/api"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { sha256 } from "@/lib/esign/signature"

function safeName(value: string) {
  return value.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 100) || "document"
}

export const GET = withAuth<{ id: string }>(async (_request, { supabase, userId }, params) => {
  const service = createServiceClient()
  if (!service) return errorResponse("E-signature is not configured", 503)
  const { data, error } = await service.from("esign_requests")
    .select("id, user_id, workspace_id, document_id, signed_document_version_id, status, signed_docx, template_id")
    .eq("id", params.id).eq("user_id", userId).maybeSingle()
  if (error) return dbError("esign document", error, 500)
  if (!data) return errorResponse("Signing request not found", 404)

  try {
    if (data.workspace_id) await resolveDocumentWorkspace(supabase, userId, data.workspace_id)
    if (data.status !== "signed") return errorResponse("This document has not been signed yet", 409)

    if (data.signed_document_version_id && data.workspace_id) {
      const { data: version, error: versionError } = await service.from("document_versions")
        .select("storage_path, mime_type, checksum_sha256")
        .eq("id", data.signed_document_version_id).eq("workspace_id", data.workspace_id).maybeSingle()
      if (versionError) return dbError("signed document revision", versionError, 500)
      if (!version?.storage_path) return errorResponse("Signed document not found", 404)
      const { data: blob, error: downloadError } = await service.storage.from("documents").download(version.storage_path)
      if (downloadError || !blob) return errorResponse("Signed document could not be loaded", 500)
      const bytes = Buffer.from(await blob.arrayBuffer())
      if (sha256(bytes) !== version.checksum_sha256) return errorResponse("Signed document failed its integrity check", 409)
      const { data: doc } = await service.from("documents").select("name").eq("id", data.document_id).maybeSingle()
      const name = doc ? decryptRow("documents", doc as Record<string, any>).name : "document"
      return new NextResponse(bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          "content-type": version.mime_type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "content-disposition": "attachment; filename=\"" + safeName(String(name || "document")) + "-signed.docx\"",
          "cache-control": "no-store",
        },
      })
    }

    if (!data.signed_docx) return errorResponse("Signed document not found", 404)
    const bytes = Buffer.from(data.signed_docx, "base64")
    return new NextResponse(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": "attachment; filename=\"" + safeName(String(data.template_id || "document")) + "-signed.docx\"",
        "cache-control": "no-store",
      },
    })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
