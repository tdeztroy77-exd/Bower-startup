import { randomUUID, createHash } from "node:crypto"
import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import { encryptRow } from "@/lib/crypto/pii-columns"
import type { NextRequest } from "next/server"
import { sanitizeUploadedImage } from "@/lib/security/sanitize-uploaded-image"
import { resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { encryptDocumentOriginalFileName } from "@/lib/documents/content-crypto"
import { isSafeDocumentStoragePath, DOCUMENT_STORAGE_BUCKET } from "@/lib/documents/storage"

export const dynamic = "force-dynamic"

const SUPPORTED_TYPES: Record<string, { ext: string; extensions: string[] }> = {
  "application/pdf": { ext: "pdf", extensions: ["pdf"] },
  "application/msword": { ext: "doc", extensions: ["doc"] },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", extensions: ["docx"] },
  "image/jpeg": { ext: "webp", extensions: ["jpg", "jpeg"] },
  "image/png": { ext: "webp", extensions: ["png"] },
  "image/gif": { ext: "webp", extensions: ["gif"] },
  "image/webp": { ext: "webp", extensions: ["webp"] },
  "text/plain": { ext: "txt", extensions: ["txt"] },
}
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]
const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0]
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function startsWithBytes(buf: Buffer, magic: number[]) {
  return buf.length >= magic.length && magic.every((byte, index) => buf[index] === byte)
}
function sniffMime(buf: Buffer): string | null {
  if (startsWithBytes(buf, PNG_MAGIC)) return "image/png"
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg"
  if (buf.length >= 3 && buf.subarray(0, 3).toString("ascii") === "GIF") return "image/gif"
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp"
  if (buf.length >= 5 && buf.subarray(0, 1024).includes(Buffer.from("%PDF-"))) return "application/pdf"
  if (startsWithBytes(buf, OLE2_MAGIC)) return "application/msword"
  if (startsWithBytes(buf, ZIP_MAGIC)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  return null
}
function looksLikeMarkup(buf: Buffer) {
  const head = buf.subarray(0, 512).toString("utf8").trimStart().toLowerCase()
  return ["<!doctype html", "<html", "<script", "<svg", "<iframe", "<object", "<?xml"].some((value) => head.startsWith(value))
}
function sanitiseFileName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? ""
  let cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.{2,}/g, ".").replace(/^[.]+/, "")
  if (!cleaned) cleaned = "upload"
  return cleaned.slice(0, 80)
}

export const POST = withAuth(async (req: NextRequest, { supabase, userId }) => {
  const form = await req.formData().catch(() => null)
  if (!form) throw new HttpError("Expected multipart/form-data", 400)
  const file = form.get("file")
  const documentId = String(form.get("document_id") || "")
  if (!(file instanceof File)) throw new HttpError("file is required", 400)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentId)) {
    throw new HttpError("Create the document before uploading a revision", 400)
  }
  if (file.size === 0) throw new HttpError("File is empty", 400)

  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    const { data: document, error: documentError } = await supabase.from("documents")
      .select("id, workspace_id, user_id, deleted_at")
      .eq("id", documentId).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).maybeSingle()
    if (documentError) return dbError("document upload ownership", documentError, 500)
    if (!document) return errorResponse("Document not found in the selected workspace", 404)

    const { data: settings, error: settingsError } = await supabase.from("workspace_document_settings")
      .select("max_upload_bytes, allowed_mime_types").eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (settingsError) return dbError("document upload settings", settingsError, 500)
    if (!settings) return errorResponse("Document upload settings are not configured", 503)
    const maxBytes = Number(settings.max_upload_bytes)
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) return errorResponse("Invalid workspace upload limit", 500)
    if (file.size > maxBytes) throw new HttpError("File exceeds this workspace's upload limit", 413)

    const declaredType = (file.type || "").toLowerCase().split(";")[0].trim()
    const allowed = SUPPORTED_TYPES[declaredType]
    if (!allowed) throw new HttpError("This file format is not supported by Bower", 415)
    if (Array.isArray(settings.allowed_mime_types) && settings.allowed_mime_types.length > 0 &&
        !settings.allowed_mime_types.includes(declaredType)) {
      throw new HttpError("This file format is not enabled for this workspace", 415)
    }

    const rawName = file.name.split(/[\\/]/).pop() ?? ""
    const clientExt = (rawName.match(/\.([a-zA-Z0-9]+)$/)?.[1] ?? "").toLowerCase()
    if (!allowed.extensions.includes(clientExt)) throw new HttpError("File extension does not match its content type", 415)

    const input = Buffer.from(await file.arrayBuffer())
    let storedBuffer = input
    let storedType = declaredType
    let storedExtension = allowed.ext
    if (declaredType.startsWith("image/")) {
      let safeImage: Awaited<ReturnType<typeof sanitizeUploadedImage>>
      try { safeImage = await sanitizeUploadedImage(input) }
      catch { throw new HttpError("The uploaded image is invalid or unsafe", 415) }
      if (safeImage.inputMimeType !== declaredType) throw new HttpError("Image content does not match its declared type", 415)
      storedBuffer = safeImage.buffer
      storedType = "image/webp"
      storedExtension = "webp"
    } else {
      const sniffed = sniffMime(input)
      if (sniffed && sniffed !== declaredType) throw new HttpError("File content does not match its declared type", 415)
      if (!sniffed && declaredType !== "text/plain") throw new HttpError("File content could not be verified", 415)
      if (!sniffed && looksLikeMarkup(input)) throw new HttpError("Text file must not contain markup", 415)
    }
    if (storedBuffer.byteLength > maxBytes) throw new HttpError("Sanitised file exceeds this workspace's upload limit", 413)
    if (Array.isArray(settings.allowed_mime_types) && settings.allowed_mime_types.length > 0 &&
        !settings.allowed_mime_types.includes(storedType)) {
      throw new HttpError("Workspace does not allow the sanitised output format", 415)
    }

    const { data: latest, error: latestError } = await supabase.from("document_versions")
      .select("version_number").eq("workspace_id", workspace.workspaceId).eq("document_id", documentId)
      .order("version_number", { ascending: false }).limit(1)
    if (latestError) return dbError("document revision lookup", latestError, 500)
    const versionNumber = Number(latest?.[0]?.version_number || 0) + 1
    const versionId = randomUUID()
    const baseName = sanitiseFileName(rawName.replace(/\\.[^.]*$/, ""))
    const path = "workspaces/" + workspace.workspaceId + "/members/" + userId +
      "/documents/" + documentId + "/" + versionId + "/" + baseName + "." + storedExtension
    if (!isSafeDocumentStoragePath(path)) throw new HttpError("Invalid storage path", 400)

    const { error: storageError } = await supabase.storage.from(DOCUMENT_STORAGE_BUCKET)
      .upload(path, storedBuffer, { cacheControl: "3600", upsert: false, contentType: storedType })
    if (storageError) return errorResponse("The file could not be stored. Please try again.", 500)

    const checksum = createHash("sha256").update(storedBuffer).digest("hex")
    const { data: version, error: versionError } = await supabase.from("document_versions").insert({
      id: versionId,
      workspace_id: workspace.workspaceId,
      document_id: documentId,
      version_number: versionNumber,
      storage_bucket: DOCUMENT_STORAGE_BUCKET,
      storage_path: path,
      original_file_name_ciphertext: encryptDocumentOriginalFileName(file.name),
      mime_type: storedType,
      file_size: storedBuffer.byteLength,
      checksum_sha256: checksum,
      created_by: userId,
    }).select("id, version_number, storage_bucket, storage_path, mime_type, file_size, checksum_sha256, created_at").single()

    if (versionError || !version) {
      await supabase.storage.from(DOCUMENT_STORAGE_BUCKET).remove([path])
      return dbError("document version insert", versionError || { message: "Version insert returned no row" }, 500)
    }

    const { error: updateError } = await supabase.from("documents")
      .update(encryptRow("documents", { file_size: storedBuffer.byteLength, mime_type: storedType }))
      .eq("id", documentId).eq("workspace_id", workspace.workspaceId)
    if (updateError) return dbError("document current file metadata", updateError, 500)

    return successResponse({ document_id: documentId, version, storage_path: path }, 201)
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    if (error instanceof HttpError) throw error
    throw error
  }
})
