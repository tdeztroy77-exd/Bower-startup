import type { SupabaseClient } from "@supabase/supabase-js"
import { sendEmail } from "@/lib/email/send"
import { encryptDocumentDeliveryField } from "@/lib/documents/content-crypto"

/**
 * Countersigned copy by email.
 *
 * After the tenant signs, both parties receive the signed .docx as an
 * attachment: the signer, and the workspace owner (unless they switched the
 * copy off in Preferences). Each send is recorded in `document_deliveries`
 * and its outcome is written on the signing request.
 *
 * Email is best effort: a failed send never rolls back the signature.
 */
export type CountersignedInput = {
  service: SupabaseClient
  requestId: string
  ownerId: string
  workspaceId: string
  documentId: string
  signedVersionId: string
  documentTitle: string
  signed: Buffer
  signerEmail: string
}

type Recipient = { email: string; role: "signer" | "owner" }

function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char] || char))
}

async function ownerEmail(service: SupabaseClient, ownerId: string): Promise<string | null> {
  try {
    const { data } = await service.auth.admin.getUserById(ownerId)
    const email = data?.user?.email?.trim().toLowerCase()
    return email || null
  } catch {
    return null
  }
}

async function ownerWantsCopy(service: SupabaseClient, ownerId: string): Promise<boolean> {
  const { data } = await service.from("user_profiles").select("preferences").eq("user_id", ownerId).maybeSingle()
  const preferences = (data?.preferences || {}) as Record<string, string>
  return preferences.email_sign_copy_to_owner !== "off"
}

export async function sendCountersignedCopy(input: CountersignedInput): Promise<"sent" | "failed" | "skipped"> {
  const { service } = input
  const recipients: Recipient[] = []
  const signer = input.signerEmail.trim().toLowerCase()
  if (signer) recipients.push({ email: signer, role: "signer" })

  try {
    if (await ownerWantsCopy(service, input.ownerId)) {
      const email = await ownerEmail(service, input.ownerId)
      if (email && email !== signer) recipients.push({ email, role: "owner" })
    }
  } catch (error) {
    console.error("[esign] could not resolve the owner's email", error)
  }

  if (recipients.length === 0) {
    await recordStatus(service, input.requestId, "skipped")
    return "skipped"
  }

  const safeTitle = input.documentTitle
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
  const filename = `${safeTitle || "Document"} - signed.docx`
  const attachment = { filename, content: input.signed.toString("base64") }
  const subject = `Signed copy: ${input.documentTitle}`
  const html = `<p>The document below has been signed electronically.</p>` +
    `<p><strong>${escapeHtml(input.documentTitle)}</strong></p>` +
    `<p>The signed copy is attached to this email. It carries the signature certificate on its last page.</p>`
  const text = `The document below has been signed electronically.\n\n${input.documentTitle}\n\nThe signed copy is attached to this email. It carries the signature certificate on its last page.`

  let delivered = 0
  let attempted = 0
  for (const recipient of recipients) {
    attempted += 1
    const { data: delivery, error: deliveryInsertError } = await service.from("document_deliveries").insert({
      workspace_id: input.workspaceId,
      document_id: input.documentId,
      document_version_id: input.signedVersionId,
      created_by: input.ownerId,
      recipient_email_ciphertext: encryptDocumentDeliveryField("recipient_email", recipient.email),
      channel: "email",
      delivery_format: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      subject_ciphertext: encryptDocumentDeliveryField("subject", subject),
      message_ciphertext: encryptDocumentDeliveryField("message", text),
      status: "queued",
      provider: "resend",
      metadata: { esign_request_id: input.requestId, kind: "countersigned_copy", recipient: recipient.role },
    }).select("id").single()
    if (deliveryInsertError) {
      console.error("[esign] could not record countersigned delivery", deliveryInsertError.message)
    }

    const result = await sendEmail({ to: recipient.email, subject, html, text, attachments: [attachment] })
    const now = new Date().toISOString()
    if (delivery?.id) {
      const { error: updateError } = await service.from("document_deliveries").update({
        status: result.delivered ? "delivered" : "failed",
        provider: "resend",
        provider_message_id: result.id || null,
        failure_code: result.delivered ? null : "email_not_delivered",
        failure_details_ciphertext: result.reason ? encryptDocumentDeliveryField("failure_details", result.reason) : null,
        sent_at: result.ok ? now : null,
        delivered_at: result.delivered ? now : null,
        failed_at: result.delivered ? null : now,
      }).eq("id", delivery.id)
      if (updateError) console.error("[esign] countersigned delivery update failed", updateError.message)
    }
    if (result.delivered) delivered += 1
  }

  let status: "sent" | "failed" | "skipped"
  if (delivered > 0) status = "sent"
  else if (attempted > 0) {
    // No transport configured is not a failure of the signature — say so.
    status = process.env.RESEND_API_KEY?.trim() ? "failed" : "skipped"
  } else status = "skipped"
  await recordStatus(service, input.requestId, status)
  return status
}

async function recordStatus(service: SupabaseClient, requestId: string, status: "sent" | "failed" | "skipped") {
  try {
    const { error } = await service.from("esign_requests")
      .update({ countersigned_email_status: status, countersigned_email_sent_at: status === "sent" ? new Date().toISOString() : null })
      .eq("id", requestId)
    if (error) console.error("[esign] could not record countersigned email status", error.message)
  } catch (error) {
    console.error("[esign] could not record countersigned email status", error)
  }
}
