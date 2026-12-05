/**
 * Company schema detection.
 *
 * The company workspace is installed by a patch, not by the app. Until
 * that patch has been applied to a database, the tables are missing and
 * every query against them fails.
 *
 * The previous behaviour was to catch that failure and report it as
 * "you do not have a company yet" with a link to Settings. That is
 * how a schema problem ended up looking like a settings problem, and
 * why the whole company workspace looked like it had been wasted.
 *
 * This module separates the two:
 *
 *   - the SCHEMA is missing   → tell the operator exactly which patch
 *                               to run, and do not send them to Settings
 *   - the WORKSPACE is missing → offer to create it, in place
 *
 * Both are ordinary states, not errors.
 */
import type { SupabaseClient } from "@supabase/supabase-js"

/** The operations patch creates the company and team foundation. */
export const OPERATIONS_PATCH_ID = "p_2026_10_001"
export const OPERATIONS_PATCH_FILE = "10-operations-module.sql"

/** The patch that installs the company workspace. */
export const COMPANY_PATCH_ID = "p_2026_11_006"
export const COMPANY_PATCH_FILE = "26-company-directory.sql"

/** The patch that installs allocation — the people/landlord spine. */
export const PLATFORM_PATCH_ID = "p_2026_12_001"
export const PLATFORM_PATCH_FILE = "27-company-platform.sql"

/** The patch that installs chat — channels, messages, read cursors. */
export const CHAT_PATCH_ID = "p_2026_12_002"
export const CHAT_PATCH_FILE = "28-company-chat.sql"

/** One table and the columns the app reads from it. */
export interface SchemaRequirement {
  table: string
  columns: string[]
}

/**
 * Everything the company section touches.
 *
 * The column list matters as much as the table list: the company
 * workspace was installed in two patches, and a database can have the
 * tables but not the later columns (team_members gained department,
 * job_title, avatar_url, phone, status and last_seen_at in the
 * company patch). A table-only check would call that database healthy.
 */
/** Tables and columns supplied by the operations foundation (patch 10). */
export const OPERATIONS_SCHEMA_REQUIREMENTS: SchemaRequirement[] = [
  { table: "companies", columns: ["id", "owner_id", "name", "slug", "type", "address", "phone", "website", "logo_url", "created_at"] },
  { table: "team_members", columns: ["id", "company_id", "user_id", "name", "email", "role", "invited_at", "accepted_at"] },
]

/** Tables and columns added by the company directory patch (26). */
export const COMPANY_SCHEMA_REQUIREMENTS: SchemaRequirement[] = [
  {
    table: "team_members",
    columns: ["id", "company_id", "department", "job_title", "phone", "avatar_url", "status", "last_seen_at"],
  },
  { table: "company_invitations", columns: ["id", "company_id", "email", "name", "role", "department", "job_title", "token_hash", "invited_by", "invited_by_name", "expires_at", "accepted_at", "accepted_by", "revoked_at", "status", "created_at"] },
  { table: "company_presence", columns: ["company_id", "user_id", "status", "last_heartbeat_at"] },
  { table: "company_events", columns: ["id", "company_id", "title", "description", "starts_at", "ends_at", "type", "property_id", "location", "created_by", "created_by_name", "visibility", "created_at", "updated_at"] },
]

/**
 * The tables the ALLOCATION surface needs on top of the workspace.
 *
 * They are kept separate so that a database with the workspace but not
 * the platform still gets a working directory. Blocking the whole
 * company section because one allocation table is missing would be
 * the same mistake as blocking it because one column is missing.
 */
export const ALLOCATION_SCHEMA_REQUIREMENTS: SchemaRequirement[] = [
  { table: "team_members", columns: ["id", "company_id", "capacity_units"] },
  { table: "managed_landlords", columns: ["id", "company_id", "user_id", "name", "slug", "units", "contact_email", "contact_phone", "manager", "revenue_share", "notes", "status", "onboarded_at", "lead_member_id", "contact_role"] },
  { table: "landlord_assignments", columns: ["id", "company_id", "landlord_id", "member_id", "role"] },
  { table: "company_tasks", columns: ["id", "company_id", "title", "status", "due_at"] },
]

/**
 * The tables the CHAT surface needs.
 *
 * Chat is a separate patch again, and a separate surface, so a
 * database with the workspace but without chat still gets a working
 * directory — and a database with chat but without the workspace is
 * told to run the workspace patch first, because chat leans on the
 * company_role / is_company_member helpers that patch creates.
 */
export const CHAT_SCHEMA_REQUIREMENTS: SchemaRequirement[] = [
  { table: "company_channels", columns: ["id", "company_id", "slug", "name", "kind", "is_archived"] },
  { table: "company_messages", columns: ["id", "company_id", "channel_id", "body", "mention_member_ids", "deleted_at"] },
  { table: "company_channel_reads", columns: ["channel_id", "member_id", "last_read_at"] },
]

/** The tables the platform patch installs. */
const PLATFORM_TABLES = new Set(["landlord_assignments", "company_tasks"])

/** The tables the chat patch installs. */
const CHAT_TABLES = new Set([
  "company_channels",
  "company_messages",
  "company_channel_reads",
])

export interface SchemaProblem {
  table: string
  /** Columns the app needs but the database does not have. */
  missingColumns: string[]
  /** True when the table itself does not exist. */
  missingTable: boolean
}

export interface CompanySchemaStatus {
  installed: boolean
  problems: SchemaProblem[]
  /** The patch that fixes the problems, when we know it. */
  patchId: string | null
  patchFile: string | null
  /**
   * Every patch that has to be applied, in order.
   *
   * The platform patch depends on the workspace patch — it uses the
   * SECURITY DEFINER helpers that the workspace patch creates — so
   * the order matters and is not a suggestion.
   */
  patches: { id: string; file: string }[]
}

/**
 * PostgREST's code for "no such table" and "no such column".
 *
 * 42P01 / PGRST205 — relation does not exist.
 * 42703 / PGRST204 — column does not exist.
 *
 * Anything else (a permission error, a network failure) is NOT a schema
 * problem and must not be reported as one.
 */
export function isMissingTableError(error: unknown): boolean {
  const candidate = error as { code?: string; message?: string } | null
  if (!candidate) return false
  return (
    candidate.code === "42P01" ||
    candidate.code === "PGRST205" ||
    /relation .* does not exist|table .* not found|could not find the table/i.test(candidate.message || "")
  )
}

export function isMissingColumnError(error: unknown): boolean {
  const candidate = error as { code?: string; message?: string } | null
  if (!candidate) return false
  return (
    candidate.code === "42703" ||
    candidate.code === "PGRST204" ||
    /column .* does not exist|could not find the column/i.test(candidate.message || "")
  )
}

/**
 * Which of the required columns are missing from a table.
 *
 * PostgREST reports a bad column as PGRST204 and names the column in
 * the message. The name is parsed out so the operator is told which
 * column, not just that something is wrong.
 */
function missingColumnsFrom(error: unknown, required: string[]): string[] {
  const message =
    (error as { message?: string } | null)?.message ?? ""
  // PostgREST names the column it could not find: "Could not find the
  // 'department' column of 'team_members' in the schema cache".
  const named = required.filter((column) => message.includes(column))
  // A column error that does not name any of the required columns still
  // means the table is not usable — report all of them as suspect.
  return named.length > 0 ? named : required
}

/**
 * Check every table the company section needs.
 *
 * A row-level-security denial is NOT a problem: PostgREST returns an
 * empty result with no error, and an empty result still means the table
 * and its columns exist. Only a missing table or a missing column is a
 * problem.
 */
export async function detectCompanySchema(
  supabase: SupabaseClient,
  options: { requireAllocation?: boolean; requireChat?: boolean } = {},
): Promise<CompanySchemaStatus> {
  const problems: SchemaProblem[] = []

  const requirements = [
    ...OPERATIONS_SCHEMA_REQUIREMENTS,
    ...COMPANY_SCHEMA_REQUIREMENTS,
    ...(options.requireAllocation ? ALLOCATION_SCHEMA_REQUIREMENTS : []),
    ...(options.requireChat ? CHAT_SCHEMA_REQUIREMENTS : []),
  ]

  for (const requirement of requirements) {
    let error: unknown = null
    try {
      const { error: probeError } = await supabase
        .from(requirement.table)
        .select(requirement.columns.join(","))
        .limit(1)
      error = probeError
    } catch (e) {
      error = e
    }

    if (!error) continue

    if (isMissingTableError(error)) {
      problems.push({
        table: requirement.table,
        missingColumns: requirement.columns,
        missingTable: true,
      })
      continue
    }

    if (isMissingColumnError(error)) {
      problems.push({
        table: requirement.table,
        missingColumns: missingColumnsFrom(error, requirement.columns),
        missingTable: false,
      })
    }
  }

  if (problems.length === 0) {
    return {
      installed: true,
      problems: [],
      patchId: null,
      patchFile: null,
      patches: [],
    }
  }

  // Each patch owns a different set of tables. The order below is
  // the order the patches have to be applied in: the workspace patch
  // first, because the platform and chat patches use the SECURITY
  // DEFINER helpers it creates.
  const needsOperations = problems.some((problem) =>
    OPERATIONS_SCHEMA_REQUIREMENTS.some((requirement) => requirement.table === problem.table) ||
    problem.table === "managed_landlords",
  )
  const needsCompany = problems.some((problem) => {
    if (OPERATIONS_SCHEMA_REQUIREMENTS.some((requirement) => requirement.table === problem.table &&
      requirement.columns.some((column) => problem.missingColumns.includes(column)))) {
      const companyRequirement = COMPANY_SCHEMA_REQUIREMENTS.find((requirement) => requirement.table === problem.table)
      if (!companyRequirement) return false
      if (problem.missingTable) return true
      if (problem.missingColumns.every((column) => !companyRequirement.columns.includes(column))) return false
    }
    if (problem.table === "managed_landlords") return false
    if (PLATFORM_TABLES.has(problem.table) || CHAT_TABLES.has(problem.table)) return false
    if (problem.table === "team_members" && problem.missingColumns.every((column) => column === "capacity_units")) return false
    return true
  })
  const needsPlatform = problems.some(
    (problem) => PLATFORM_TABLES.has(problem.table) ||
      (problem.table === "managed_landlords" && (problem.missingTable || problem.missingColumns.some((column) => ["lead_member_id", "contact_role"].includes(column)))) ||
      (problem.table === "team_members" && problem.missingColumns.includes("capacity_units")),
  )
  const needsChat = problems.some((problem) => CHAT_TABLES.has(problem.table))

  const patches: { id: string; file: string }[] = []
  if (needsOperations) patches.push({ id: OPERATIONS_PATCH_ID, file: OPERATIONS_PATCH_FILE })
  if (needsCompany) patches.push({ id: COMPANY_PATCH_ID, file: COMPANY_PATCH_FILE })
  if (needsPlatform) patches.push({ id: PLATFORM_PATCH_ID, file: PLATFORM_PATCH_FILE })
  if (needsChat) patches.push({ id: CHAT_PATCH_ID, file: CHAT_PATCH_FILE })

  return {
    installed: false,
    problems,
    patchId: patches[0]?.id ?? null,
    patchFile: patches[0]?.file ?? null,
    patches,
  }
}

/**
 * The command that installs one missing patch.
 *
 * `patch_ids` are patch IDS (`p_2026_11_006`), not file names. The
 * runner matches them against the patch log, so a file name filters
 * every patch out and the command returns success having done
 * nothing -- which looks exactly like "the patch applied but the
 * tables still are not there".
 *
 * The secret is never embedded here. The operator sets
 * MIGRATION_SECRET in the deployment environment.
 */
export function patchCommand(patchId: string): string {
  // bower.africa is a future domain, not the current deployment. Never
  // send a migration secret to it just because an old env var points there.
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim()
  let origin = "https://v0-bower-startup.vercel.app"

  if (configuredOrigin) {
    try {
      const hostname = new URL(configuredOrigin).hostname.toLowerCase()
      const isFutureBowerDomain =
        hostname === "bower.africa" || hostname.endsWith(".bower.africa")
      if (!isFutureBowerDomain) origin = configuredOrigin.replace(/\/$/, "")
    } catch {
      // Keep the known current deployment when a malformed URL is configured.
    }
  }

  return `curl -X POST "${origin}/api/migrations/run" \\
  -H "x-migration-secret: $MIGRATION_SECRET" \\
  -H "content-type: application/json" \\
  -d '{"patch_ids":["${patchId}"]}'`
}
