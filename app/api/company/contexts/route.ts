import { NextResponse } from "next/server"
import { withAuth, dbError } from "@/lib/api"
import { listCompanyContexts } from "@/lib/company/auth"

/** Company workspaces available to the signed-in identity for property assignment. */
export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const contexts = await listCompanyContexts(supabase, userId)
    const workspaces = await Promise.all(contexts.map(async ({ company, member }) => {
      const [members, landlords] = await Promise.all([
        supabase
          .from("team_members")
          .select("id, name, email, role, status, accepted_at")
          .eq("company_id", company.id)
          .eq("status", "active")
          .not("accepted_at", "is", null)
          .order("name"),
        supabase
          .from("managed_landlords")
          .select("id, name, status")
          .eq("company_id", company.id)
          .eq("status", "active")
          .order("name"),
      ])

      if (members.error) throw members.error
      if (landlords.error) throw landlords.error

      return {
        id: company.id,
        name: company.name,
        role: member.role,
        members: members.data ?? [],
        landlords: landlords.data ?? [],
      }
    }))

    return NextResponse.json({ workspaces })
  } catch (error) {
    return dbError("app/api/company/contexts/route.ts", error, 500)
  }
})
