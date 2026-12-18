import { errorResponse, HttpError, successResponse, withAuth } from "@/lib/api"
import { createServiceClient } from "@/lib/supabase/service"
import { decryptField } from "@/lib/crypto/field-encryption"
import { decryptRow } from "@/lib/crypto/pii-columns"

export const runtime = "nodejs"

export const GET = withAuth(async (_request, { supabase }) => {
  const [contactsResult, tenantsResult] = await Promise.all([
    supabase.from("contacts").select("id,name,role,email,phone,company"),
    supabase.from("tenants").select("id,full_name,first_name,last_name,email,phone"),
  ])

  if (contactsResult.error) return errorResponse("Could not load saved contacts", 500)
  if (tenantsResult.error) return errorResponse("Could not load tenant contacts", 500)

  const tenants = ((tenantsResult.data || []) as unknown as Array<Record<string, any>>).map((row) => decryptRow("tenants", row)) as Array<{
    id: string
    full_name: string | null
    first_name: string | null
    last_name: string | null
    email: string | null
    phone: string | null
  }>
  const permissionChecks = await Promise.all(tenants.map(async (tenant) => {
    const { data, error } = await supabase.rpc("can_manage_tenant_identity", { p_tenant_id: tenant.id })
    return { tenantId: tenant.id, allowed: !error && data === true }
  }))
  const manageableTenantIds = permissionChecks.filter((item) => item.allowed).map((item) => item.tenantId)

  let emergencyContacts: Array<{
    id: string
    tenant_id: string
    full_name: string
    phone: string | null
    email: string | null
  }> = []

  if (manageableTenantIds.length > 0) {
    const service = createServiceClient()
    if (!service) throw new HttpError("Private contact service is not configured", 503)

    const { data, error } = await service.from("tenant_emergency_contacts")
      .select("id,tenant_id,full_name,phone,email")
      .in("tenant_id", manageableTenantIds)
      .is("ended_at", null)
      .order("created_at", { ascending: false })

    if (error) return errorResponse("Could not load tenant emergency contacts", 500)
    emergencyContacts = (data || []).map((contact) => ({
      ...contact,
      full_name: decryptField(contact.full_name, { context: "tenant_emergency_contacts.full_name" }),
      phone: contact.phone ? decryptField(contact.phone, { context: "tenant_emergency_contacts.phone" }) : null,
      email: contact.email ? decryptField(contact.email, { context: "tenant_emergency_contacts.email" }) : null,
    }))
  }

  return successResponse({
    savedContacts: contactsResult.data || [],
    tenants: tenants.filter((tenant) => manageableTenantIds.includes(tenant.id)),
    emergencyContacts,
  })
})
