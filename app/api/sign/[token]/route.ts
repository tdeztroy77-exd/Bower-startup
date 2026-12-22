import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { checkRateLimit, clientIdentifier } from "@/lib/api/rate-limit"
import { loadSignRequest, toSignView } from "@/lib/esign/request"
import { appendSignatureCertificate, sha256 } from "@/lib/esign/signature"
import { sendCountersignedCopy } from "@/lib/esign/countersign"
import { renderTemplate } from "@/lib/templates/templates"
import {
  encryptDocumentOriginalFileName,
  encryptSignatureRequestField,
  encryptSignatureEventField,
} from "@/lib/documents/content-crypto"

export async function GET(request: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  const limit = await checkRateLimit("sign-view:" + clientIdentifier(request), 60, 60_000)
  if (!limit.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429 })
  const loaded = await loadSignRequest(token, { recordView: true })
  if (!loaded) return NextResponse.json({ error: "This signing link is not active" }, { status: 404 })
  return NextResponse.json(toSignView(loaded))
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  const limit = await checkRateLimit("sign-submit:" + clientIdentifier(request), 10, 10 * 60_000)
  if (!limit.ok) return NextResponse.json({ error: "Too many attempts. Please try again later." }, { status: 429 })

  const loaded = await loadSignRequest(token)
  if (!loaded) return NextResponse.json({ error: "This signing link is not active" }, { status: 404 })
  if (loaded.request.status === "signed") return NextResponse.json({ error: "This document has already been signed" }, { status: 409 })

  const body = (await request.json().catch(() => ({}))) as { name?: string; email?: string; consent?: boolean }
  const name = (body.name || "").trim()
  const email = (body.email || "").trim().toLowerCase()
  if (name.length < 2 || name.length > 120) return NextResponse.json({ error: "Type your full name to sign" }, { status: 400 })
  if (!body.consent) return NextResponse.json({ error: "You must agree to sign electronically" }, { status: 400 })

  const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown"
  const agent = (request.headers.get("user-agent") || "unknown").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 250)

  try {
    if (loaded.request.document_version_id && loaded.documentVersion && loaded.workspaceId && loaded.documentId) {
      if (!loaded.recipientEmail || email !== loaded.recipientEmail.toLowerCase()) {
        return NextResponse.json({ error: "Use the recipient email address this signing request was sent to" }, { status: 403 })
      }
      if (!loaded.consentText || !loaded.consentVersion) {
        return NextResponse.json({ error: "Workspace electronic-signing consent is not available" }, { status: 409 })
      }
      const version = loaded.documentVersion
      const { data: originalBlob, error: downloadError } = await loaded.service.storage
        .from(version.storage_bucket).download(version.storage_path)
      if (downloadError || !originalBlob) {
        return NextResponse.json({ error: "Could not load the exact saved document revision" }, { status: 500 })
      }
      const original = Buffer.from(await originalBlob.arrayBuffer())
      const originalHash = sha256(original)
      if (originalHash !== version.checksum_sha256 || originalHash !== loaded.request.source_document_hash) {
        return NextResponse.json({ error: "The saved document failed its integrity check. Signing has been stopped." }, { status: 409 })
      }

      const signedAt = new Date().toISOString()
      const signed = await appendSignatureCertificate(original, {
        documentTitle: loaded.documentTitle || "Document",
        signerName: name,
        signerEmail: loaded.recipientEmail,
        signedAt,
        ip,
        userAgent: agent,
        originalHash,
        consentText: loaded.consentText,
      })
      const signedHash = sha256(signed)
      const signedVersionId = randomUUID()
      const signedPath = "workspaces/" + loaded.workspaceId + "/members/" + loaded.request.user_id +
        "/documents/" + loaded.documentId + "/" + signedVersionId + "/file.docx"

      const { error: storageError } = await loaded.service.storage.from("documents")
        .upload(signedPath, signed, {
          cacheControl: "3600",
          upsert: false,
          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        })
      if (storageError) return NextResponse.json({ error: "Could not store the signed document" }, { status: 500 })

      const { data: finalizedVersionId, error: finalizeError } = await loaded.service.rpc("finalize_document_esign", {
        p_request_id: loaded.request.id,
        p_signed_version_id: signedVersionId,
        p_signed_storage_path: signedPath,
        p_signed_file_size: signed.byteLength,
        p_signed_checksum: signedHash,
        p_original_file_name_ciphertext: encryptDocumentOriginalFileName((loaded.documentTitle || "Document") + " - signed.docx"),
        p_signer_name_ciphertext: encryptSignatureRequestField("signer_name", name),
        p_signer_ip_ciphertext: encryptSignatureRequestField("signer_ip", ip),
        p_signer_agent_ciphertext: encryptSignatureRequestField("signer_agent", agent),
        p_event_name_ciphertext: encryptSignatureEventField("name", name),
        p_event_email_ciphertext: encryptSignatureEventField("email", loaded.recipientEmail),
        p_event_ip_ciphertext: encryptSignatureEventField("ip", ip),
        p_event_user_agent_ciphertext: encryptSignatureEventField("user_agent", agent),
        p_signed_at: signedAt,
        p_consent_version: loaded.consentVersion,
      })
      if (finalizeError || !finalizedVersionId) {
        await loaded.service.storage.from("documents").remove([signedPath])
        console.error("[sign] could not atomically finalize signed document", finalizeError?.message)
        return NextResponse.json({ error: "Could not record the signature" }, { status: 500 })
      }

      await loaded.service.from("notifications").insert({
        user_id: loaded.request.user_id,
        type: "esign_signed",
        title: "Document signed",
        message: "A document in your workspace was signed.",
        severity: "success",
        link: "/dashboard/documents/" + loaded.documentId,
        metadata: { request_id: loaded.request.id, document_id: loaded.documentId, signed_version_id: finalizedVersionId },
      })

      // Email the signed copy to both parties. Best effort: a mail failure must
      // never undo a recorded signature.
      let countersignedStatus: "sent" | "failed" | "skipped" = "skipped"
      try {
        countersignedStatus = await sendCountersignedCopy({
          service: loaded.service,
          requestId: loaded.request.id,
          ownerId: loaded.request.user_id,
          workspaceId: loaded.workspaceId,
          documentId: loaded.documentId,
          signedVersionId: finalizedVersionId,
          documentTitle: loaded.documentTitle || "Document",
          signed,
          signerEmail: loaded.recipientEmail,
        })
      } catch (error) {
        console.error("[sign] countersigned copy email failed", error)
      }

      return NextResponse.json({
        countersigned_email_status: countersignedStatus,
        ok: true,
        signed_at: signedAt,
        document_hash: signedHash,
        download: "/api/sign/" + token + "/document",
      })
    }

    // Legacy signing links remain readable and verifiable; no new requests are created from Bower presets.
    const original = await renderTemplate(loaded.request.template_id, loaded.request.fields || {})
    const originalHash = sha256(original)
    const signedAt = new Date().toISOString()
    const signed = await appendSignatureCertificate(original, {
      documentTitle: loaded.meta?.title || loaded.request.template_id,
      signerName: name,
      signerEmail: email || null,
      signedAt,
      ip,
      userAgent: agent,
      originalHash,
    })
    const signedHash = sha256(signed)
    const { error: updateError } = await loaded.service.from("esign_requests")
      .update({
        status: "signed",
        signer_name: name,
        signer_email: email || null,
        signer_ip: ip,
        signer_agent: agent,
        signed_at: signedAt,
        document_hash: signedHash,
        signed_docx: signed.toString("base64"),
      })
      .eq("id", loaded.request.id).in("status", ["sent", "viewed"])
    if (updateError) return NextResponse.json({ error: "Could not record the signature" }, { status: 500 })
    await loaded.service.from("esign_events").insert({
      request_id: loaded.request.id, event: "signed", name, email: email || null, ip, user_agent: agent,
    })
    await loaded.service.from("notifications").insert({
      user_id: loaded.request.user_id,
      type: "esign_signed",
      title: "Document signed",
      message: "A legacy signing request was completed.",
      severity: "success",
      link: "/dashboard/tenants/" + loaded.request.tenant_id,
      metadata: { request_id: loaded.request.id, document_hash: signedHash },
    })
    return NextResponse.json({ ok: true, signed_at: signedAt, document_hash: signedHash, download: "/api/sign/" + token + "/document" })
  } catch (error) {
    console.error("[sign] failed to generate the signed document", error)
    return NextResponse.json({ error: "Could not generate the signed document" }, { status: 500 })
  }
}
