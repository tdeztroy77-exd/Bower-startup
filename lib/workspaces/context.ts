import type { SupabaseClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"
import { listCompanyContexts } from "@/lib/company/auth"

export const ACTIVE_WORKSPACE_COOKIE = "bower-active-workspace-id"
export const ACTIVE_COMPANY_COOKIE = "bower-active-company-id"
export const WORKSPACE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

export class WorkspaceAuthError extends Error {
  status: number

  constructor(message: string, status = 403) {
    super(message)
    this.name = "WorkspaceAuthError"
    this.status = status
  }
}

export type WorkspaceContext = {
  id: string
  workspace_type: "personal" | "company"
  company_id: string | null
  owner_user_id: string
  name: string
  role: string
}

type WorkspaceRow = {
  id: string
  workspace_type: "personal" | "company"
  company_id: string | null
  owner_user_id: string
  created_at: string
}

export async function loadWorkspaceContext(
  supabase: SupabaseClient,
  userId: string,
  workspaceId: string,
): Promise<WorkspaceContext> {
  const { data: workspace, error } = await supabase
    .from("workspaces")
    .select("id, workspace_type, company_id, owner_user_id, created_at")
    .eq("id", workspaceId)
    .maybeSingle()

  if (error) throw new WorkspaceAuthError("Could not load the workspace", 500)
  if (!workspace) throw new WorkspaceAuthError("Workspace not found", 404)

  if (workspace.workspace_type === "personal") {
    if (workspace.owner_user_id !== userId) {
      throw new WorkspaceAuthError("You do not own this personal workspace", 403)
    }
    return {
      id: workspace.id,
      workspace_type: "personal",
      company_id: null,
      owner_user_id: workspace.owner_user_id,
      name: "Personal workspace",
      role: "owner",
    }
  }

  const { data: membership, error: membershipError } = await supabase
    .from("workspace_memberships")
    .select("role, status, accepted_at")
    .eq("workspace_id", workspace.id)
    .eq("user_id", userId)
    .eq("status", "active")
    .not("accepted_at", "is", null)
    .maybeSingle()

  if (membershipError) throw new WorkspaceAuthError("Could not verify workspace membership", 500)
  if (!membership) {
    throw new WorkspaceAuthError("You are not an active member of this workspace", 403)
  }

  let name = "Company workspace"
  if (workspace.company_id) {
    const { data: company, error: companyError } = await supabase
      .from("companies")
      .select("name")
      .eq("id", workspace.company_id)
      .maybeSingle()
    if (companyError) throw new WorkspaceAuthError("Could not load the company name", 500)
    name = company?.name || name
  }

  return {
    id: workspace.id,
    workspace_type: "company",
    company_id: workspace.company_id,
    owner_user_id: workspace.owner_user_id,
    name,
    role: membership.role,
  }
}

export async function listUserWorkspaces(
  supabase: SupabaseClient,
  userId: string,
): Promise<WorkspaceContext[]> {
  const { data: personal, error: personalError } = await supabase
    .from("workspaces")
    .select("id, workspace_type, company_id, owner_user_id, created_at")
    .eq("workspace_type", "personal")
    .eq("owner_user_id", userId)
    .maybeSingle()

  if (personalError) throw new WorkspaceAuthError("Could not load your personal workspace", 500)
  if (!personal) throw new WorkspaceAuthError("Your personal workspace has not been provisioned", 500)

  const companyContexts = await listCompanyContexts(supabase, userId)
  const companyIds = companyContexts.map(({ company }) => company.id)
  const companyWorkspaceResult = companyIds.length
    ? await supabase
        .from("workspaces")
        .select("id, workspace_type, company_id, owner_user_id, created_at")
        .eq("workspace_type", "company")
        .in("company_id", companyIds)
    : { data: [], error: null }

  if (companyWorkspaceResult.error) {
    throw new WorkspaceAuthError("Could not load your company workspaces", 500)
  }

  const workspaceByCompany = new Map<string, WorkspaceRow>(
    ((companyWorkspaceResult.data ?? []) as WorkspaceRow[])
      .filter((workspace) => workspace.company_id)
      .map((workspace) => [workspace.company_id as string, workspace]),
  )

  const result: WorkspaceContext[] = [{
    id: personal.id,
    workspace_type: "personal",
    company_id: null,
    owner_user_id: personal.owner_user_id,
    name: "Personal workspace",
    role: "owner",
  }]

  for (const context of companyContexts) {
    const workspace = workspaceByCompany.get(context.company.id)
    if (!workspace) {
      throw new WorkspaceAuthError("A company is missing its canonical workspace", 500)
    }
    result.push({
      id: workspace.id,
      workspace_type: "company",
      company_id: context.company.id,
      owner_user_id: workspace.owner_user_id,
      name: context.company.name,
      role: context.member.role,
    })
  }

  return result
}

export async function resolveActiveWorkspace(
  supabase: SupabaseClient,
  userId: string,
  requestedWorkspaceId?: string | null,
): Promise<WorkspaceContext> {
  if (requestedWorkspaceId) {
    return loadWorkspaceContext(supabase, userId, requestedWorkspaceId)
  }

  const cookieStore = await cookies()
  const storedId = cookieStore.get(ACTIVE_WORKSPACE_COOKIE)?.value
  if (storedId) {
    try {
      return await loadWorkspaceContext(supabase, userId, storedId)
    } catch (error) {
      if (!(error instanceof WorkspaceAuthError) || ![403, 404].includes(error.status)) {
        throw error
      }
      // A stale/revoked selection falls back to the user's personal workspace.
    }
  }

  const workspaces = await listUserWorkspaces(supabase, userId)
  const personal = workspaces.find((workspace) => workspace.workspace_type === "personal")
  if (!personal) throw new WorkspaceAuthError("Your personal workspace is unavailable", 500)
  return personal
}
