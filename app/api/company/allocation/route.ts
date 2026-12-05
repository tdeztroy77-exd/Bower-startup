import { NextResponse } from "next/server"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { can } from "@/lib/company/permissions"
import { detectCompanySchema } from "@/lib/company/schema"
import {
  loadsFor,
  rebalancePlan,
  suggestAssignee,
  type AllocationAssignment,
  type AllocationMember,
} from "@/lib/company/allocation"
import type { CompanyLandlord, CompanyTask } from "@/lib/company/types"

export const runtime = "nodejs"

const LANDLORD_COLUMNS =
  "id, company_id, name, units, manager, revenue_share, status, contact_email, contact_phone, contact_role, lead_member_id, notes, onboarded_at"

const ASSIGNMENT_COLUMNS =
  "id, company_id, landlord_id, member_id, role, note, created_by, created_at"

const MEMBER_COLUMNS =
  "id, company_id, user_id, name, email, role, avatar_url, department, job_title, phone, status, capacity_units"

/**
 * GET /api/company/allocation
 *
 * The allocation board: every landlord, who carries it, how much
 * everybody is carrying, and what could be moved.
 *
 * SCOPING. An admin or a manager sees the whole company. An agent
 * sees the landlords they are answerable for -- the board is about
 * their own workload, and a company-wide portfolio list is not
 * theirs to read. The landlords table is the agency's business.
 */
export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const schema = await detectCompanySchema(supabase, { requireAllocation: true })
    if (!schema.installed) {
      return NextResponse.json(
        {
          error: "The company workspace tables are not installed on this database yet.",
          code: "schema_missing",
          patch_id: schema.patchId,
          patch_file: schema.patchFile,
        },
        { status: 409 },
      )
    }

    const { company, member } = await requireCompanyMember(supabase, userId)

    if (!can(member.role, "view_allocation")) {
      return errorResponse("You cannot read the allocation board", 403)
    }

    const [landlordsResult, assignmentsResult, membersResult, tasksResult] = await Promise.all([
      supabase
        .from("managed_landlords")
        .select(LANDLORD_COLUMNS)
        .eq("company_id", company.id)
        .order("name"),
      supabase
        .from("landlord_assignments")
        .select(ASSIGNMENT_COLUMNS)
        .eq("company_id", company.id),
      supabase
        .from("team_members")
        .select(MEMBER_COLUMNS)
        .eq("company_id", company.id)
        .eq("status", "active"),
      supabase
        .from("company_tasks")
        .select("*")
        .eq("company_id", company.id)
        .order("due_at", { ascending: true, nullsFirst: false })
        .limit(200),
    ])

    const error =
      landlordsResult.error || assignmentsResult.error || membersResult.error || tasksResult.error
    if (error) return dbError("app/api/company/allocation/route.ts", error, 500)

    const allLandlords = (landlordsResult.data as CompanyLandlord[]) ?? []
    const allAssignments = (assignmentsResult.data as AllocationAssignment[]) ?? []
    const members = (membersResult.data as AllocationMember[]) ?? []
    const tasks = (tasksResult.data as CompanyTask[]) ?? []

    // An agent only sees their own portfolio.
    const scoped = isAdmin(member)
      ? { landlords: allLandlords, assignments: allAssignments }
      : scopeToMember(allLandlords, allAssignments, member.id)

    const loads = loadsFor(members, scoped.assignments, scoped.landlords)

    const memberRows = members.map((entry) => {
      const load = loads.get(entry.id)
      return {
        ...entry,
        units: load?.units ?? 0,
        capacity: load?.capacity ?? 0,
        ratio: load?.ratio ?? 0,
        landlords: load?.landlords ?? 0,
        support_count: load?.supportCount ?? 0,
        over_capacity: load?.overCapacity ?? false,
      }
    })

    // A suggestion for every landlord that has nobody carrying it.
    const suggestions = scoped.landlords
      .filter((landlord) => !scoped.assignments.some((a) => a.landlord_id === landlord.id && a.role === "lead"))
      .map((landlord) => {
        const suggestion = suggestAssignee(landlord, members, loads)
        return {
          landlord_id: landlord.id,
          landlord_name: landlord.name,
          units: landlord.units,
          member_id: suggestion?.member.id ?? null,
          member_name: suggestion?.member.name ?? null,
          over_capacity: suggestion?.overCapacity ?? false,
        }
      })

    return NextResponse.json({
      landlords: scoped.landlords,
      assignments: scoped.assignments,
      members: memberRows,
      tasks,
      suggestions,
      rebalance: isAdmin(member) ? rebalancePlan(members, scoped.assignments, scoped.landlords) : [],
      totals: {
        landlords: scoped.landlords.length,
        units: scoped.landlords.reduce((sum, l) => sum + Number(l.units || 0), 0),
        people: members.length,
        unassigned: suggestions.length,
      },
      viewer: { id: member.id, role: member.role, is_owner: member.is_owner },
    })
  } catch (e) {
    if (e instanceof CompanyAuthError) {
      return errorResponse(e.message, e.status)
    }
    return dbError("app/api/company/allocation/route.ts", e, 500)
  }
})

/**
 * POST /api/company/allocation
 *
 * Three actions, one endpoint, because they are three edits of the
 * same fact -- who is answerable for what:
 *
 *   { landlord_id, member_id, role }  assign a landlord to a person
 *   { assignment_id }                 unassign
 *   { member_id, capacity_units }     set somebody's ceiling
 */
export const POST = withAuth(async (request, { supabase, userId }) => {
  try {
    const { company, member } = await requireCompanyMember(supabase, userId)
    const body = await request.json().catch(() => ({}))

    if (body?.assignment_id) {
      if (!can(member.role, "assign_landlord")) {
        return errorResponse("Only admins and managers can change the allocation", 403)
      }

      const { data: existing, error: readError } = await supabase
        .from("landlord_assignments")
        .select("id, landlord_id, role")
        .eq("id", body.assignment_id)
        .eq("company_id", company.id)
        .maybeSingle()

      if (readError) return dbError("app/api/company/allocation/route.ts", readError, 500)
      if (!existing) return errorResponse("That assignment no longer exists", 404)

      const { error: deleteError } = await supabase
        .from("landlord_assignments")
        .delete()
        .eq("id", existing.id)
        .eq("company_id", company.id)

      if (deleteError) return dbError("app/api/company/allocation/route.ts", deleteError, 500)

      // The convenience pointer has to agree with the assignment.
      if (existing.role === "lead") {
        await supabase
          .from("managed_landlords")
          .update({ lead_member_id: null })
          .eq("id", existing.landlord_id)
          .eq("company_id", company.id)
      }

      return NextResponse.json({ ok: true, action: "unassigned" })
    }

    if (typeof body?.capacity_units === "number" && body?.member_id) {
      if (!can(member.role, "manage_capacity")) {
        return errorResponse("Only the owner can set a capacity", 403)
      }

      const capacity = Math.max(0, Math.floor(body.capacity_units))
      const { error: capacityError } = await supabase
        .from("team_members")
        .update({ capacity_units: capacity === 0 ? null : capacity })
        .eq("id", body.member_id)
        .eq("company_id", company.id)

      if (capacityError) return dbError("app/api/company/allocation/route.ts", capacityError, 500)
      return NextResponse.json({ ok: true, action: "capacity", capacity })
    }

    if (body?.landlord_id && body?.member_id) {
      if (!can(member.role, "assign_landlord")) {
        return errorResponse("Only admins and managers can assign a landlord", 403)
      }

      const role = body.role === "support" ? "support" : "lead"

      const { data: landlord, error: landlordError } = await supabase
        .from("managed_landlords")
        .select("id, name, units")
        .eq("id", body.landlord_id)
        .eq("company_id", company.id)
        .maybeSingle()

      if (landlordError) return dbError("app/api/company/allocation/route.ts", landlordError, 500)
      if (!landlord) return errorResponse("That landlord is not in this company", 404)

      const { data: target, error: memberError } = await supabase
        .from("team_members")
        .select("id, name")
        .eq("id", body.member_id)
        .eq("company_id", company.id)
        .maybeSingle()

      if (memberError) return dbError("app/api/company/allocation/route.ts", memberError, 500)
      if (!target) return errorResponse("That person is not in this company", 404)

      // A landlord has one lead. Replacing the lead is a delete and
      // an insert, and the partial unique index would reject a second
      // lead — so the old one goes first.
      if (role === "lead") {
        const { error: clearError } = await supabase
          .from("landlord_assignments")
          .delete()
          .eq("landlord_id", landlord.id)
          .eq("company_id", company.id)
          .eq("role", "lead")

        if (clearError) return dbError("app/api/company/allocation/route.ts", clearError, 500)
      }

      const { data: assignment, error: insertError } = await supabase
        .from("landlord_assignments")
        .insert({
          company_id: company.id,
          landlord_id: landlord.id,
          member_id: target.id,
          role,
          created_by: userId,
        })
        .select(ASSIGNMENT_COLUMNS)
        .single()

      if (insertError) return dbError("app/api/company/allocation/route.ts", insertError, 500)

      if (role === "lead") {
        await supabase
          .from("managed_landlords")
          .update({ lead_member_id: target.id })
          .eq("id", landlord.id)
          .eq("company_id", company.id)
      }

      return NextResponse.json({ ok: true, action: "assigned", assignment, landlord })
    }

    return errorResponse("Nothing to do", 400)
  } catch (e) {
    if (e instanceof CompanyAuthError) {
      return errorResponse(e.message, e.status)
    }
    return dbError("app/api/company/allocation/route.ts", e, 500)
  }
})

function isAdmin(member: { role: string }): boolean {
  return member.role === "admin" || member.role === "manager"
}

/**
 * Narrow the board to the landlords one person is answerable for.
 */
function scopeToMember(
  landlords: CompanyLandlord[],
  assignments: AllocationAssignment[],
  memberId: string,
): { landlords: CompanyLandlord[]; assignments: AllocationAssignment[] } {
  const mine = assignments.filter((a) => a.member_id === memberId)
  const ids = new Set(mine.map((a) => a.landlord_id))
  return {
    landlords: landlords.filter((l) => ids.has(l.id)),
    assignments: mine,
  }
}
