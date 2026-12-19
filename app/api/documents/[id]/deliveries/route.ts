import { withAuth, successResponse, errorResponse, dbError } from "@/lib/api"
import { resolveDocumentWorkspaceForDocument, DocumentWorkspaceError } from "@/lib/documents/workspace-context"
import { decryptDocumentDeliveryField } from "@/lib/documents/content-crypto"

export const GET = withAuth<{ id: string }>(async (_request, { supabase, userId }, params) => {
  try {
    const workspace = await resolveDocumentWorkspaceForDocument(supabase, userId, params.id)
    const { data, error } = await supabase.from("document_deliveries")
      .select("id, document_version_id, channel, delivery_format, recipient_name_ciphertext, recipient_email_ciphertext, subject_ciphertext, message_ciphertext, status, provider, provider_message_id, failure_code, failure_details_ciphertext, queued_at, sent_at, delivered_at, opened_at, failed_at, created_at")
      .eq("workspace_id", workspace.workspaceId).eq("document_id", params.id)
      .order("created_at", { ascending: false }).limit(100)
    if (error) return dbError("document delivery history", error, 500)
    return successResponse((data || []).map((delivery: any) => ({
      id: delivery.id,
      document_version_id: delivery.document_version_id,
      channel: delivery.channel,
      delivery_format: delivery.delivery_format,
      recipient_name: delivery.recipient_name_ciphertext
        ? decryptDocumentDeliveryField("recipient_name", delivery.recipient_name_ciphertext)
        : null,
      recipient_email: delivery.recipient_email_ciphertext
        ? decryptDocumentDeliveryField("recipient_email", delivery.recipient_email_ciphertext)
        : null,
      subject: delivery.subject_ciphertext
        ? decryptDocumentDeliveryField("subject", delivery.subject_ciphertext)
        : null,
      message: delivery.message_ciphertext
        ? decryptDocumentDeliveryField("message", delivery.message_ciphertext)
        : null,
      status: delivery.status,
      provider: delivery.provider,
      provider_message_id: delivery.provider_message_id,
      failure_code: delivery.failure_code,
      failure_details: delivery.failure_details_ciphertext
        ? decryptDocumentDeliveryField("failure_details", delivery.failure_details_ciphertext)
        : null,
      queued_at: delivery.queued_at,
      sent_at: delivery.sent_at,
      delivered_at: delivery.delivered_at,
      opened_at: delivery.opened_at,
      failed_at: delivery.failed_at,
      created_at: delivery.created_at,
    })))
  } catch (error) {
    if (error instanceof DocumentWorkspaceError) return errorResponse(error.message, error.status)
    throw error
  }
})
