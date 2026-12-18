import { NextResponse } from "next/server"
import { withAuth, dbError } from "@/lib/api"
import { listCompanyContexts } from "@/lib/company/auth"

/** Company workspaces available to the signed-in identity for property assignment. */
export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const contexts = await listCompanyContexts(supabase, userId)
    const workspaces = await Promise.all(contexts.map(async ({ company, member }) => {
      const { data: workspace, error: workspaceError } = await supabase
        .from("workspaces")
        .select("id")
        .eq("workspace_type", "company")
        .eq("company_id", company.id)
        .maybeSingle()

      if (workspaceError) throw workspaceError
      if (!workspace) throw new Error("Canonical company workspace is missing")

      const { data: activeMemberships, error: membershipError } = await supabase.rpc(
        "list_active_workspace_members",
        { target_workspace_id: workspace.id },
      )
      if (membershipError) throw membershipError

      const userIds = (activeMemberships ?? []).map((row: { user_id: string }) => row.user_id)
      const { data: profiles, error: profileError } = userIds.length
        ? await supabase
            .from("team_members")
            .select("id, user_id, name, email, role, status, accepted_at")
            .eq("company_id", company.id)
            .in("user_id", userIds)
            .order("name")
        : { data: [], error: null }
      if (profileError) throw profileError

      const roles = new Map(
        (activeMemberships ?? []).map((row: { user_id: string; role: string }) => [row.user_id, row.role]),
      )
      const members = (profiles ?? []).map((profile: any) => ({
        ...profile,
        role: roles.get(profile.user_id) ?? profile.role,
        status: "active",
      }))

      return {
        id: company.id,
        name: company.name,
        role: member.role,
        members,
      }
    }))

    return NextResponse.json({ workspaces })
  } catch (error) {
    return dbError("app/api/company/contexts/route.ts", error, 500)
  }
})
