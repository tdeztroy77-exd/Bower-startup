import { createServiceClient } from "@/lib/supabase/service"
import { getTemplate } from "@/lib/templates/templates"
import { hashSignToken, isSignTokenActive } from "@/lib/esign/signature"
import { decryptRow } from "@/lib/crypto/pii-columns"
import {
  decryptSignatureRequestField,
  decryptWorkspaceEsignConsentText,
} from "@/lib/documents/content-crypto"
import { createDocumentSignedUrl } from "@/lib/documents/storage"

export type SignRequestView = {
  id: string
  template_id: string | null
  template_title: string
  fields: Record<string, string>
  status: string
  expires_at: string
  tenant_name: string
  property_name: string | null
  signed_at: string | null
  signer_name: string | null
  document_id: string | null
  document_name: string | null
  document_url: string | null
  recipient_email: string | null
  consent_text: string | null
}

function parseFields(value: string | null | undefined): Record<string, string> {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export async function loadSignRequest(raw: string, options: { recordView?: boolean } = {}) {
  if (!raw || raw.length < 20) return null
  const service = createServiceClient()
  if (!service) return null

  const { data: request, error: requestError } = await service
    .from("esign_requests")
    .select("id, user_id, tenant_id, template_id, fields, status, expires_at, signed_at, signer_name, viewed_at, workspace_id, document_id, document_version_id, signed_document_version_id, fields_ciphertext, signer_name_ciphertext, signer_email_ciphertext, source_document_hash, signed_document_hash, electronic_consent_at, electronic_consent_version")
    .eq("token_hash", hashSignToken(raw))
    .maybeSingle()

  if (requestError || !isSignTokenActive(request)) return null

  if (request?.document_version_id && request.workspace_id && request.document_id) {
    const [{ data: document }, { data: version }, { data: tenant }, { data: settings }] = await Promise.all([
      service.from("documents").select("id, workspace_id, name, tenant_id, property_id, deleted_at")
        .eq("id", request.document_id).eq("workspace_id", request.workspace_id).maybeSingle(),
      service.from("document_versions").select("id, workspace_id, document_id, version_number, storage_bucket, storage_path, mime_type, file_size, checksum_sha256, content_format")
        .eq("id", request.document_version_id).eq("workspace_id", request.workspace_id).maybeSingle(),
      request.tenant_id
        ? service.from("tenants").select("full_name, first_name, last_name, property_id").eq("id", request.tenant_id).maybeSingle()
        : Promise.resolve({ data: null }),
      service.from("workspace_document_settings")
        .select("esign_consent_text_ciphertext, esign_consent_text_sha256, esign_consent_version")
        .eq("workspace_id", request.workspace_id).maybeSingle(),
    ])

    if (!document || (document.deleted_at && request.status !== "signed") || !version || version.document_id !== document.id ||
        !version.storage_path || version.mime_type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        !settings?.esign_consent_text_ciphertext || !settings.esign_consent_version ||
        !settings.esign_consent_text_sha256) return null

    const safeDocument = decryptRow("documents", document as Record<string, any>)
    const consentText = decryptWorkspaceEsignConsentText(settings.esign_consent_text_ciphertext)
    const consentHash = (await import("node:crypto")).createHash("sha256").update(consentText, "utf8").digest("hex")
    if (consentHash !== settings.esign_consent_text_sha256) return null

    const recipientEmail = request.signer_email_ciphertext
      ? decryptSignatureRequestField("signer_email", request.signer_email_ciphertext)
      : null
    const signerName = request.signer_name_ciphertext
      ? decryptSignatureRequestField("signer_name", request.signer_name_ciphertext)
      : null
    const tenantName = tenant
      ? decryptRow("tenants", tenant as Record<string, any>).full_name ||
        [decryptRow("tenants", tenant as Record<string, any>).first_name, decryptRow("tenants", tenant as Record<string, any>).last_name].filter(Boolean).join(" ") ||
        "Recipient"
      : signerName || "Recipient"

    let propertyName: string | null = null
    const propertyId = safeDocument.property_id || tenant?.property_id
    if (propertyId) {
      const { data: property } = await service.from("properties").select("name").eq("id", propertyId).maybeSingle()
      propertyName = property?.name || null
    }

    const documentUrl = await createDocumentSignedUrl(service, version.storage_path)
    if (!documentUrl) return null

    if (options.recordView && request.status === "sent") {
      const now = new Date().toISOString()
      await service.from("esign_requests").update({ status: "viewed", viewed_at: now })
        .eq("id", request.id).eq("status", "sent")
      await service.from("esign_events").insert({ request_id: request.id, event: "viewed" })
    }

    return {
      service,
      request,
      tenantName,
      propertyName,
      meta: null,
      documentTitle: safeDocument.name || "Document",
      documentUrl,
      documentVersion: version,
      documentId: document.id,
      workspaceId: request.workspace_id,
      recipientEmail,
      consentText,
      consentVersion: settings.esign_consent_version,
      signerName,
    }
  }

  const [{ data: tenant }, { data: property }, meta] = await Promise.all([
    service.from("tenants").select("full_name, first_name, last_name, property_id").eq("id", request!.tenant_id).maybeSingle(),
    service.from("tenants").select("properties(name)").eq("id", request!.tenant_id).maybeSingle(),
    Promise.resolve(getTemplate(request!.template_id)),
  ])
  if (!tenant) return null

  if (options.recordView && request!.status === "sent") {
    const now = new Date().toISOString()
    await service.from("esign_requests").update({ status: "viewed", viewed_at: now })
      .eq("id", request!.id).eq("status", "sent")
    await service.from("esign_events").insert({ request_id: request!.id, event: "viewed" })
  }

  const safeTenant = decryptRow("tenants", tenant as Record<string, any>)
  const tenantName = safeTenant.full_name ||
    [safeTenant.first_name, safeTenant.last_name].filter(Boolean).join(" ") || "Tenant"

  return {
    service,
    request: request!,
    tenantName,
    propertyName: (property as any)?.properties?.name || null,
    meta,
    documentTitle: meta?.title || request!.template_id,
    documentUrl: null,
    documentVersion: null,
    documentId: null,
    workspaceId: null,
    recipientEmail: null,
    consentText: null,
    consentVersion: null,
    signerName: request!.signer_name || null,
  }
}

export function toSignView(input: NonNullable<Awaited<ReturnType<typeof loadSignRequest>>>): SignRequestView {
  return {
    id: input.request.id,
    template_id: input.request.template_id,
    template_title: input.documentTitle || input.meta?.title || input.request.template_id || "Document",
    fields: input.request.document_version_id && input.request.fields_ciphertext
      ? parseFields(decryptSignatureRequestField("fields", input.request.fields_ciphertext))
      : (input.request.fields || {}) as Record<string, string>,
    status: input.request.status,
    expires_at: input.request.expires_at,
    tenant_name: input.tenantName,
    property_name: input.propertyName,
    signed_at: input.request.signed_at || null,
    signer_name: input.signerName || null,
    document_id: input.documentId,
    document_name: input.documentTitle || null,
    document_url: input.documentUrl,
    recipient_email: input.recipientEmail,
    consent_text: input.consentText,
  }
}
