import { dbError, isMissingTableError, successResponse, withAuth } from "@/lib/api"

type ContactProjection = {
  name: string | null
  email: string | null
  phone: string | null
}

type PropertyProjection = {
  name: string
  company_id: string | null
}

type OwnerDirectoryRow = {
  id: string
  name: string
  role: string
  email: string | null
  phone: string | null
  propertyName: string | null
  ownership: number | null
  source: "property" | "company"
}

function first<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value
}

export const GET = withAuth(async (_request, { supabase }) => {
  const [relationshipsResult, managedResult] = await Promise.all([
    supabase
      .from("property_party_roles")
      .select("id, role, ownership_percentage, contact:contacts(name, email, phone), property:properties(name, company_id)")
      .eq("role", "owner")
      .order("created_at", { ascending: true }),
    supabase
      .from("managed_landlords")
      .select("id, name, contact_email, contact_phone, contact:contacts(name, email, phone), properties:managed_landlord_properties(ownership_percentage, property:properties(name))")
      .order("onboarded_at", { ascending: true }),
  ])

  const relationshipsMissing = isMissingTableError(relationshipsResult.error)
  const managedMissing = isMissingTableError(managedResult.error)

  if (relationshipsResult.error && !relationshipsMissing) {
    return dbError("app/api/landlords/route.ts:property_party_roles", relationshipsResult.error)
  }
  if (managedResult.error && !managedMissing) {
    return dbError("app/api/landlords/route.ts:managed_landlords", managedResult.error)
  }

  const rows: OwnerDirectoryRow[] = []

  for (const item of relationshipsResult.data ?? []) {
    const contact = first(item.contact as ContactProjection | ContactProjection[] | null)
    const property = first(item.property as PropertyProjection | PropertyProjection[] | null)
    // Company-owned contact relationships are represented by the company
    // managed-landlord projection below, avoiding duplicate directory rows.
    if (!contact || property?.company_id) continue

    rows.push({
      id: item.id,
      name: contact.name || "Unnamed contact",
      role: item.role,
      email: contact.email,
      phone: contact.phone,
      propertyName: property?.name ?? null,
      ownership: item.ownership_percentage === null ? null : Number(item.ownership_percentage),
      source: "property",
    })
  }

  for (const item of managedResult.data ?? []) {
    const contact = first(item.contact as ContactProjection | ContactProjection[] | null)
    const properties = (item.properties ?? [])
      .map((link: any) => {
        const property = first(link.property as { name: string } | { name: string }[] | null)
        return property
          ? `${property.name} (${Number(link.ownership_percentage)}%)`
          : null
      })
      .filter((value: string | null): value is string => Boolean(value))

    rows.push({
      id: item.id,
      name: contact?.name || item.name,
      role: "Company-managed legal owner",
      email: contact?.email || item.contact_email,
      phone: contact?.phone || item.contact_phone,
      propertyName: properties.join(", ") || null,
      ownership: null,
      source: "company",
    })
  }

  rows.sort((a, b) => a.name.localeCompare(b.name))

  return successResponse({
    rows,
    migrationPending: relationshipsMissing || managedMissing,
  })
})
