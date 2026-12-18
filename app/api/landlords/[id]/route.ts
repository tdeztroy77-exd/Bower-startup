import { dbError, errorResponse, isMissingTableError, successResponse, withAuth } from "@/lib/api"
import { decryptRow } from "@/lib/crypto/pii-columns"

export const runtime = "nodejs"

type RouteParams = { id: string }

function first<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value
}

export const GET = withAuth(async (request, { supabase }, params: RouteParams) => {
  const source = new URL(request.url).searchParams.get("source")
  if (source !== "property" && source !== "company") {
    return errorResponse("A valid landlord record source is required", 400)
  }

  if (source === "property") {
    // The directory row is a legal-owner relationship. Resolve its contact,
    // then load every owner relationship for that same party identity.
    const { data: selectedRole, error: selectedRoleError } = await supabase
      .from("property_party_roles")
      .select("id, contact_id")
      .eq("id", params.id)
      .eq("role", "owner")
      .maybeSingle()

    if (selectedRoleError) return dbError("app/api/landlords/[id]:resolve_owner", selectedRoleError)
    if (!selectedRole) return errorResponse("Landlord relationship not found", 404)

    const [contactResult, rolesResult] = await Promise.all([
      supabase
        .from("contacts")
        .select("id, name, role, email, phone, company, party_type, linked_user_id")
        .eq("id", selectedRole.contact_id)
        .maybeSingle(),
      supabase
        .from("property_party_roles")
        .select("id, property_id, role, ownership_percentage, is_primary, created_at")
        .eq("contact_id", selectedRole.contact_id)
        .eq("role", "owner")
        .order("created_at", { ascending: true }),
    ])

    if (contactResult.error) return dbError("app/api/landlords/[id]:contact", contactResult.error)
    if (rolesResult.error) return dbError("app/api/landlords/[id]:ownership", rolesResult.error)
    if (!contactResult.data) return errorResponse("Owner contact not found", 404)

    const propertyIds = [...new Set((rolesResult.data ?? []).map((item: { property_id: string }) => item.property_id))]
    const [propertiesResult, tasksResult, maintenanceResult, tenantsCount, paymentsCount, expensesCount, documentsCount, portfolioLinksResult] = await Promise.all([
      propertyIds.length
        ? supabase
            .from("properties")
            .select("id, name, address, city, county, type, status, ownership_status, property_units(id, unit_code, status), property_management_arrangements(id, company_id, unit_id, agreement_reference, service_scope, fee_model, fee_percentage, fixed_fee_amount, per_unit_fee_amount, currency, billing_frequency, status, effective_from, effective_to, agreement_document_id, company:companies(id, name))")
            .in("id", propertyIds)
        : Promise.resolve({ data: [], error: null }),
      propertyIds.length
        ? supabase
            .from("company_tasks")
            .select("id, title, status, priority, due_at, property_id")
            .in("property_id", propertyIds)
            .order("due_at", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      propertyIds.length
        ? supabase
            .from("maintenance_requests")
            .select("id, title, category, status, priority, property_id, unit_id, responsibility")
            .in("property_id", propertyIds)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      propertyIds.length ? supabase.from("tenants").select("id", { count: "exact", head: true }).in("property_id", propertyIds) : Promise.resolve({ count: 0, error: null }),
      propertyIds.length ? supabase.from("rent_payments").select("id", { count: "exact", head: true }).in("property_id", propertyIds) : Promise.resolve({ count: 0, error: null }),
      propertyIds.length ? supabase.from("expenses").select("id", { count: "exact", head: true }).in("property_id", propertyIds) : Promise.resolve({ count: 0, error: null }),
      propertyIds.length ? supabase.from("documents").select("id", { count: "exact", head: true }).in("property_id", propertyIds) : Promise.resolve({ count: 0, error: null }),
      propertyIds.length
        ? supabase.from("property_portfolio_properties")
            .select("id, portfolio_id, property_id, portfolio:property_portfolios(id, name, company_id, status)")
            .in("property_id", propertyIds)
        : Promise.resolve({ data: [], error: null }),
    ])

    if (propertiesResult.error) return dbError("app/api/landlords/[id]:properties", propertiesResult.error)
    if (tasksResult.error) return dbError("app/api/landlords/[id]:tasks", tasksResult.error)
    if (maintenanceResult.error) return dbError("app/api/landlords/[id]:maintenance", maintenanceResult.error)
    if (tenantsCount.error) return dbError("app/api/landlords/[id]:tenant_count", tenantsCount.error)
    if (paymentsCount.error) return dbError("app/api/landlords/[id]:payment_count", paymentsCount.error)
    if (expensesCount.error) return dbError("app/api/landlords/[id]:expense_count", expensesCount.error)
    if (documentsCount.error) return dbError("app/api/landlords/[id]:document_count", documentsCount.error)
    if (portfolioLinksResult.error && !isMissingTableError(portfolioLinksResult.error)) return dbError("app/api/landlords/[id]:portfolios", portfolioLinksResult.error)

    const propertyById = new Map((propertiesResult.data ?? []).map((property: any) => [property.id, property]))
    const ownershipRelationships = (rolesResult.data ?? []).map((role: any) => ({
      ...role,
      property: propertyById.get(role.property_id) ?? null,
    }))

    return successResponse({
      source,
      owner: contactResult.data,
      ownershipRelationships,
      properties: propertiesResult.data ?? [],
      tasks: tasksResult.data ?? [],
      maintenance: (maintenanceResult.data ?? []).map((row: Record<string, unknown>) => decryptRow("maintenance_requests", row as Record<string, unknown>)),
      portfolios: (portfolioLinksResult.data ?? []).map((link: any) => ({ ...first(link.portfolio as any), property_id: link.property_id })).filter((portfolio: any) => portfolio.id),
      relatedCounts: {
        tenants: tenantsCount.count ?? 0,
        rentPayments: paymentsCount.count ?? 0,
        expenses: expensesCount.count ?? 0,
        documents: documentsCount.count ?? 0,
      },
    })
  }

  const { data: landlord, error: landlordError } = await supabase
    .from("managed_landlords")
    .select("id, company_id, user_id, name, slug, status, contact_email, contact_phone, manager, contact_role, contact_id, lead_member_id, contact:contacts(id, name, email, phone, party_type, linked_user_id), properties:managed_landlord_properties(id, property_id, ownership_percentage, property:properties(id, name, address, city, county, type, status, ownership_status, property_units(id, unit_code, status), property_management_arrangements(id, company_id, unit_id, agreement_reference, service_scope, fee_model, fee_percentage, fixed_fee_amount, per_unit_fee_amount, currency, billing_frequency, status, effective_from, effective_to, agreement_document_id, company:companies(id, name))))")
    .eq("id", params.id)
    .maybeSingle()

  if (landlordError) return dbError("app/api/landlords/[id]:managed_landlord", landlordError)
  if (!landlord) return errorResponse("Managed landlord not found", 404)

  const propertyIds = [...new Set((landlord.properties ?? []).map((item: any) => item.property_id))]
  const [assignmentsResult, tasksResult, channelsResult] = await Promise.all([
    supabase
      .from("landlord_assignments")
      .select("id, member_id, role, note, created_at")
      .eq("landlord_id", params.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("company_tasks")
      .select("id, title, status, priority, due_at, property_id")
      .eq("landlord_id", params.id)
      .order("due_at", { ascending: true }),
    supabase
      .from("company_channels")
      .select("id, slug, name, description, kind, is_archived, created_at")
      .eq("landlord_id", params.id)
      .order("created_at", { ascending: true }),
  ])

  if (assignmentsResult.error) return dbError("app/api/landlords/[id]:assignments", assignmentsResult.error)
  if (tasksResult.error) return dbError("app/api/landlords/[id]:tasks", tasksResult.error)
  if (channelsResult.error) return dbError("app/api/landlords/[id]:channels", channelsResult.error)

  let maintenance: Array<Record<string, unknown>> = []
  let portfolios: Array<Record<string, unknown>> = []
  let relatedCounts = { tenants: 0, rentPayments: 0, expenses: 0, documents: 0 }
  if (propertyIds.length) {
    const [maintenanceResult, tenantsCount, paymentsCount, expensesCount, documentsCount, portfolioLinksResult] = await Promise.all([
      supabase.from("maintenance_requests")
        .select("id, title, category, status, priority, property_id, unit_id, responsibility")
        .in("property_id", propertyIds)
        .order("created_at", { ascending: false }),
      supabase.from("tenants").select("id", { count: "exact", head: true }).in("property_id", propertyIds),
      supabase.from("rent_payments").select("id", { count: "exact", head: true }).in("property_id", propertyIds),
      supabase.from("expenses").select("id", { count: "exact", head: true }).in("property_id", propertyIds),
      supabase.from("documents").select("id", { count: "exact", head: true }).in("property_id", propertyIds),
      supabase.from("property_portfolio_properties")
        .select("id, portfolio_id, property_id, portfolio:property_portfolios(id, name, company_id, status)")
        .in("property_id", propertyIds),
    ])
    if (maintenanceResult.error) return dbError("app/api/landlords/[id]:maintenance", maintenanceResult.error)
    if (tenantsCount.error) return dbError("app/api/landlords/[id]:tenant_count", tenantsCount.error)
    if (paymentsCount.error) return dbError("app/api/landlords/[id]:payment_count", paymentsCount.error)
    if (expensesCount.error) return dbError("app/api/landlords/[id]:expense_count", expensesCount.error)
    if (documentsCount.error) return dbError("app/api/landlords/[id]:document_count", documentsCount.error)
    if (portfolioLinksResult.error && !isMissingTableError(portfolioLinksResult.error)) return dbError("app/api/landlords/[id]:portfolios", portfolioLinksResult.error)
    maintenance = (maintenanceResult.data ?? []).map((row: Record<string, unknown>) => decryptRow("maintenance_requests", row as Record<string, unknown>))
    portfolios = (portfolioLinksResult.data ?? []).map((link: any) => ({ ...first(link.portfolio as any), property_id: link.property_id })).filter((portfolio: any) => portfolio.id)
    relatedCounts = {
      tenants: tenantsCount.count ?? 0,
      rentPayments: paymentsCount.count ?? 0,
      expenses: expensesCount.count ?? 0,
      documents: documentsCount.count ?? 0,
    }
  }

  return successResponse({
    source,
    owner: {
      id: landlord.id,
      name: first(landlord.contact as any)?.name || landlord.name,
      status: landlord.status,
      email: first(landlord.contact as any)?.email ?? landlord.contact_email,
      phone: first(landlord.contact as any)?.phone ?? landlord.contact_phone,
      contactRole: landlord.contact_role,
      contactId: landlord.contact_id,
      leadMemberId: landlord.lead_member_id,
      partyType: first(landlord.contact as any)?.party_type ?? null,
    },
    properties: (landlord.properties ?? []).map((item: any) => {
      const property = first(item.property as any)
      return property ? {
        ...property,
        ownership_percentage: item.ownership_percentage,
        ownership_link_id: item.id,
      } : null
    }).filter(Boolean),
    assignments: assignmentsResult.data ?? [],
    tasks: tasksResult.data ?? [],
    channels: channelsResult.data ?? [],
    maintenance,
    portfolios,
    relatedCounts,
  })
})
