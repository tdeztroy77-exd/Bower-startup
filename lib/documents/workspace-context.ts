import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { cookies } from "next/headers"

export interface DocumentWorkspaceContext {
  workspaceId: string
  workspaceType: "personal" | "company"
  companyId: string | null
  ownerUserId: string
  membershipRole: string
}

export class DocumentWorkspaceError extends Error {
  status: number

  constructor(message: string, status = 403) {
    super(message)
    this.name = "DocumentWorkspaceError"
    this.status = status
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function requireActiveMembership(
  supabase: SupabaseClient,
  workspaceId: string,
  userId: string,
): Promise<{ role: string }> {
  const { data, error } = await supabase
    .from("workspace_memberships")
    .select("role, status, accepted_at")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .eq("status", "active")
    .not("accepted_at", "is", null)
    .maybeSingle()

  if (error) {
    throw new DocumentWorkspaceError("Could not verify workspace membership", 500)
  }
  if (!data) {
    throw new DocumentWorkspaceError("You are not an active member of this workspace", 403)
  }
  return { role: String(data.role) }
}

async function loadWorkspace(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<{
  id: string
  workspace_type: "personal" | "company"
  company_id: string | null
  owner_user_id: string
} | null> {
  const { data, error } = await supabase
    .from("workspaces")
    .select("id, workspace_type, company_id, owner_user_id")
    .eq("id", workspaceId)
    .maybeSingle()

  if (error) {
    throw new DocumentWorkspaceError("Could not load the selected workspace", 500)
  }
  return data as {
    id: string
    workspace_type: "personal" | "company"
    company_id: string | null
    owner_user_id: string
  } | null
}

/**
 * Resolve the explicitly requested workspace, the selected company workspace,
 * or the user's personal workspace in that order. A missing/invalid company
 * selection fails closed rather than silently switching data scopes.
 */
export async function resolveDocumentWorkspace(
  supabase: SupabaseClient,
  userId: string,
  requestedWorkspaceId?: string | null,
): Promise<DocumentWorkspaceContext> {
  let workspaceId = requestedWorkspaceId?.trim() || null

  if (workspaceId && !UUID_PATTERN.test(workspaceId)) {
    throw new DocumentWorkspaceError("Invalid workspace identifier", 400)
  }

  if (!workspaceId) {
    const cookieStore = await cookies()
    const selectedCompanyId = cookieStore.get("bower-active-company-id")?.value ?? null

    if (selectedCompanyId) {
      if (!UUID_PATTERN.test(selectedCompanyId)) {
        throw new DocumentWorkspaceError("The selected company workspace is invalid", 403)
      }

      const { data, error } = await supabase
        .from("workspaces")
        .select("id")
        .eq("workspace_type", "company")
        .eq("company_id", selectedCompanyId)
        .maybeSingle()

      if (error) {
        throw new DocumentWorkspaceError("Could not load the selected company workspace", 500)
      }
      if (!data) {
        throw new DocumentWorkspaceError("The selected company workspace is unavailable", 403)
      }
      workspaceId = String(data.id)
    } else {
      const { data, error } = await supabase
        .from("workspaces")
        .select("id")
        .eq("workspace_type", "personal")
        .eq("owner_user_id", userId)
        .maybeSingle()

      if (error) {
        throw new DocumentWorkspaceError("Could not load your personal workspace", 500)
      }
      if (!data) {
        throw new DocumentWorkspaceError("Your personal workspace is not available", 404)
      }
      workspaceId = String(data.id)
    }
  }

  const workspace = await loadWorkspace(supabase, workspaceId)
  if (!workspace) {
    throw new DocumentWorkspaceError("Workspace not found", 404)
  }

  if (workspace.workspace_type === "personal" && workspace.owner_user_id !== userId) {
    throw new DocumentWorkspaceError("You cannot access another user's personal workspace", 403)
  }

  const membership = await requireActiveMembership(supabase, workspace.id, userId)

  return {
    workspaceId: workspace.id,
    workspaceType: workspace.workspace_type,
    companyId: workspace.company_id,
    ownerUserId: workspace.owner_user_id,
    membershipRole: membership.role,
  }
}

export async function resolveDocumentWorkspaceForDocument(
  supabase: SupabaseClient,
  userId: string,
  documentId: string,
): Promise<DocumentWorkspaceContext> {
  if (!UUID_PATTERN.test(documentId)) {
    throw new DocumentWorkspaceError("Invalid document identifier", 400)
  }

  const { data, error } = await supabase
    .from("documents")
    .select("workspace_id")
    .eq("id", documentId)
    .is("deleted_at", null)
    .maybeSingle()

  if (error) {
    throw new DocumentWorkspaceError("Could not resolve document workspace", 500)
  }
  if (!data?.workspace_id) {
    throw new DocumentWorkspaceError("Document not found", 404)
  }

  return resolveDocumentWorkspace(supabase, userId, String(data.workspace_id))
}
