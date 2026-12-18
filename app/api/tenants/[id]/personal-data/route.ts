import {
  dbError,
  errorResponse,
  HttpError,
  successResponse,
  withAuth,
} from "@/lib/api"
import { createServiceClient } from "@/lib/supabase/service"
import type { createClient } from "@/lib/supabase/server"
import { decryptField, encryptField } from "@/lib/crypto/field-encryption"
import { decryptRow, encryptRow } from "@/lib/crypto/pii-columns"

export const runtime = "nodejs"

type TenantRow = {
  id: string
  user_id: string
  company_id: string | null
  tenant_type: string | null
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  preferred_contact_method: string | null
  preferred_language: string | null
}

type PrivateDetails = Record<string, string>

const PRIVATE_FIELDS = [
  "middle_name",
  "legal_name",
  "preferred_name",
  "date_of_birth",
  "nationality",
  "organisation_registration_number",
  "organisation_registration_country",
  "postal_address",
  "city",
  "county",
  "country",
] as const

const BASE_FIELDS = [
  "tenant_type",
  "first_name",
  "last_name",
  "email",
  "phone",
  "preferred_contact_method",
  "preferred_language",
] as const

const CONTACT_TYPES = new Set(["email", "phone", "whatsapp", "other"])

function clean(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length ? trimmed : null
}

function decryptNullable(value: string | null, context: string): string | null {
  return value ? decryptField(value, { context }) : null
}

async function readJsonObject(request: Request, allowed: ReadonlySet<string>, maxBytes = 16_384): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) throw new HttpError("Content-Type must be application/json", 415)
  const raw = await request.text()
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new HttpError("Request body is too large", 413)
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { throw new HttpError("Invalid JSON request body", 400) }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new HttpError("Invalid request body", 400)
  const body = parsed as Record<string, unknown>
  if (Object.keys(body).some((key) => !allowed.has(key))) throw new HttpError("Request contains unsupported fields", 400)
  for (const value of Object.values(body)) if (value !== null && typeof value !== "string") throw new HttpError("Request fields must be text or null", 400)
  return body
}

async function loadTenantAccess(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tenantId: string,
) {
  const { data: rawTenant, error } = await supabase
    .from("tenants")
    .select("id,user_id,company_id,tenant_type,first_name,last_name,email,phone,preferred_contact_method,preferred_language")
    .eq("id", tenantId)
    .maybeSingle()

  if (error) throw new HttpError("Could not load tenant identity", 500)
  if (!rawTenant) throw new HttpError("Tenant not found", 404)
  const tenant = decryptRow("tenants", rawTenant as unknown as Record<string, any>) as unknown as TenantRow

  const { data: canManage, error: permissionError } = await supabase.rpc(
    "can_manage_tenant_identity",
    { p_tenant_id: tenantId },
  )
  if (permissionError) throw new HttpError("Could not verify tenant permissions", 500)

  return { tenant: tenant as TenantRow, canManage: canManage === true }
}

async function loadPrivatePayload(
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  tenantId: string,
): Promise<PrivateDetails> {
  const { data, error } = await service
    .from("tenant_private_details")
    .select("payload_ciphertext")
    .eq("tenant_id", tenantId)
    .maybeSingle()

  if (error) throw new HttpError("Private tenant details are not available. Confirm the privacy migration is installed.", 503)
  if (!data?.payload_ciphertext) return {}

  const plaintext = decryptField(data.payload_ciphertext, {
    context: "tenant_private_details.payload_ciphertext",
  })
  if (!plaintext) return {}
  try {
    const parsed: unknown = JSON.parse(plaintext)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("invalid private details payload")
    }
    return parsed as PrivateDetails
  } catch {
    throw new HttpError("Stored tenant details could not be decrypted safely", 500)
  }
}

async function loadContactRows(
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  tenantId: string,
) {
  const [contactsResult, emergencyResult] = await Promise.all([
    service.from("tenant_contacts")
      .select("id,contact_type,contact_value,label,is_primary,is_verified")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: true }),
    service.from("tenant_emergency_contacts")
      .select("id,full_name,relationship,phone,email,is_primary,ended_at,created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false }),
  ])

  if (contactsResult.error || emergencyResult.error) {
    throw new HttpError("Could not load tenant contact records", 500)
  }

  const contacts = (contactsResult.data || []).map((row) => ({
    ...row,
    contact_value: decryptField(row.contact_value, { context: "tenant_contacts.contact_value" }),
  }))
  const emergencyContacts = (emergencyResult.data || []).map((row) => ({
    ...row,
    full_name: decryptField(row.full_name, { context: "tenant_emergency_contacts.full_name" }),
    phone: decryptNullable(row.phone, "tenant_emergency_contacts.phone"),
    email: decryptNullable(row.email, "tenant_emergency_contacts.email"),
  }))

  return { contacts, emergencyContacts }
}

async function loadIdentifierRows(
  service: NonNullable<ReturnType<typeof createServiceClient>>,
  tenantId: string,
) {
  const { data, error } = await service
    .from("tenant_identifiers")
    .select("id,identifier_type,identifier_last4,encrypted_value,verification_status,verified_at,created_at")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true })

  if (error) throw new HttpError("Could not load tenant identifiers", 500)
  return (data || []).map((row) => ({
    id: row.id,
    identifier_type: row.identifier_type,
    identifier_last4: row.identifier_last4,
    value: decryptNullable(row.encrypted_value, "tenant_identifiers.encrypted_value"),
    verification_status: row.verification_status,
    verified_at: row.verified_at,
    created_at: row.created_at,
  }))
}

export const GET = withAuth(async (_request, { supabase }, params) => {
  const { tenant, canManage } = await loadTenantAccess(supabase, params.id)
  const base = {
    id: tenant.id,
    company_id: tenant.company_id,
    tenant_type: tenant.tenant_type,
    first_name: tenant.first_name,
    last_name: tenant.last_name,
    email: tenant.email,
    phone: tenant.phone,
    preferred_contact_method: tenant.preferred_contact_method,
    preferred_language: tenant.preferred_language,
  }

  if (!canManage) {
    return successResponse({
      tenant: base,
      canManage: false,
      privateDetails: null,
      contacts: [],
      emergencyContacts: [],
      identifiers: [],
    })
  }

  const service = createServiceClient()
  if (!service) throw new HttpError("Private tenant data service is not configured", 503)

  const [privateDetails, contactRows, identifiers] = await Promise.all([
    loadPrivatePayload(service, params.id),
    loadContactRows(service, params.id),
    loadIdentifierRows(service, params.id),
  ])

  return successResponse({
    tenant: base,
    canManage: true,
    privateDetails,
    ...contactRows,
    identifiers,
  })
})

export const PUT = withAuth(async (request, { supabase }, params) => {
  const body = await readJsonObject(request, new Set([...BASE_FIELDS, ...PRIVATE_FIELDS]))
  const { tenant, canManage } = await loadTenantAccess(supabase, params.id)
  if (!canManage) return errorResponse("You do not have permission to update this tenant identity", 403)

  const service = createServiceClient()
  if (!service) throw new HttpError("Private tenant data service is not configured", 503)

  const tenantUpdate: Record<string, string | null> = {}
  for (const field of BASE_FIELDS) {
    if (field in body) tenantUpdate[field] = clean(body[field])
  }

  const currentPrivate = await loadPrivatePayload(service, params.id)
  const nextPrivate: PrivateDetails = { ...currentPrivate }
  for (const field of PRIVATE_FIELDS) {
    if (field in body) {
      const value = clean(body[field])
      if (value === null) delete nextPrivate[field]
      else nextPrivate[field] = value
    }
  }

  const nextType = tenantUpdate.tenant_type || tenant.tenant_type || "individual"
  if (nextType !== "individual" && nextType !== "organisation") throw new HttpError("Invalid tenant type", 400)
  if (tenantUpdate.email && (tenantUpdate.email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(tenantUpdate.email))) throw new HttpError("Tenant email is invalid", 400)
  if (tenantUpdate.phone && tenantUpdate.phone.length > 40) throw new HttpError("Tenant phone is invalid", 400)
  const displayName = nextType === "organisation"
    ? nextPrivate.legal_name
    : [tenantUpdate.first_name ?? tenant.first_name, nextPrivate.middle_name, tenantUpdate.last_name ?? tenant.last_name]
        .filter((part): part is string => Boolean(part))
        .join(" ")
        .trim()

  if (!displayName) throw new HttpError("Tenant name cannot be empty", 400)
  tenantUpdate.tenant_type = nextType
  tenantUpdate.first_name = nextType === "organisation" ? null : (tenantUpdate.first_name ?? tenant.first_name)
  tenantUpdate.last_name = nextType === "organisation" ? null : (tenantUpdate.last_name ?? tenant.last_name)
  tenantUpdate["full_name"] = displayName

  const payloadCiphertext = encryptField(JSON.stringify(nextPrivate), {
    context: "tenant_private_details.payload_ciphertext",
  })
  if (!payloadCiphertext) throw new HttpError("Could not protect tenant details", 500)

  const encryptedBase = encryptRow("tenants", {
    tenant_type: nextType,
    first_name: tenantUpdate.first_name,
    last_name: tenantUpdate.last_name,
    full_name: displayName,
    email: tenantUpdate.email === undefined ? tenant.email : tenantUpdate.email,
    phone: tenantUpdate.phone === undefined ? tenant.phone : tenantUpdate.phone,
  }) as Record<string, string | null>
  const { error: profileError } = await supabase.rpc("update_tenant_identity_profile", {
    p_tenant_id: params.id,
    p_tenant_type: encryptedBase.tenant_type,
    p_first_name: encryptedBase.first_name,
    p_last_name: encryptedBase.last_name,
    p_full_name: encryptedBase.full_name,
    p_email: encryptedBase.email,
    p_phone: encryptedBase.phone,
    p_email_blind_index: encryptedBase.email_blind_index,
    p_phone_blind_index: encryptedBase.phone_blind_index,
    p_private_payload_ciphertext: payloadCiphertext,
  })
  if (profileError) {
    if (profileError.code === "42501") return errorResponse("You do not have permission to update this tenant identity", 403)
    return dbError("tenants/personal-data atomic identity update", profileError, 400)
  }
  return successResponse({ success: true })
})

export const POST = withAuth(async (request, { supabase, userId }, params) => {
  const body = await readJsonObject(request, new Set(["kind", "contact_type", "contact_value", "label", "full_name", "relationship", "phone", "email"]))
  const { tenant, canManage } = await loadTenantAccess(supabase, params.id)
  if (!canManage) return errorResponse("You do not have permission to update tenant contacts", 403)

  const service = createServiceClient()
  if (!service) throw new HttpError("Private tenant data service is not configured", 503)

  if (body.kind === "contact") {
    const contactType = clean(body.contact_type)
    const contactValue = clean(body.contact_value)
    if (!contactType || !CONTACT_TYPES.has(contactType) || !contactValue) {
      throw new HttpError("Choose a valid contact type and enter a contact value", 400)
    }

    const { data, error } = await service.from("tenant_contacts").insert({
      user_id: tenant.user_id || userId,
      company_id: tenant.company_id,
      tenant_id: params.id,
      contact_type: contactType,
      contact_value: encryptField(contactValue, { context: "tenant_contacts.contact_value" }),
      label: clean(body.label),
    }).select("id").single()

    if (error) return dbError("tenants/personal-data contact insert", error, 400)
    return successResponse({ success: true, id: data.id }, 201)
  }

  if (body.kind === "emergency") {
    const fullName = clean(body.full_name)
    if (!fullName) throw new HttpError("Enter the emergency contact's name", 400)

    const { data, error } = await service.from("tenant_emergency_contacts").insert({
      user_id: tenant.user_id || userId,
      company_id: tenant.company_id,
      tenant_id: params.id,
      full_name: encryptField(fullName, { context: "tenant_emergency_contacts.full_name" }),
      relationship: clean(body.relationship),
      phone: encryptField(clean(body.phone), { context: "tenant_emergency_contacts.phone" }),
      email: encryptField(clean(body.email), { context: "tenant_emergency_contacts.email" }),
      is_primary: false,
    }).select("id").single()

    if (error) return dbError("tenants/personal-data emergency contact insert", error, 400)

    const { count, error: countError } = await service.from("tenant_emergency_contacts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", params.id)
      .is("ended_at", null)
    if (countError) return dbError("tenants/personal-data emergency contact count", countError, 500)
    if (count === 1) {
      const { error: primaryError } = await service.rpc("set_tenant_emergency_contact_primary", { p_contact_id: data.id })
      if (primaryError) return dbError("tenants/personal-data initial emergency contact", primaryError, 500)
    }
    return successResponse({ success: true, id: data.id }, 201)
  }

  throw new HttpError("Unsupported tenant contact type", 400)
})

export const PATCH = withAuth(async (request, { supabase }, params) => {
  const body = await readJsonObject(request, new Set(["kind", "id", "full_name", "relationship", "phone", "email"]))
  const { canManage } = await loadTenantAccess(supabase, params.id)
  if (!canManage) return errorResponse("You do not have permission to update tenant contacts", 403)

  const service = createServiceClient()
  if (!service) throw new HttpError("Private tenant data service is not configured", 503)

  if (body.kind === "contact-primary" || body.kind === "emergency-primary" || body.kind === "emergency-end") {
    const contactId = clean(body.id)
    if (!contactId) throw new HttpError("Contact reference is required", 400)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contactId)) {
      throw new HttpError("Invalid contact reference", 400)
    }
    const table = body.kind === "contact-primary" ? "tenant_contacts" : "tenant_emergency_contacts"
    const { data: ownedContact, error: ownershipError } = await service.from(table)
      .select("id").eq("id", contactId).eq("tenant_id", params.id).maybeSingle()
    if (ownershipError) return dbError("tenants/personal-data contact ownership", ownershipError, 503)
    if (!ownedContact) return errorResponse("Contact not found for this tenant", 404)

    const rpcName = body.kind === "contact-primary"
      ? "set_tenant_contact_primary"
      : body.kind === "emergency-primary"
        ? "set_tenant_emergency_contact_primary"
        : "end_tenant_emergency_contact"
    const { error } = await service.rpc(rpcName, { p_contact_id: contactId })
    if (error) return dbError("tenants/personal-data contact action", error, 400)
    return successResponse({ success: true })
  }

  if (body.kind === "emergency") {
    const contactId = clean(body.id)
    const fullName = clean(body.full_name)
    if (!contactId || !fullName) throw new HttpError("Emergency contact and name are required", 400)

    const { data: updated, error } = await service.from("tenant_emergency_contacts").update({
      full_name: encryptField(fullName, { context: "tenant_emergency_contacts.full_name" }),
      relationship: clean(body.relationship),
      phone: encryptField(clean(body.phone), { context: "tenant_emergency_contacts.phone" }),
      email: encryptField(clean(body.email), { context: "tenant_emergency_contacts.email" }),
      updated_at: new Date().toISOString(),
    }).eq("id", contactId).eq("tenant_id", params.id).is("ended_at", null).select("id").maybeSingle()

    if (error) return dbError("tenants/personal-data emergency contact update", error, 400)
    if (!updated) return errorResponse("Active emergency contact not found", 404)
    return successResponse({ success: true })
  }

  throw new HttpError("Unsupported tenant contact action", 400)
})

export const DELETE = withAuth(async (request, { supabase }, params) => {
  const body = await readJsonObject(request, new Set(["kind", "id"]), 2048)
  const { canManage } = await loadTenantAccess(supabase, params.id)
  if (!canManage) return errorResponse("You do not have permission to remove tenant contacts", 403)
  if (body.kind !== "contact") throw new HttpError("Only alternate contact channels can be removed", 400)

  const contactId = clean(body.id)
  if (!contactId) throw new HttpError("Contact reference is required", 400)
  const service = createServiceClient()
  if (!service) throw new HttpError("Private tenant data service is not configured", 503)

  const { error } = await service.from("tenant_contacts")
    .delete()
    .eq("id", contactId)
    .eq("tenant_id", params.id)

  if (error) return dbError("tenants/personal-data contact delete", error, 400)
  return successResponse({ success: true })
})
