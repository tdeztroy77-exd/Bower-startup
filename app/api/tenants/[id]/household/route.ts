import { withAuth, successResponse, HttpError, dbError } from "@/lib/api"
import { decryptRow } from "@/lib/crypto/pii-columns"

export const GET = withAuth(async (_req, { supabase }, params) => {
  const { data: tenant, error: tenantError } = await supabase
    .from("tenants")
    .select("id")
    .eq("id", params.id)
    .maybeSingle()
  if (tenantError || !tenant) throw new HttpError("Tenant not found", 404)

  const [primaryResult, memberResult] = await Promise.all([
    supabase
      .from("tenant_households")
      .select("id, household_name, status, properties(name)")
      .eq("primary_tenant_id", params.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("household_members")
      .select("id, household_id, role, occupancy_status, tenant_households(id, household_name, status, property_id, primary_tenant_id, properties(name))")
      .eq("tenant_id", params.id)
      .order("created_at", { ascending: false }),
  ])
  if (primaryResult.error) return dbError("tenant primary households", primaryResult.error, 500)
  if (memberResult.error) return dbError("tenant household memberships", memberResult.error, 500)

  const households = (primaryResult.data || []).map((row: any) => decryptRow("tenant_households", row))
  const memberships = (memberResult.data || []).map((row: any) => ({
    ...row,
    tenant_households: row.tenant_households ? decryptRow("tenant_households", row.tenant_households) : null,
  }))
  return successResponse({ households, memberships })
})
