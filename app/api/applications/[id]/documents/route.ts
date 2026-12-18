import { createHash, randomUUID } from "node:crypto"
import { FieldEncryptionError, decryptField, encryptField } from "@/lib/crypto/field-encryption"
import { createServiceClient, isServiceRoleConfigured } from "@/lib/supabase/service"
import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const CATEGORIES = ["identity", "proof_of_address", "proof_of_income", "employment", "rental_history", "company_registration", "other"] as const
const MAX_FILE_SIZE = 10 * 1024 * 1024

async function hasPermission(supabase: any, applicationId: string, permission: string) {
  return supabase.rpc("application_has_permission", {
    p_application_id: applicationId,
    p_permission: permission,
  })
}

function detectMime(bytes: Buffer): string | null {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf"
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
      bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp"
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png"
  return null
}

function extensionMatches(name: string, mime: string) {
  const extension = name.split(".").pop()?.toLowerCase()
  const allowed: Record<string, string[]> = {
    "application/pdf": ["pdf"],
    "image/jpeg": ["jpg", "jpeg"],
    "image/png": ["png"],
    "image/webp": ["webp"],
  }
  return !!extension && allowed[mime]?.includes(extension)
}

function decryptFilename(value: string) {
  return decryptField(value, { context: "application_documents.original_filename_ciphertext" })
}

export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  const access = await hasPermission(supabase, params.id, "view_private_data")
  if (access.error) return dbError("applications/documents-private-permission", access.error, 503)
  const manage = await hasPermission(supabase, params.id, "manage_documents")
  if (manage.error) return dbError("applications/document-management-permission", manage.error, 503)
  if (access.data !== true && manage.data !== true) return errorResponse("You do not have permission to view application documents.", 403)
  const columns = manage.data === true
    ? "id, applicant_id, category, original_filename_ciphertext, mime_type, file_size_bytes, review_status, uploaded_at, reviewed_at, expires_at, reviewer_note_ciphertext"
    : "id, applicant_id, category, original_filename_ciphertext, mime_type, file_size_bytes, review_status, uploaded_at, reviewed_at, expires_at"

  const { data, error } = await supabase
    .from("application_documents")
    .select(columns)
    .eq("application_id", params.id)
    .order("uploaded_at", { ascending: false })
  if (error) return dbError("applications/list-documents", error, 503)

  try {
    const documents = (data ?? []).map((row: Record<string, any>) => ({
      id: row.id,
      applicant_id: row.applicant_id,
      category: row.category,
      file_name: decryptFilename(row.original_filename_ciphertext),
      mime_type: row.mime_type,
      file_size_bytes: row.file_size_bytes,
      review_status: row.review_status,
      uploaded_at: row.uploaded_at,
      reviewed_at: row.reviewed_at,
      expires_at: row.expires_at,
      reviewer_note: manage.data === true && row.reviewer_note_ciphertext
        ? decryptField(row.reviewer_note_ciphertext, { context: "application_documents.reviewer_note_ciphertext" })
        : null,
    }))
    return successResponse({ data: documents })
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Document metadata cannot be decrypted with the configured encryption keys.", 503)
    return errorResponse("Document metadata could not be read securely.", 503)
  }
})

export const POST = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  if (!request.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
    return errorResponse("Content-Type must be multipart/form-data", 415)
  }
  const declaredLength = Number(request.headers.get("content-length") || "0")
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FILE_SIZE + 65_536) {
    return errorResponse("Upload request is too large", 413)
  }

  const access = await hasPermission(supabase, params.id, "manage_documents")
  if (access.error) return dbError("applications/upload-document-permission", access.error, 503)
  if (access.data !== true) return errorResponse("You do not have permission to upload application documents.", 403)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return errorResponse("Invalid multipart upload", 400)
  }
  const allowedFields = new Set(["file", "category", "applicant_id"])
  if ([...form.keys()].some((key) => !allowedFields.has(key))) return errorResponse("Upload contains unsupported fields", 400)
  if (form.getAll("file").length !== 1 || form.getAll("category").length !== 1 || form.getAll("applicant_id").length > 1) {
    return errorResponse("Upload fields must be supplied once", 400)
  }

  const file = form.get("file")
  const category = form.get("category")
  const applicantValue = form.get("applicant_id")
  if (!(file instanceof File)) return errorResponse("A document file is required", 400)
  if (typeof category !== "string" || !CATEGORIES.includes(category as (typeof CATEGORIES)[number])) {
    return errorResponse("Invalid document category", 400)
  }
  if (applicantValue !== null && typeof applicantValue !== "string") return errorResponse("Invalid applicant id", 400)
  const applicantId = typeof applicantValue === "string" && applicantValue.trim() ? applicantValue.trim() : null
  if (applicantId && !UUID_PATTERN.test(applicantId)) return errorResponse("Invalid applicant id", 400)
  if (file.size < 1 || file.size > MAX_FILE_SIZE) return errorResponse("Documents must be between 1 byte and 10 MB.", 413)

  const originalName = file.name.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, "").trim() ?? ""
  if (!originalName || originalName.length > 150) return errorResponse("Document filename is invalid", 400)

  const bytes = Buffer.from(await file.arrayBuffer())
  if (bytes.length !== file.size || bytes.length > MAX_FILE_SIZE) return errorResponse("Document size is invalid", 400)
  const mimeType = detectMime(bytes)
  if (!mimeType || !extensionMatches(originalName, mimeType)) {
    return errorResponse("Only genuine PDF, JPEG, PNG and WebP files are accepted.", 415)
  }

  let filenameCiphertext: string
  try {
    filenameCiphertext = encryptField(originalName, {
      context: "application_documents.original_filename_ciphertext",
    }) as string
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Document encryption is not configured. No file was saved.", 503)
    return errorResponse("Document metadata could not be secured.", 503)
  }

  if (!isServiceRoleConfigured()) return errorResponse("Secure document storage is not configured.", 503)
  const service = createServiceClient()
  if (!service) return errorResponse("Secure document storage is not configured.", 503)

  const documentId = randomUUID()
  const objectPath = `${params.id}/${documentId}`
  const digest = createHash("sha256").update(bytes).digest("hex")
  const { error: uploadError } = await service.storage
    .from("application-documents")
    .upload(objectPath, bytes, { contentType: mimeType, cacheControl: "60", upsert: false })

  if (uploadError) return dbError("applications/upload-document-storage", uploadError, 503)

  const { data, error } = await supabase.rpc("create_application_document_record", {
    p_document_id: documentId,
    p_application_id: params.id,
    p_applicant_id: applicantId,
    p_category: category,
    p_storage_object_path: objectPath,
    p_original_filename_ciphertext: filenameCiphertext,
    p_mime_type: mimeType,
    p_sha256_digest: digest,
    p_file_size_bytes: bytes.length,
  })

  if (error) {
    await service.storage.from("application-documents").remove([objectPath])
    if (error.code === "42501") return errorResponse("You do not have permission to upload this document.", 403)
    if (error.code === "23503") return errorResponse("Application or applicant not found", 404)
    if (error.code === "23514" || error.code === "22023") return errorResponse("Document details are invalid for this application.", 409)
    return dbError("applications/create-document-record", error, 500)
  }

  return successResponse({
    id: data?.document_id ?? documentId,
    category,
    mime_type: mimeType,
    file_size_bytes: bytes.length,
    review_status: "pending",
  }, 201)
})
