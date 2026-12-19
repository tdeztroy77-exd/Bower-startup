import { withAuth, errorResponse, dbError } from "@/lib/api"
import { NextResponse } from "next/server"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { resolveDocumentWorkspaceForDocument, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { decryptDocumentContent } from "@/lib/documents/content-crypto"
import { renderDocumentContentAsDocx } from "@/lib/documents/render"
import { sha256 } from "@/lib/esign/signature"

function safeName(value: string) {
  return value.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 100) || "document"
}

export const POST = withAuth<{ id: string }>(async (_request, { supabase, userId }, params) => {
  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const { data: document, error: documentError } = await supabase.from("documents")
      .select("id, name, current_version_id, deleted_at")
      .eq("id", params.id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).maybeSingle()
    if (documentError) return dbError("document export lookup", documentError, 500)
    if (document) decryptRow("documents", document as Record<string, any>)
    if (!document || !document.current_version_id) return errorResponse("Document has no saved revision to export", 404)

    const { data: settings, error: settingsError } = await supabase.from("workspace_document_settings")
      .select("export_formats").eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (settingsError) return dbError("document export settings", settingsError, 500)
    const enabled = Array.isArray(settings?.export_formats) ? settings.export_formats : []
    if (!enabled.includes("docx") && !enabled.includes("application/vnd.openxmlformats-officedocument.wordprocessingml.document")) {
      return errorResponse("DOCX export is not enabled in this workspace", 403)
    }

    const { data: version, error: versionError } = await supabase.from("document_versions")
      .select("storage_bucket, storage_path, mime_type, checksum_sha256, content_ciphertext, content_sha256")
      .eq("id", document.current_version_id).eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (versionError) return dbError("document export revision", versionError, 500)
    if (!version) return errorResponse("Document revision not found", 404)

    let bytes: Buffer
    if (version.storage_path && version.storage_bucket === "documents") {
      if (version.mime_type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
        return errorResponse("Only DOCX file revisions can be exported in their original format", 415)
      }
      const { data: blob, error } = await supabase.storage.from("documents").download(version.storage_path)
      if (error || !blob) return errorResponse("Could not load the saved document revision", 500)
      bytes = Buffer.from(await blob.arrayBuffer())
      if (sha256(bytes) !== version.checksum_sha256) return errorResponse("Document revision failed its integrity check", 409)
    } else if (version.content_ciphertext) {
      const content = decryptDocumentContent(version.content_ciphertext, version.content_sha256)
      bytes = await renderDocumentContentAsDocx(content)
    } else {
      return errorResponse("This revision has no exportable content", 415)
    }

    const name = safeName(String(document.name || "document"))
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": "attachment; filename=\"" + name + ".docx\"",
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
      },
    })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
