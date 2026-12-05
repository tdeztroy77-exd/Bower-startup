import { describe, expect, it } from "vitest"
import {
  detectCompanySchema,
  isMissingColumnError,
  isMissingTableError,
} from "@/lib/company/schema"

/**
 * Schema detection.
 *
 * The company section was unreachable because a missing table was
 * reported as "you have no company" and answered with a link to
 * Settings. These tests pin the distinction, because the distinction
 * is the whole fix.
 */

/** A stand-in for the Supabase client that answers with one error per table. */
function fakeSupabase(errors: Record<string, unknown>) {
  return {
    from(table: string) {
      return {
        select() {
          return {
            limit() {
              return Promise.resolve({ data: null, error: errors[table] ?? null })
            },
          }
        },
      }
    },
  } as any
}

describe("error classification", () => {
  it("recognises a missing table", () => {
    expect(isMissingTableError({ code: "42P01" })).toBe(true)
    expect(isMissingTableError({ code: "PGRST205" })).toBe(true)
    expect(isMissingTableError({ message: "relation public.team_members does not exist" })).toBe(true)
  })

  it("recognises a missing column", () => {
    expect(isMissingColumnError({ code: "42703" })).toBe(true)
    expect(isMissingColumnError({ code: "PGRST204" })).toBe(true)
  })

  it("does not mistake an ordinary failure for a schema problem", () => {
    expect(isMissingTableError({ code: "42501", message: "permission denied" })).toBe(false)
    expect(isMissingColumnError({ code: "57014", message: "statement timeout" })).toBe(false)
    expect(isMissingTableError(null)).toBe(false)
  })
})

describe("detectCompanySchema", () => {
  it("reports a healthy database", async () => {
    const status = await detectCompanySchema(fakeSupabase({}))
    expect(status.installed).toBe(true)
    expect(status.problems).toEqual([])
  })

  it("reports the missing table", async () => {
    const status = await detectCompanySchema(
      fakeSupabase({ team_members: { code: "42P01", message: "relation does not exist" } }),
    )
    expect(status.installed).toBe(false)
    expect(status.problems.some((p) => p.table === "team_members" && p.missingTable)).toBe(true)
    expect(status.patchId).toBe("p_2026_11_006")
  })

  it("reports the missing column by name", async () => {
    const status = await detectCompanySchema(
      fakeSupabase({
        team_members: {
          code: "PGRST204",
          message:
            "Could not find the department column of team_members in the schema cache",
        },
      }),
    )
    expect(status.installed).toBe(false)
    const problem = status.problems.find((p) => p.table === "team_members")
    expect(problem?.missingTable).toBe(false)
    expect(problem?.missingColumns).toEqual(["department"])
  })

  it("points at the platform patch when only the allocation tables are missing", async () => {
    const status = await detectCompanySchema(
      fakeSupabase({ landlord_assignments: { code: "42P01", message: "relation does not exist" } }),
      { requireAllocation: true },
    )
    expect(status.installed).toBe(false)
    expect(status.patchId).toBe("p_2026_12_001")
    expect(status.patches.map((patch) => patch.id)).toEqual(["p_2026_12_001"])
  })

  it("lists both patches in the order they have to be applied", async () => {
    const status = await detectCompanySchema(
      fakeSupabase({
        team_members: { code: "42P01", message: "relation does not exist" },
        landlord_assignments: { code: "42P01", message: "relation does not exist" },
      }),
      { requireAllocation: true },
    )
    expect(status.patches.map((patch) => patch.id)).toEqual([
      "p_2026_11_006",
      "p_2026_12_001",
    ])
  })

  it("keeps the people surface working on a half-patched database", async () => {
    // The directory only needs the workspace patch. One missing
    // allocation table must not take the whole company section down.
    const status = await detectCompanySchema(
      fakeSupabase({ landlord_assignments: { code: "42P01", message: "relation does not exist" } }),
    )
    expect(status.installed).toBe(true)
    expect(status.problems).toEqual([])
  })

  it("ignores a permission error", async () => {
    const status = await detectCompanySchema(
      fakeSupabase({ team_members: { code: "42501", message: "permission denied" } }),
    )
    expect(status.installed).toBe(true)
  })
})

describe("detectCompanySchema — chat", () => {
  it("points at the chat patch when only the chat tables are missing", async () => {
    const status = await detectCompanySchema(
      fakeSupabase({ company_channels: { code: "42P01", message: "relation does not exist" } }),
      { requireChat: true },
    )
    expect(status.installed).toBe(false)
    expect(status.patchId).toBe("p_2026_12_002")
    expect(status.patches.map((patch) => patch.id)).toEqual(["p_2026_12_002"])
  })

  it("keeps the people surface working on a database without chat", async () => {
    // One missing chat table must not take the directory down: chat is
    // a separate surface and a separate patch.
    const status = await detectCompanySchema(
      fakeSupabase({ company_channels: { code: "42P01", message: "relation does not exist" } }),
    )
    expect(status.installed).toBe(true)
    expect(status.problems).toEqual([])
  })

  it("lists the chat patch after the workspace patch", async () => {
    // Chat leans on the helpers the workspace patch creates, so the
    // order is not a suggestion.
    const status = await detectCompanySchema(
      fakeSupabase({
        team_members: { code: "42P01", message: "relation does not exist" },
        company_messages: { code: "42P01", message: "relation does not exist" },
      }),
      { requireChat: true },
    )
    expect(status.patches.map((patch) => patch.id)).toEqual([
      "p_2026_11_006",
      "p_2026_12_002",
    ])
  })
})
