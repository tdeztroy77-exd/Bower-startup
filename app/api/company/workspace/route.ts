import { NextResponse } from "next/server"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { createClient } from "@/lib/supabase/server"
import { CompanyAuthError, loadCompanyByOwner } from "@/lib/company/auth"
import { detectCompanySchema } from "@/lib/company/schema"
import { decryptRow } from "@/lib/crypto/pii-columns"

export const runtime = "nodejs"

/**
 * POST /api/company/workspace
 *
 * Creates the workspace for somebody who does not have one yet.
 *
 * This endpoint exists because of a loop. The company page used to
 * answer "you have no company" with a link to Settings, and Settings
 * asked for a company name, and saving that name created the company
 * row. A person who never found the right field on the Settings page
 * never got a workspace, and the whole company section -- directory,
 * calendar, invitations -- stayed behind a door that only opened if
 * you already knew the password.
 *
 * So the workspace is created where it is needed, from the page that
 * needs it, with one field: what the company is called.
 *
 * It is idempotent: calling it again returns the existing workspace
 * rather than creating a second one.
 */
export const POST = withAuth(async (request, { supabase, userId }) => {
  const schema = await detectCompanySchema(supabase)
  if (!schema.installed) {
    return NextResponse.json(
      {
        error: "The company workspace tables are not installed on this database yet.",
        code: "schema_missing",
        patch_id: schema.patchId,
        patch_file: schema.patchFile,
        problems: schema.problems,
      },
      { status: 409 },
    )
  }

  const body = await request.json().catch(() => ({}))
  const requestedName = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : ""

  try {
    // Already have one? Return it. Creating a second company by
    // accident is worse than being idempotent.
    const existing = await loadCompanyByOwner(supabase, userId)
    if (existing) {
      return NextResponse.json({ company: existing, created: false })
    }

    // The name falls back to the profile, then to something a person
    // can recognise as their own.
    const { data: profile } = await supabase
      .from("user_profiles")
      .select("company_name, full_name")
      .eq("user_id", userId)
      .maybeSingle()
    const safeProfile = profile ? decryptRow("user_profiles", profile as Record<string, any>) : profile

    const { data: authUser } = await supabase.auth.getUser()
    const email = authUser?.email ?? ""

    const name =
      requestedName ||
      (safeProfile as { company_name?: string | null })?.company_name?.trim() ||
      `${(safeProfile as { full_name?: string | null })?.full_name?.trim() || email.split("@")[0] || "My"}’s workspace`

    const slug = await uniqueSlug(supabase, name)

    const { data: company, error: companyError } = await supabase
      .from("companies")
      .insert({ owner_id: userId, name, slug, type: "agency" })
      .select("id, owner_id, name, slug, type, address, phone, website, logo_url, created_at")
      .single()

    if (companyError) {
      return dbError("app/api/company/workspace/route.ts", companyError, 500)
    }

    // The owner's own name, for the membership row and for the
    // conversations the workspace starts with.
    const ownerName =
      (safeProfile as { full_name?: string | null })?.full_name?.trim() ||
      email.split("@")[0] ||
      "Owner"

    // The owner is a member of their own company. The row exists so
    // that allocation, tasks and events have somebody to point at,
    // and so the directory is not empty on the first visit.
    const { error: memberError } = await supabase.from("team_members").insert({
      company_id: company.id,
      user_id: userId,
      name: ownerName,
      email: email || `${userId}@workspace.local`,
      role: "admin",
      status: "active",
      accepted_at: new Date().toISOString(),
    })

    if (memberError) {
      // The company exists; the membership row did not land. Report
      // it, but do not roll the company back -- a half-built
      // workspace is recoverable, a lost company is not.
      console.error("[company/workspace] could not create the owner membership", memberError)
    }

    // Every workspace starts with the same three conversations. A
    // company with no channels is a company with nowhere to talk.
    //
    // The chat tables may not be installed yet, and a company without
    // chat is still a company. Log it and carry on.
    const { error: channelError } = await supabase.from("company_channels").insert([
      {
        company_id: company.id,
        slug: "general",
        name: "General",
        kind: "company",
        created_by: userId,
        created_by_name: ownerName,
      },
      {
        company_id: company.id,
        slug: "maintenance",
        name: "Maintenance",
        kind: "company",
        created_by: userId,
        created_by_name: ownerName,
      },
      {
        company_id: company.id,
        slug: "finance",
        name: "Finance",
        kind: "company",
        created_by: userId,
        created_by_name: ownerName,
      },
    ])

    if (channelError) {
      console.error("[company/workspace] could not create the chat channels", channelError)
    }

    return NextResponse.json({ company, created: true })
  } catch (e) {
    if (e instanceof CompanyAuthError) {
      return errorResponse(e.message, e.status)
    }
    return dbError("app/api/company/workspace/route.ts", e, 500)
  }
})

/**
 * A slug that is unique across companies.
 *
 * The slug is a URL handle and a uniqueness key, so a collision has
 * to be resolved rather than reported. A short random suffix is
 * enough -- a human is never going to read it.
 */
async function uniqueSlug(supabase: any, name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "workspace"

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 7)}`
    const { data } = await supabase
      .from("companies")
      .select("id")
      .eq("slug", candidate)
      .maybeSingle()
    if (!data) return candidate
  }

  return `${base}-${Date.now().toString(36)}`
}
