import { decryptRow } from "@/lib/crypto/pii-columns"

export function mapHouseholdMember(source: Record<string, any>) {
  const { tenants, ...memberSource } = source
  const member = decryptRow("household_members", memberSource)
  const linkedTenant = tenants && typeof tenants === "object"
    ? decryptRow("tenants", tenants)
    : null

  return {
    ...member,
    full_name: linkedTenant?.full_name ?? member.full_name,
    email: linkedTenant?.email ?? member.email,
    phone: linkedTenant?.phone ?? member.phone,
    tenant: linkedTenant,
  }
}

export function mapHousehold(source: Record<string, any>) {
  const { properties, ...householdSource } = source
  delete householdSource.household_members
  const household = decryptRow("tenant_households", householdSource)
  return {
    ...household,
    properties: properties ?? null,
  }
}

export async function canManageHousehold(supabase: any, householdId: string) {
  const { data, error } = await supabase.rpc("can_manage_tenant_household", {
    target_household_id: householdId,
  })
  return { allowed: Boolean(data), error }
}

export async function canManageProperty(supabase: any, propertyId: string) {
  const { data, error } = await supabase.rpc("can_manage_tenant_property", {
    target_property_id: propertyId,
  })
  return { allowed: Boolean(data), error }
}
