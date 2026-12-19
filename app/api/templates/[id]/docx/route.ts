import { withAuth, errorResponse, HttpError, dbError } from "@/lib/api"
import { NextResponse } from "next/server"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { decryptDocumentTemplateContent } from "@/lib/documents/content-crypto"
import { renderDocumentContentAsDocx } from "@/lib/documents/render"

function safeFileName(value: string): string {
  const cleaned = value.normalize("NFKC").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 100)
  return cleaned || "document"
}

export const POST = withAuth<{ id: string }>(async (req, { supabase, userId }, params) => {
  const body = await req.json().catch(() => ({}))
  const requestedFormat = typeof body?.format === "string" ? body.format.trim().toLowerCase() : ""
  if (requestedFormat !== "docx" && requestedFormat !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    throw new HttpError("This export route currently supports DOCX output", 415)
  }

  try {
    const { data: template, error: templateError } = await supabase.from("document_templates")
      .select("id, workspace_id, name, current_version_id")
      .eq("id", params.id).is("archived_at", null).maybeSingle()
    if (templateError) return dbError("template export lookup", templateError, 500)
    if (!template) return errorResponse("Template not found", 404)
    const workspace = await resolveDocumentWorkspace(supabase, userId, template.workspace_id)

    const { data: settings, error: settingsError } = await supabase.from("workspace_document_settings")
      .select("export_formats").eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (settingsError) return dbError("template export settings", settingsError, 500)
    const enabledFormats = Array.isArray(settings?.export_formats) ? settings.export_formats : []
    if (!enabledFormats.includes("docx") &&
        !enabledFormats.includes("application/vnd.openxmlformats-officedocument.wordprocessingml.document")) {
      return errorResponse("DOCX export is not enabled in this workspace", 403)
    }

    if (!template.current_version_id) return errorResponse("Template has no saved revision", 409)
    const { data: version, error: versionError } = await supabase.from("document_template_versions")
      .select("content_format, content_ciphertext, content_sha256")
      .eq("id", template.current_version_id).eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (versionError) return dbError("template export revision", versionError, 500)
    if (!version) return errorResponse("Template revision not found", 404)

    const content = decryptDocumentTemplateContent(version.content_ciphertext, version.content_sha256)
    const bytes = new Uint8Array(await renderDocumentContentAsDocx(content))
    const filename = safeFileName(template.name)
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": "attachment; filename=\"" + filename + ".docx\"",
        "content-length": String(bytes.byteLength),
        "cache-control": "no-store",
      },
    })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    console.error("[api/templates/docx] export failed", error)
    return errorResponse("Template export failed", 500)
  }
})
