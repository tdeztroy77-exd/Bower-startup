import { createHash, randomBytes } from "node:crypto"
import { FieldEncryptionError, decryptField, encryptField } from "@/lib/crypto/field-encryption"
import { dbError, errorResponse, successResponse, withAuth } from "@/lib/api"
import type { NextRequest } from "next/server"

export const runtime = "nodejs"

const APP_URL = "https://v0-bower-startup.vercel.app"
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const CURRENCY_PATTERN = /^[A-Z]{3}$/
const TOP_LEVEL_FIELDS = new Set([
  "rent_amount", "deposit_amount", "other_fees", "currency",
  "lease_start_date", "lease_end_date", "expires_at", "terms",
])
const TERM_FIELDS = new Set(["summary", "special_conditions", "payment_instructions", "additional_terms"])

type OfferRow = {
  id: string
  version: number
  status: string
  rent_amount: number
  deposit_amount: number
  other_fees: Array<{ label: string; amount: number }>
  currency: string
  lease_start_date: string
  lease_end_date: string | null
  terms_ciphertext: string | null
  issued_at: string | null
  expires_at: string | null
  accepted_at: string | null
  declined_at: string | null
  supersedes_offer_id: string | null
  created_at: string
}

function isRealDate(value: string) {
  if (!DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function cleanFees(value: unknown) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 10) return null
  const output: Array<{ label: string; amount: number }> = []
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null
    const fee = item as Record<string, unknown>
    if (Object.keys(fee).some((key) => !["label", "amount"].includes(key))) return null
    if (typeof fee.label !== "string" || typeof fee.amount !== "number" ||
        !Number.isFinite(fee.amount) || fee.amount < 0 || fee.amount > 1_000_000_000 || Math.abs(fee.amount * 100 - Math.round(fee.amount * 100)) > 1e-8) return null
    const label = fee.label.trim()
    if (!label || label.length > 100) return null
    output.push({ label, amount: fee.amount })
  }
  return output
}

function cleanTerms(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const input = value as Record<string, unknown>
  if (Object.keys(input).some((key) => !TERM_FIELDS.has(key))) return null
  const output: Record<string, string> = {}
  for (const [key, raw] of Object.entries(input)) {
    if (typeof raw !== "string") return null
    const cleaned = raw.trim()
    if (cleaned.length > 4000) return null
    if (cleaned) output[key] = cleaned
  }
  if (!output.summary) return null
  return output
}

async function hasPermission(supabase: any, applicationId: string, permission: string) {
  const { data, error } = await supabase.rpc("application_has_permission", {
    p_application_id: applicationId,
    p_permission: permission,
  })
  return { allowed: data === true, error }
}

export const GET = withAuth(async (_request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  const [financial, manage] = await Promise.all([
    hasPermission(supabase, params.id, "view_financial_terms"),
    hasPermission(supabase, params.id, "manage_offers"),
  ])
  if (financial.error || manage.error) return errorResponse("Offer permissions could not be verified", 503)
  if (!financial.allowed && !manage.allowed) return errorResponse("You do not have permission to view offers.", 403)

  if (!financial.allowed) {
    const { data, error } = await supabase.rpc("list_application_offer_metadata", { p_application_id: params.id })
    if (error) return dbError("applications/offers-metadata", error, 503)
    const response = successResponse({ data: data ?? [], financial_terms_visible: false })
    response.headers.set("Cache-Control", "no-store, max-age=0")
    return response
  }

  const { data, error } = await supabase
    .from("application_offers")
    .select("id, version, status, rent_amount, deposit_amount, other_fees, currency, lease_start_date, lease_end_date, terms_ciphertext, issued_at, expires_at, accepted_at, declined_at, supersedes_offer_id, created_at")
    .eq("application_id", params.id)
    .order("version", { ascending: false })
  if (error) return dbError("applications/offers", error, 503)

  try {
    const offers = (data ?? []).map((offer: OfferRow) => ({
      ...offer,
      terms: offer.terms_ciphertext
        ? JSON.parse(decryptField(offer.terms_ciphertext, { context: "application_offers.terms_ciphertext" }))
        : null,
      terms_ciphertext: undefined,
    }))
    const response = successResponse({ data: offers, financial_terms_visible: true })
    response.headers.set("Cache-Control", "no-store, max-age=0")
    return response
  } catch {
    return errorResponse("Offer terms could not be decrypted. Check the encryption key configuration.", 503)
  }
})

export const POST = withAuth(async (request: NextRequest, { supabase }, params) => {
  if (!UUID_PATTERN.test(params.id)) return errorResponse("Invalid application id", 400)
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return errorResponse("Content-Type must be application/json", 415)
  }
  const rawBody = await request.text()
  if (Buffer.byteLength(rawBody, "utf8") > 24_576) return errorResponse("Request body is too large", 413)

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return errorResponse("Invalid request body", 400)
    body = parsed as Record<string, unknown>
  } catch {
    return errorResponse("Invalid JSON request body", 400)
  }
  if (Object.keys(body).some((key) => !TOP_LEVEL_FIELDS.has(key))) {
    return errorResponse("Request contains unsupported fields", 400)
  }

  const permission = await hasPermission(supabase, params.id, "manage_offers")
  if (permission.error) return errorResponse("Offer permissions could not be verified", 503)
  if (!permission.allowed) return errorResponse("You do not have permission to issue offers.", 403)

  if (typeof body.rent_amount !== "number" || !Number.isFinite(body.rent_amount) ||
      body.rent_amount <= 0 || body.rent_amount > 1_000_000_000 || Math.abs(body.rent_amount * 100 - Math.round(body.rent_amount * 100)) > 1e-8) {
    return errorResponse("Rent amount must be a positive number.", 400)
  }
  const depositAmount = body.deposit_amount === undefined ? 0 : body.deposit_amount
  if (typeof depositAmount !== "number" || !Number.isFinite(depositAmount) ||
      depositAmount < 0 || depositAmount > 1_000_000_000 || Math.abs(depositAmount * 100 - Math.round(depositAmount * 100)) > 1e-8) {
    return errorResponse("Deposit amount is invalid.", 400)
  }
  const currency = body.currency === undefined ? "KES" : body.currency
  if (typeof currency !== "string" || !CURRENCY_PATTERN.test(currency)) {
    return errorResponse("Currency must be a three-letter ISO code.", 400)
  }
  const fees = cleanFees(body.other_fees)
  if (!fees) return errorResponse("Additional fees are invalid.", 400)

  if (typeof body.lease_start_date !== "string" || !isRealDate(body.lease_start_date)) {
    return errorResponse("A valid lease start date is required.", 400)
  }
  let leaseEndDate: string | null = null
  if (body.lease_end_date !== undefined && body.lease_end_date !== null) {
    if (typeof body.lease_end_date !== "string" || !isRealDate(body.lease_end_date) ||
        body.lease_end_date <= body.lease_start_date) {
      return errorResponse("Lease end date must be on or after the start date.", 400)
    }
    leaseEndDate = body.lease_end_date
  }
  if (typeof body.expires_at !== "string" || !Number.isFinite(Date.parse(body.expires_at))) {
    return errorResponse("A valid offer expiry is required.", 400)
  }
  const expiresAt = new Date(body.expires_at)
  if (expiresAt.getTime() < Date.now() + 60 * 60 * 1000 ||
      expiresAt.getTime() > Date.now() + 30 * 24 * 60 * 60 * 1000) {
    return errorResponse("Offer expiry must be between one hour and 30 days from now.", 400)
  }

  const terms = cleanTerms(body.terms)
  if (!terms) return errorResponse("Offer summary and terms are required.", 400)

  let termsCiphertext: string
  try {
    termsCiphertext = encryptField(JSON.stringify(terms), {
      context: "application_offers.terms_ciphertext",
    }) as string
  } catch (error) {
    if (error instanceof FieldEncryptionError) return errorResponse("Secure offer storage is not configured. No offer was issued.", 503)
    return errorResponse("Offer terms could not be secured. No offer was issued.", 503)
  }

  const rawToken = randomBytes(32).toString("base64url")
  const tokenHash = createHash("sha256").update(rawToken).digest("hex")
  const { data, error } = await supabase.rpc("create_and_issue_application_offer", {
    p_application_id: params.id,
    p_rent_amount: body.rent_amount,
    p_deposit_amount: depositAmount,
    p_other_fees: fees,
    p_currency: currency,
    p_lease_start_date: body.lease_start_date,
    p_lease_end_date: leaseEndDate,
    p_terms_ciphertext: termsCiphertext,
    p_expires_at: expiresAt.toISOString(),
    p_token_hash: tokenHash,
  })
  if (error) {
    if (error.code === "42501") return errorResponse("You do not have permission to issue this offer.", 403)
    if (error.code === "23503") return errorResponse("Application or property unit not found.", 404)
    if (error.code === "23514" || error.code === "22023") return errorResponse("Offer terms, dates or unit availability are invalid.", 409)
    if (error.code === "23505") return errorResponse("This unit already has an active reservation.", 409)
    return dbError("applications/issue-offer", error, 500)
  }

  const responseUrl = new URL("/offer/respond", APP_URL)
  responseUrl.hash = rawToken
  const response = successResponse({
    ...data,
    response_url: responseUrl.toString(),
    token_expires_at: expiresAt.toISOString(),
    token_shown_once: true,
  }, 201)
  response.headers.set("Cache-Control", "no-store, max-age=0")
  return response
})
