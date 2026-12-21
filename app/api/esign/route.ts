import { createHash } from "node:crypto"
import { withAuth, successResponse, errorResponse, HttpError, dbError } from "@/lib/api"
import { createServiceClient } from "@/lib/supabase/service"
import { createSignToken, SIGN_TOKEN_DAYS } from "@/lib/esign/signature"
import { resolveDocumentWorkspaceForDocument, resolveDocumentWorkspace, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { encryptSignatureRequestField, decryptSignatureRequestField, decryptWorkspaceEsignConsentText } from "@/lib/documents/content-crypto"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { sendEmail } from "@/lib/email/send"
import { encryptDocumentDeliveryField } from "@/lib/documents/content-crypto"

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = (await request.json().catch(() => ({}))) as {
    document_id?: string
    document_version_id?: string
    recipient_email?: string
  }
  if (!body.document_id || !body.document_version_id) {
    throw new HttpError("Choose a saved document and an exact revision to sign", 400)
  }
  const recipientEmail = (body.recipient_email || "").trim().toLowerCase()
  if (!EMAIL_PATTERN.test(recipientEmail) || recipientEmail.length > 254) {
    throw new HttpError("Enter a valid recipient email address", 400)
  }

  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, body.document_id)
    const { data: document, error: documentError } = await supabase.from("documents")
      .select("id, workspace_id, tenant_id, name, deleted_at")
      .eq("id", body.document_id).eq("workspace_id", workspace.workspaceId).is("deleted_at", null).maybeSingle()
    if (documentError) return dbError("esign document lookup", documentError, 500)
    if (!document) return errorResponse("Document not found", 404)

    const { data: version, error: versionError } = await supabase.from("document_versions")
      .select("id, workspace_id, document_id, version_number, storage_bucket, storage_path, mime_type, checksum_sha256")
      .eq("id", body.document_version_id).eq("workspace_id", workspace.workspaceId)
      .eq("document_id", document.id).maybeSingle()
    if (versionError) return dbError("esign document revision lookup", versionError, 500)
    if (!version) return errorResponse("The selected document revision was not found", 404)
    if (!version.storage_path || version.storage_bucket !== "documents" || version.mime_type !== DOCX_MIME) {
      return errorResponse("Only saved DOCX file revisions can currently be sent for electronic signature", 415)
    }
    if (!/^[0-9a-f]{64}$/.test(version.checksum_sha256 || "")) {
      return errorResponse("This revision has no verified integrity hash. Save a fresh revision before signing.", 409)
    }

    const { data: settings, error: settingsError } = await supabase.from("workspace_document_settings")
      .select("esign_consent_text_ciphertext, esign_consent_text_sha256, esign_consent_version")
      .eq("workspace_id", workspace.workspaceId).maybeSingle()
    if (settingsError) return dbError("esign consent settings", settingsError, 500)
    if (!settings?.esign_consent_text_ciphertext || !settings.esign_consent_version || !settings.esign_consent_text_sha256) {
      return errorResponse("Electronic-signing consent must be configured in this workspace before sending documents", 409)
    }
    const consentText = decryptWorkspaceEsignConsentText(settings.esign_consent_text_ciphertext)
    const consentHash = createHash("sha256").update(consentText, "utf8").digest("hex")
    if (consentHash !== settings.esign_consent_text_sha256) {
      return errorResponse("Workspace electronic-signing consent failed its integrity check", 409)
    }

    const service = createServiceClient()
    if (!service) return errorResponse("E-signature is not configured", 503)

    await service.from("esign_requests").update({ status: "void", voided_at: new Date().toISOString() })
      .eq("workspace_id", workspace.workspaceId).eq("document_id", document.id).eq("user_id", userId)
      .in("status", ["sent", "viewed"])

    const token = createSignToken()
    const { data: signRequest, error: insertError } = await service.from("esign_requests").insert({
      user_id: userId,
      workspace_id: workspace.workspaceId,
      document_id: document.id,
      document_version_id: version.id,
      tenant_id: document.tenant_id,
      template_id: null,
      fields: {},
      fields_ciphertext: encryptSignatureRequestField("fields", "{}"),
      signer_email_ciphertext: encryptSignatureRequestField("signer_email", recipientEmail),
      source_document_hash: version.checksum_sha256,
      token_hash: token.hash,
      expires_at: token.expiresAt.toISOString(),
      status: "sent",
    }).select("id").single()
    if (insertError || !signRequest) return dbError("esign version-bound request", insertError || { message: "Signing request insert returned no row" }, 500)

    const origin = process.env.NEXT_PUBLIC_APP_URL || "https://v0-bower-startup.vercel.app"
    const signingUrl = origin.replace(/\/$/, "") + "/sign/" + token.raw
    const safeDocument = decryptRow("documents", document as Record<string, any>)
    const documentName = String(safeDocument.name || "Document")
    const subject = "Signature requested: " + documentName
    const html = "<p>A document is ready for your review and electronic signature.</p>" +
      "<p><strong>" + documentName.replace(/[&<>"]/g, (value: string) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[value] || value)) + "</strong></p>" +
      '<p><a href="' + signingUrl + '">Review and sign document</a></p>' +
      "<p>This link expires in " + SIGN_TOKEN_DAYS + " days.</p>"
    const text = "A document is ready for your review and electronic signature.\n\n" +
      documentName + "\n\nReview and sign: " + signingUrl + "\n\nThis link expires in " + SIGN_TOKEN_DAYS + " days."
    const { data: delivery, error: deliveryInsertError } = await service.from("document_deliveries").insert({
      workspace_id: workspace.workspaceId,
      document_id: document.id,
      document_version_id: version.id,
      created_by: userId,
      recipient_email_ciphertext: encryptDocumentDeliveryField("recipient_email", recipientEmail),
      channel: "email",
      delivery_format: "text/html",
      subject_ciphertext: encryptDocumentDeliveryField("subject", subject),
      message_ciphertext: encryptDocumentDeliveryField("message", text),
      status: "queued",
      provider: "resend",
      metadata: { esign_request_id: signRequest.id },
    }).select("id").single()
    const deliveryResult = await sendEmail({ to: recipientEmail, subject, html, text })
    let deliveryStatus: "delivered" | "failed" = deliveryResult.delivered ? "delivered" : "failed"
    if (delivery?.id) {
      const now = new Date().toISOString()
      const { error: deliveryUpdateError } = await service.from("document_deliveries").update({
        status: deliveryStatus,
        provider: "resend",
        provider_message_id: deliveryResult.id || null,
        failure_code: deliveryResult.delivered ? null : "email_not_delivered",
        failure_details_ciphertext: deliveryResult.reason
          ? encryptDocumentDeliveryField("failure_details", deliveryResult.reason)
          : null,
        sent_at: deliveryResult.ok ? now : null,
        delivered_at: deliveryResult.delivered ? now : null,
        failed_at: deliveryResult.delivered ? null : now,
      }).eq("id", delivery.id)
      if (deliveryUpdateError) console.error("[esign] delivery status update failed", deliveryUpdateError.message)
    } else {
      console.error("[esign] could not record document delivery", deliveryInsertError?.message)
    }

    return successResponse({
      url: signingUrl,
      expires_at: token.expiresAt.toISOString(),
      days: SIGN_TOKEN_DAYS,
      document_id: document.id,
      document_name: documentName,
      document_version_id: version.id,
      version_number: version.version_number,
      delivery_status: deliveryStatus,
      delivery_recorded: Boolean(delivery?.id),
      delivered: deliveryResult.delivered,
      delivery_reason: deliveryResult.delivered ? null : deliveryResult.reason || "Email was not delivered; copy the link to share it.",
    })
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})

export const GET = withAuth(async (request, { supabase, userId }) => {
  const tenantId = new URL(request.url).searchParams.get("tenant_id")
  try {
    const workspace = await resolveDocumentWorkspace(supabase, userId)
    const service = createServiceClient()
    if (!service) return errorResponse("E-signature is not configured", 503)

    let currentQuery = service.from("esign_requests")
      .select("id, tenant_id, template_id, document_id, workspace_id, status, created_at, signed_at, signer_name, signer_name_ciphertext, countersigned_email_status")
      .eq("workspace_id", workspace.workspaceId).order("created_at", { ascending: false }).limit(25)
    let legacyQuery = service.from("esign_requests")
      .select("id, tenant_id, template_id, document_id, workspace_id, status, created_at, signed_at, signer_name, signer_name_ciphertext, countersigned_email_status")
      .eq("user_id", userId).is("workspace_id", null).order("created_at", { ascending: false }).limit(25)
    if (tenantId) {
      currentQuery = currentQuery.eq("tenant_id", tenantId)
      legacyQuery = legacyQuery.eq("tenant_id", tenantId)
    }
    const [current, legacy] = await Promise.all([currentQuery, legacyQuery])
    if (current.error) return dbError("esign workspace list", current.error, 500)
    if (legacy.error) return dbError("esign legacy list", legacy.error, 500)

    const rows = [...(current.data || []), ...(legacy.data || [])]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 25)
    const documentIds = [...new Set(rows.map((row) => row.document_id).filter((id): id is string => Boolean(id)))]
    const names = new Map<string, string>()
    if (documentIds.length) {
      const { data: docs, error: docsError } = await service.from("documents").select("id, name").in("id", documentIds)
      if (docsError) return dbError("esign document names", docsError, 500)
      for (const doc of docs || []) names.set(doc.id, String(decryptRow("documents", doc as Record<string, any>).name || "Document"))
    }
    return successResponse(rows.map((row) => ({
      id: row.id,
      tenant_id: row.tenant_id,
      template_id: row.template_id,
      document_id: row.document_id,
      document_name: row.document_id ? names.get(row.document_id) || "Document" : null,
      status: row.status,
      countersigned_email_status: row.countersigned_email_status || null,
      created_at: row.created_at,
      signed_at: row.signed_at,
      signer_name: row.signer_name_ciphertext
        ? decryptSignatureRequestField("signer_name", row.signer_name_ciphertext)
        : row.signer_name || null,
    })))
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
