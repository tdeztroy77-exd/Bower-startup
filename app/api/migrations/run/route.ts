import { timingSafeEqualString } from "@/lib/api/secure-compare"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { neonConfigured, getDb } from "@/lib/db/neon"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { splitSqlStatements } from "@/lib/sql/split-statements"
import { PATCH_LOG, describePatches } from "@/lib/system"
import { readFile } from "node:fs/promises"
import path from "node:path"

export const runtime = "nodejs"

/**
 * POST /api/migrations/run
 *
 * Server-side patch runner. Walks the patch log, applies any patch that
 * is not recorded in the `patches` table yet. Idempotent - running twice
 * is a no-op. Production requests MUST include a secret header that
 * matches the `MIGRATION_SECRET` environment variable; signed-in
 * fallback is dev-only.
 *
 * The secret header is a soft check; the real security is that this
 * endpoint runs only on the host that owns the database. There is no
 * admin user - anyone with the secret can apply patches.
 */
const Schema = z.object({
  patch_ids: z.array(z.string()).optional(), // if provided, only these
  dry_run: z.boolean().optional(),
  record: z.boolean().default(true),
})

async function checkAccess(request: NextRequest): Promise<NextResponse | null> {
  const expected = process.env.MIGRATION_SECRET
  const got = request.headers.get("x-migration-secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "")

  // Fail CLOSED in production. This endpoint executes SQL against the live
  // database, so an unset MIGRATION_SECRET must never mean "allow all" -
  // that is the difference between a deploy gap and a public SQL endpoint.
  if (!expected) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "MIGRATION_SECRET must be configured in production" },
        { status: 503 },
      )
    }
    // Dev: still require a signed-in user, so the behaviour matches prod.
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    return user ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  if (expected && timingSafeEqualString(got, expected)) return null

  if (process.env.NODE_ENV !== "production") {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    return user ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 })
}

export async function POST(request: NextRequest) {
  const denied = await checkAccess(request)
  if (denied) return denied

  const body = (await request.json().catch(() => ({}))) as z.infer<typeof Schema>
  const parse = Schema.safeParse(body)
  if (!parse.success) {
    return NextResponse.json({ error: parse.error.issues[0]?.message ?? "Invalid input" }, { status: 400 })
  }

  const applied = new Set<string>()
  if (neonConfigured()) {
    try {
      const sql = getDb()
      const rows = (await (sql as any).unsafe(`select id from public.patches`)) as unknown as any[]
      for (const r of rows) applied.add(r.id)
    } catch {/* ignore */}
  } else {
    try {
      const supa = createServiceClient() ?? (await createClient())
      const { data } = await supa.from("patches").select("id")
      for (const r of data ?? []) applied.add(r.id)
    } catch {/* ignore */}
  }

  const targets = parse.data.patch_ids
    ? PATCH_LOG.filter((p) => parse.data.patch_ids!.includes(p.id))
    : PATCH_LOG

  if (parse.data.patch_ids && targets.length === 0) {
    return NextResponse.json(
      {
        error: "No patch in the log matches those ids. patch_ids are patch ids (p_2026_11_006), not file names.",
        log: describePatches(),
      },
      { status: 400 },
    )
  }

  const results: Array<{ id: string; status: "applied" | "skipped" | "failed"; error?: string }> = []
  for (const patch of targets) {
    if (applied.has(patch.id)) {
      results.push({ id: patch.id, status: "skipped" })
      continue
    }
    if (parse.data.dry_run) {
      results.push({ id: patch.id, status: "applied" })
      continue
    }
    try {
      await applyPatch(patch)
      results.push({ id: patch.id, status: "applied" })
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown"
      results.push({ id: patch.id, status: "failed", error: message })
    }
  }

  return NextResponse.json({ ok: true, results, log: describePatches() })
}

async function applyPatch(patch: { id: string; description: string; sql?: string; fn?: string }) {
  // Read the SQL file from /supabase-setup if referenced
  if (patch.sql) {
    const filePath = path.join(process.cwd(), "supabase-setup", patch.sql)
    const sqlText = await readFile(filePath, "utf8")
    if (neonConfigured()) {
      const sql = getDb()
      await (sql as any).unsafe(sqlText)
    } else {
      await applySupabaseSql(sqlText, patch.sql)
    }
  }

  // Record it in the patches table
  if (neonConfigured()) {
    const sql = getDb()
    await (sql as any).unsafe(
      `insert into public.patches (id, description, kind, sql, applied_by) values ($1, $2, $3, $4, 'migrator') on conflict (id) do nothing`,
      [patch.id, patch.description, "schema", patch.sql ?? null],
    )
    await (sql as any).unsafe(`select public.bump_schema_version($1)`, [patch.id])
  } else {
    const supa = createServiceClient() ?? (await createClient())
    await supa.from("patches").upsert({
      id: patch.id,
      description: patch.description,
      kind: "schema",
      sql: patch.sql ?? null,
      applied_by: "migrator",
    })
  }
}

/**
 * Run one patch file against a Supabase database.
 *
 * PostgREST cannot execute a script, so the file is split into
 * statements and each one goes through the `exec_sql` function (see
 * supabase-setup/00-admin-exec-sql.sql). The function is owned by the
 * database owner and granted to service_role only.
 *
 * The error names the statement number and quotes it, because a patch
 * that dies on statement 40 of 80 has to be diagnosable without
 * re-running the whole file by hand.
 */
async function applySupabaseSql(sqlText: string, file: string) {
  const supa = createServiceClient()
  if (!supa) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not configured, so the runner cannot write SQL. " +
      "Run " + file + " in the Supabase SQL editor instead.",
    )
  }

  const statements = splitSqlStatements(sqlText)
  for (let index = 0; index < statements.length; index += 1) {
    const statement = statements[index]
    const { error } = await supa.rpc("exec_sql", { p_sql: statement })
    if (error) {
      const preview =
        statement.length > 400 ? statement.slice(0, 400) + " ..." : statement
      throw new Error(
        "Statement " +
        (index + 1) +
        " of " +
        statements.length +
        " failed in " +
        file +
        ": " +
        error.message +
        "\n\n" +
        preview
      )
    }
  }
}
