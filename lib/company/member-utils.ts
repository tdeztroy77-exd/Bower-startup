import type { CompanyMember } from "./types"

/** Derive the departments in use from loaded member records. */
export function departmentsOf(members: CompanyMember[]): string[] {
  const seen = new Set<string>()
  for (const member of members) {
    const department = member.department?.trim().toLowerCase()
    if (department) seen.add(department)
  }
  return [...seen].sort()
}
