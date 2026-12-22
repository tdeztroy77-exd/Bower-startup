import { NextRequest, NextResponse } from "next/server"
import { loadSignRequest } from "@/lib/esign/request"
import { sha256 } from "@/lib/esign/signature"
import { checkRateLimit, clientIdentifier } from "@/lib/api/rate-limit"

export async function GET(request: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  const limit = await checkRateLimit("sign-doc:" + clientIdentifier(request), 20, 60_000)
  if (!limit.ok) return NextResponse.json({ error: "Too many requests" }, { status: 429 })
  const loaded = await loadSignRequest(token)
  if (!loaded) return NextResponse.json({ error: "This signing link is not active" }, { status: 404 })
  if (loaded.request.status !== "signed") return NextResponse.json({ error: "This document has not been signed yet" }, { status: 409 })

  if (loaded.request.signed_document_version_id && loaded.request.workspace_id) {
    const { data: version, error } = await loaded.service.from("document_versions")
      .select("storage_path, mime_type, checksum_sha256")
      .eq("id", loaded.request.signed_document_version_id)
      .eq("workspace_id", loaded.request.workspace_id).maybeSingle()
    if (error || !version?.storage_path) return NextResponse.json({ error: "Signed document not found" }, { status: 404 })
    const { data: blob, error: downloadError } = await loaded.service.storage.from("documents").download(version.storage_path)
    if (downloadError || !blob) return NextResponse.json({ error: "Signed document could not be loaded" }, { status: 500 })
    const bytes = Buffer.from(await blob.arrayBuffer())
    if (sha256(bytes) !== version.checksum_sha256) return NextResponse.json({ error: "Signed document failed its integrity check" }, { status: 409 })
    const filename = (loaded.documentTitle || "document").replace(/[^a-zA-Z0-9._-]+/g, "_")
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "content-type": version.mime_type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": "attachment; filename=\"" + filename + "-signed.docx\"",
        "cache-control": "no-store",
      },
    })
  }

  const { data } = await loaded.service.from("esign_requests").select("signed_docx")
    .eq("id", loaded.request.id).maybeSingle()
  if (!data?.signed_docx) return NextResponse.json({ error: "Signed document not found" }, { status: 404 })
  const bytes = Buffer.from(data.signed_docx, "base64")
  const filename = (loaded.request.template_id || "document").replace(/[^a-zA-Z0-9._-]+/g, "_")
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": "attachment; filename=\"" + filename + "-signed.docx\"",
      "cache-control": "no-store",
    },
  })
}
