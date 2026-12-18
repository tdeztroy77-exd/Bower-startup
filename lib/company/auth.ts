/**
 * Company authorisation.
 *
 * Canonical access is resolved from workspaces + workspace_memberships.
 * team_members remains a compatibility/profile record for directory fields;
 * it is never the authority that grants company access.
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import type { Company, CompanyMember, CompanyRole } from "./types"
import { isCompanyAdmin } from "./permissions"

export { isCompanyAdmin }

export class CompanyAuthError extends Error {
  status: number

  constructor(message: string, status = 403) {
    super(message)
    this.name = "CompanyAuthError"
    this.status = status
  }
}

export interface CompanyContext {
  company: Company
  member: CompanyMember
}

const COMPANY_COLUMNS =
  "id, owner_id, name, slug, type, address, phone, website, logo_url, created_at"

const MEMBER_COLUMNS =
  "id, company_id, user_id, name, email, role, avatar_url, department, job_title, phone, status, last_seen_at, invited_at, accepted_at"

const WORKSPACE_MEMBERSHIP_COLUMNS =
  "id, workspace_id, user_id, role, status, accepted_at, created_at"

type WorkspaceMembershipRow = {
  id: string
  workspace_id: string
  user_id: string
  role: string
  status: string
  accepted_at: string | null
  created_at?: string | null
}

/** Normalise a compatibility team_members row for profile/display fields. */
export function toCompanyMember(row: any, company: Company): CompanyMember {
  return {
    id: String(row.id),
    company_id: String(row.company_id ?? company.id),
    user_id: row.user_id ?? null,
    name: String(row.name ?? "Unnamed"),
    email: row.email ?? null,
    role: (row.role ?? "viewer") as CompanyRole,
    avatar_url: row.avatar_url ?? null,
    department: row.department ?? null,
    job_title: row.job_title ?? null,
    phone: row.phone ?? null,
    status: (row.status ?? "active") as CompanyMember["status"],
    last_seen_at: row.last_seen_at ?? null,
    invited_at: row.invited_at ?? null,
    accepted_at: row.accepted_at ?? null,
    is_owner: false,
  }
}

/** Build the member view from authoritative workspace membership data. */
function toWorkspaceCompanyMember(
  membership: WorkspaceMembershipRow,
  company: Company,
  profile?: any | null,
): CompanyMember {
  const isOwner = membership.user_id === company.owner_id
  const base: CompanyMember = profile
    ? toCompanyMember(profile, company)
    : {
        id: `workspace:${membership.id}`,
        company_id: company.id,
        user_id: membership.user_id,
        name: isOwner ? company.name || "Owner" : "Member",
        email: null,
        role: membership.role as CompanyRole,
        avatar_url: null,
        department: null,
        job_title: isOwner ? "Owner" : null,
        phone: null,
        status: "active",
        last_seen_at: null,
        invited_at: membership.created_at ?? null,
        accepted_at: membership.accepted_at,
        is_owner: isOwner,
      }

  return {
    ...base,
    company_id: company.id,
    user_id: membership.user_id,
    role: (isOwner ? "admin" : membership.role) as CompanyRole,
    status: "active",
    accepted_at: membership.accepted_at ?? base.accepted_at,
    is_owner: isOwner,
  }
}

/** Build the synthetic company owner member when no profile row exists. */
export function toOwnerMember(
  company: Company,
  owner: { user_id: string; name?: string | null; email?: string | null },
): CompanyMember {
  return {
    id: `owner:${company.id}`,
    company_id: company.id,
    user_id: owner.user_id,
    name: owner.name?.trim() || company.name || "Owner",
    email: owner.email ?? null,
    role: "admin",
    avatar_url: null,
    department: null,
    job_title: "Owner",
    phone: null,
    status: "active",
    last_seen_at: null,
    invited_at: company.created_at,
    accepted_at: company.created_at,
    is_owner: true,
  }
}

export async function loadCompanyById(
  supabase: SupabaseClient,
  companyId: string,
): Promise<Company | null> {
  const { data, error } = await supabase
    .from("companies")
    .select(COMPANY_COLUMNS)
    .eq("id", companyId)
    .maybeSingle()

  if (error) throw new CompanyAuthError("Could not load the company workspace", 500)
  return (data as Company) ?? null
}

export async function loadCompanyByOwner(
  supabase: SupabaseClient,
  userId: string,
): Promise<Company | null> {
  const { data, error } = await supabase
    .from("companies")
    .select(COMPANY_COLUMNS)
    .eq("owner_id", userId)
    .maybeSingle()

  if (error) throw new CompanyAuthError("Could not load the company workspace", 500)
  return (data as Company) ?? null
}

/**
 * Resolve an active company member from the canonical workspace membership.
 * team_members is queried only after authorization, for display metadata.
 */
export async function loadMembership(
  supabase: SupabaseClient,
  userId: string,
  companyId: string,
): Promise<CompanyMember | null> {
  const { data: workspace, error: workspaceError } = await supabase
    .from("workspaces")
    .select("id")
    .eq("workspace_type", "company")
    .eq("company_id", companyId)
    .maybeSingle()

  if (workspaceError) {
    throw new CompanyAuthError("Could not load the canonical company workspace", 500)
  }
  if (!workspace) return null

  const { data: membership, error: membershipError } = await supabase
    .from("workspace_memberships")
    .select(WORKSPACE_MEMBERSHIP_COLUMNS)
    .eq("workspace_id", workspace.id)
    .eq("user_id", userId)
    .eq("status", "active")
    .not("accepted_at", "is", null)
    .maybeSingle()

  if (membershipError) {
    throw new CompanyAuthError("Could not load your workspace membership", 500)
  }
  if (!membership) return null

  const { data: profile, error: profileError } = await supabase
    .from("team_members")
    .select(MEMBER_COLUMNS)
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .maybeSingle()

  if (profileError) {
    throw new CompanyAuthError("Could not load your company profile", 500)
  }

  const company = await loadCompanyById(supabase, companyId)
  if (!company) return null

  return toWorkspaceCompanyMember(membership as WorkspaceMembershipRow, company, profile)
}

/** The caller must own the company. */
export async function requireCompanyOwner(
  supabase: SupabaseClient,
  userId: string,
): Promise<CompanyContext> {
  const company = await loadCompanyByOwner(supabase, userId)
  if (!company) {
    throw new CompanyAuthError("You do not have a company workspace yet", 404)
  }

  const membership = await loadMembership(supabase, userId, company.id)
  const member = membership
    ? { ...membership, role: "admin" as CompanyRole, is_owner: true }
    : toOwnerMember(company, { user_id: userId })

  return { company, member }
}

/**
 * The caller must belong to the company, as owner or as an active workspace
 * member. An explicit companyId wins; otherwise the validated active-company
 * cookie selects among multiple company workspaces before default fallback.
 */
export async function requireCompanyMember(
  supabase: SupabaseClient,
  userId: string,
  companyId?: string | null,
): Promise<CompanyContext> {
  if (companyId) {
    const company = await loadCompanyById(supabase, companyId)
    if (!company) throw new CompanyAuthError("Company not found", 404)

    if (company.owner_id === userId) {
      const membership = await loadMembership(supabase, userId, company.id)
      const member = membership
        ? { ...membership, role: "admin" as CompanyRole, is_owner: true }
        : toOwnerMember(company, { user_id: userId })
      return { company, member }
    }

    const membership = await loadMembership(supabase, userId, company.id)
    if (!membership) {
      throw new CompanyAuthError("You are not an active member of this company workspace", 403)
    }
    return { company, member: membership }
  }

  const cookieStore = await cookies()
  const selectedCompanyId = cookieStore.get("bower-active-company-id")?.value
  if (selectedCompanyId) {
    const selectedCompany = await loadCompanyById(supabase, selectedCompanyId)
    if (selectedCompany?.owner_id === userId) {
      const membership = await loadMembership(supabase, userId, selectedCompany.id)
      const member = membership
        ? { ...membership, role: "admin" as CompanyRole, is_owner: true }
        : toOwnerMember(selectedCompany, { user_id: userId })
      return { company: selectedCompany, member }
    }
    if (selectedCompany) {
      const membership = await loadMembership(supabase, userId, selectedCompany.id)
      if (membership) return { company: selectedCompany, member: membership }
    }
  }

  const owned = await loadCompanyByOwner(supabase, userId)
  if (owned) {
    const membership = await loadMembership(supabase, userId, owned.id)
    const member = membership
      ? { ...membership, role: "admin" as CompanyRole, is_owner: true }
      : toOwnerMember(owned, { user_id: userId })
    return { company: owned, member }
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("workspace_memberships")
    .select(WORKSPACE_MEMBERSHIP_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "active")
    .not("accepted_at", "is", null)
    .order("created_at", { ascending: true })

  if (membershipError) {
    throw new CompanyAuthError("Could not load your workspace memberships", 500)
  }

  const workspaceIds = [...new Set((memberships ?? []).map((row: any) => row.workspace_id))]
  if (workspaceIds.length === 0) {
    throw new CompanyAuthError("You are not a member of any company workspace", 403)
  }

  const { data: workspaces, error: workspaceError } = await supabase
    .from("workspaces")
    .select("id, company_id, workspace_type, created_at")
    .in("id", workspaceIds)
    .eq("workspace_type", "company")
    .order("created_at", { ascending: true })

  if (workspaceError) {
    throw new CompanyAuthError("Could not resolve your company workspaces", 500)
  }

  const workspace = (workspaces ?? []).find((row: any) => row.company_id)
  if (!workspace?.company_id) {
    throw new CompanyAuthError("You are not a member of any company workspace", 403)
  }

  const company = await loadCompanyById(supabase, workspace.company_id)
  if (!company) throw new CompanyAuthError("Company not found", 404)

  const member = await loadMembership(supabase, userId, company.id)
  if (!member) {
    throw new CompanyAuthError("You are not an active member of this company workspace", 403)
  }

  return { company, member }
}

/** Every company the caller can open, owner first. */
export async function listCompanyContexts(
  supabase: SupabaseClient,
  userId: string,
): Promise<CompanyContext[]> {
  const { data: owned, error: ownedError } = await supabase
    .from("companies")
    .select(COMPANY_COLUMNS)
    .eq("owner_id", userId)

  if (ownedError) throw new CompanyAuthError("Could not load your companies", 500)

  const { data: memberships, error: memberError } = await supabase
    .from("workspace_memberships")
    .select(WORKSPACE_MEMBERSHIP_COLUMNS)
    .eq("user_id", userId)
    .eq("status", "active")
    .not("accepted_at", "is", null)
    .order("created_at", { ascending: true })

  if (memberError) throw new CompanyAuthError("Could not load your workspace memberships", 500)

  const workspaceIds = [...new Set((memberships ?? []).map((row: any) => row.workspace_id))]
  const workspacesResult = workspaceIds.length
    ? await supabase
        .from("workspaces")
        .select("id, company_id, workspace_type, created_at")
        .in("id", workspaceIds)
        .eq("workspace_type", "company")
    : { data: [], error: null }

  if (workspacesResult.error) {
    throw new CompanyAuthError("Could not load your company workspaces", 500)
  }

  const workspaceRows = workspacesResult.data ?? []
  const companyIds = [...new Set([
    ...((owned ?? []) as Company[]).map((company) => company.id),
    ...workspaceRows.map((workspace: any) => workspace.company_id).filter(Boolean),
  ])]

  const companiesResult = companyIds.length
    ? await supabase.from("companies").select(COMPANY_COLUMNS).in("id", companyIds)
    : { data: [], error: null }

  if (companiesResult.error) {
    throw new CompanyAuthError("Could not load your company workspaces", 500)
  }

  const profilesResult = companyIds.length
    ? await supabase
        .from("team_members")
        .select(MEMBER_COLUMNS)
        .eq("user_id", userId)
        .in("company_id", companyIds)
    : { data: [], error: null }

  if (profilesResult.error) {
    throw new CompanyAuthError("Could not load your company profiles", 500)
  }

  const companies = new Map<string, Company>(
    ((companiesResult.data ?? []) as Company[]).map((company) => [company.id, company]),
  )
  const workspacesByCompany = new Map<string, any>(
    workspaceRows
      .filter((workspace: any) => workspace.company_id)
      .map((workspace: any) => [workspace.company_id, workspace]),
  )
  const membershipsByWorkspace = new Map<string, WorkspaceMembershipRow>(
    ((memberships ?? []) as WorkspaceMembershipRow[]).map((membership) => [
      membership.workspace_id,
      membership,
    ]),
  )
  const profilesByCompany = new Map<string, any>(
    ((profilesResult.data ?? []) as any[]).map((profile) => [profile.company_id, profile]),
  )

  const contexts: CompanyContext[] = []
  const seen = new Set<string>()

  for (const company of (owned ?? []) as Company[]) {
    const workspace = workspacesByCompany.get(company.id)
    const membership = workspace ? membershipsByWorkspace.get(workspace.id) : undefined
    const profile = profilesByCompany.get(company.id)
    contexts.push({
      company,
      member: membership
        ? toWorkspaceCompanyMember(membership, company, profile)
        : toOwnerMember(company, { user_id: userId }),
    })
    seen.add(company.id)
  }

  for (const workspace of workspaceRows as any[]) {
    if (!workspace.company_id || seen.has(workspace.company_id)) continue
    const company = companies.get(workspace.company_id)
    const membership = membershipsByWorkspace.get(workspace.id)
    if (!company || !membership) continue

    contexts.push({
      company,
      member: toWorkspaceCompanyMember(
        membership,
        company,
        profilesByCompany.get(company.id),
      ),
    })
    seen.add(company.id)
  }

  return contexts
}
