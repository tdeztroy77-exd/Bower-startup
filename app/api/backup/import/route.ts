import { NextResponse, type NextRequest } from "next/server"
import { withAuth } from "@/lib/api"
import { exportBackup, recordBackup, restoreBackup } from "@/lib/backup"
import { BackupPayloadSchema, RestoreOptionsSchema, backupFilename } from "@/lib/system"
import { BACKUP_SIZE_LIMIT, uploadBackup } from "@/lib/storage"

/**
 * POST /api/backup/import
 * Restore from a previously exported backup.
 *
 * Body: {
 *   payload: { ...BackupPayload },
 *   options?: {
 *     tables?: string[],
 *     on_conflict?: 'skip' | 'replace' | 'merge',
 *     dry_run?: boolean,
 *   }
 * }
 */
export const runtime = "nodejs"

export const POST = withAuth(async (request, { userId, supabase }) => {
  const body = (await request.json().catch(() => null)) as {
    payload?: unknown
    options?: unknown
  } | null
  if (!body?.payload) {
    return NextResponse.json({ error: "Missing payload" }, { status: 400 })
  }

  // Validate payload shape
  const parse = BackupPayloadSchema.safeParse(body.payload)
  if (!parse.success) {
    return NextResponse.json(
      {
        error: "Invalid backup file",
        issues: parse.error.issues.slice(0, 5).map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 },
    )
  }

  // Validate options
  const optionsParsed = body.options
    ? RestoreOptionsSchema.safeParse(body.options)
    : { success: true, data: RestoreOptionsSchema.parse({}) }
  if (!optionsParsed.success) {
    return NextResponse.json({ error: "Invalid restore options" }, { status: 400 })
  }

  let safetyBackupId: string | null = null

  // Preserve the current workspace before any restore writes begin.
  if (!optionsParsed.data.dry_run) {
    const current = await exportBackup(userId, undefined)
    const json = JSON.stringify(current, null, 2)
    const sizeBytes = new TextEncoder().encode(json).length
    let storageKind: "inline" | "storage" = "inline"
    let storagePath: string | null = null
    let inlinePayload: typeof current | null = current

    if (sizeBytes > BACKUP_SIZE_LIMIT) {
      const uploaded = await uploadBackup(userId, backupFilename("bower-pre-restore").replace(/\.json$/, ""), json)
      if (!uploaded.ok) {
        return NextResponse.json(
          { error: "A safety copy could not be stored. Restore was not started.", detail: uploaded.error },
          { status: 503 },
        )
      }
      storageKind = "storage"
      storagePath = uploaded.path
      inlinePayload = null
    }

    try {
      safetyBackupId = await recordBackup(userId, {
        label: `Before restore · ${new Date().toLocaleString("en-KE")}`,
        kind: "full",
        format: "json",
        size_bytes: sizeBytes,
        row_count: Object.values(current.counts).reduce((total, count) => total + count, 0),
        storage_kind: storageKind,
        storage_path: storagePath,
        payload: inlinePayload,
        metadata: {
          app_version: current.app_version,
          schema_version: current.schema_version,
          counts: current.counts,
          asset_count: current.assets?.length ?? 0,
          asset_bytes: current.assets?.reduce((total, asset) => total + asset.size_bytes, 0) ?? 0,
          purpose: "pre-restore-safety-copy",
        },
        source: "manual",
      })
    } catch (error) {
      console.error("[backup/import] safety copy could not be recorded", error)
      return NextResponse.json(
        { error: "A safety copy could not be recorded. Restore was not started." },
        { status: 503 },
      )
    }
  }

  const result = await restoreBackup(userId, parse.data, optionsParsed.data)
  const audit = await supabase.from("restore_runs").insert({
    user_id: userId,
    backup_id: safetyBackupId,
    status: result.status,
    before_counts: result.before_counts,
    after_counts: result.after_counts,
    tables_restored: result.tables_restored,
    error_message: result.errors?.map((entry) => `${entry.table}: ${entry.error}`).join("; ") ?? null,
    finished_at: new Date().toISOString(),
  })
  if (audit.error) console.error("[backup/import] restore audit could not be recorded", audit.error)

  const status = result.status === "success" ? 200 : result.status === "partial" ? 207 : 422
  return NextResponse.json({ ok: result.status === "success", result, safety_backup_id: safetyBackupId }, { status })
})