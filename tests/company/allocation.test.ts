import { describe, expect, it } from "vitest"
import {
  DEFAULT_CAPACITY_UNITS,
  capacityOf,
  loadsFor,
  rebalancePlan,
  suggestAssignee,
  unitsCarried,
  type AllocationAssignment,
  type AllocationLandlord,
  type AllocationMember,
} from "@/lib/company/allocation"

/**
 * The allocation arithmetic.
 *
 * These numbers decide whether a person gets handed a portfolio, so
 * they are asserted directly rather than through a route. The rules
 * under test:
 *
 *   - only a LEAD assignment carries units
 *   - capacity is a ceiling, and it is relative, not absolute
 *   - the suggestion is deterministic: the same company gets the same
 *     answer on every load, or nobody trusts it
 */

function member(overrides: Partial<AllocationMember> = {}): AllocationMember {
  return {
    id: "m-1",
    name: "Ada Kamau",
    role: "manager",
    status: "active",
    capacity_units: null,
    ...overrides,
  }
}

function landlord(overrides: Partial<AllocationLandlord> = {}): AllocationLandlord {
  return {
    id: "l-1",
    name: "Kilimani Court",
    units: 10,
    ...overrides,
  }
}

function assignment(overrides: Partial<AllocationAssignment> = {}): AllocationAssignment {
  return {
    id: "a-1",
    landlord_id: "l-1",
    member_id: "m-1",
    role: "lead",
    ...overrides,
  }
}

describe("capacity", () => {
  it("uses the member's own ceiling when it is set", () => {
    expect(capacityOf(member({ capacity_units: 60 }))).toBe(60)
  })

  it("falls back to the default when nobody set a ceiling", () => {
    expect(capacityOf(member({ capacity_units: null }))).toBe(DEFAULT_CAPACITY_UNITS)
  })

  it("treats zero and nonsense as unset rather than as no capacity", () => {
    expect(capacityOf(member({ capacity_units: 0 }))).toBe(DEFAULT_CAPACITY_UNITS)
    expect(capacityOf(member({ capacity_units: -5 }))).toBe(DEFAULT_CAPACITY_UNITS)
    expect(capacityOf(member({ capacity_units: Number.NaN }))).toBe(DEFAULT_CAPACITY_UNITS)
  })
})

describe("load", () => {
  const landlords = [
    landlord({ id: "l-1", units: 30 }),
    landlord({ id: "l-2", units: 10 }),
  ]

  const assignments = [
    assignment({ id: "a-1", landlord_id: "l-1", member_id: "m-1", role: "lead" }),
    assignment({ id: "a-2", landlord_id: "l-2", member_id: "m-1", role: "support" }),
  ]

  it("counts units only for a lead assignment", () => {
    expect(unitsCarried("m-1", assignments, landlords)).toBe(30)
  })

  it("reports the portfolio count and the support count separately", () => {
    const loads = loadsFor([member()], assignments, landlords)
    const load = loads.get("m-1")
    expect(load?.units).toBe(30)
    expect(load?.landlords).toBe(1)
    expect(load?.supportCount).toBe(1)
  })

  it("flags a person over their ceiling", () => {
    const loads = loadsFor(
      [member({ capacity_units: 20 })],
      assignments,
      landlords,
    )
    expect(loads.get("m-1")?.overCapacity).toBe(true)
    expect(loads.get("m-1")?.ratio).toBeCloseTo(1.5)
  })

  it("does not flag a person exactly at their ceiling", () => {
    const loads = loadsFor(
      [member({ capacity_units: 30 })],
      assignments,
      landlords,
    )
    expect(loads.get("m-1")?.overCapacity).toBe(false)
    expect(loads.get("m-1")?.ratio).toBe(1)
  })
})

describe("suggestAssignee", () => {
  const members = [
    member({ id: "ada", name: "Ada Kamau", role: "manager", capacity_units: 40 }),
    member({ id: "joseph", name: "Joseph Mutiso", role: "agent", capacity_units: 20 }),
    member({ id: "wanjiru", name: "Wanjiru Njeri", role: "agent", capacity_units: 40 }),
  ]

  it("picks the person with the most room RELATIVE to their ceiling", () => {
    const assignments = [
      assignment({ id: "a-1", landlord_id: "l-9", member_id: "ada", role: "lead" }),
      assignment({ id: "a-2", landlord_id: "l-9", member_id: "joseph", role: "lead" }),
    ]
    const landlords = [landlord({ id: "l-9", units: 10 })]
    const loads = loadsFor(members, assignments, landlords)

    // Ada carries 10 of 40 (25%), Joseph 10 of 20 (50%). Wanjiru is
    // empty, so the answer is Wanjiru — not Joseph, who has fewer
    // units but is further from his own ceiling.
    const suggestion = suggestAssignee(landlord({ id: "l-3", units: 5 }), members, loads)
    expect(suggestion?.member.id).toBe("wanjiru")
  })

  it("is deterministic when two people carry the same load", () => {
    const loads = loadsFor(members, [], [])
    const first = suggestAssignee(landlord({ id: "l-3", units: 5 }), members, loads)
    const second = suggestAssignee(landlord({ id: "l-3", units: 5 }), members, loads)
    expect(first?.member.id).toBe(second?.member.id)
    // Everyone is empty, so the tie breaks on the name.
    expect(first?.member.name).toBe("Ada Kamau")
  })

  it("flags a portfolio that is too big for anybody", () => {
    const loads = loadsFor(members, [], [])
    const suggestion = suggestAssignee(landlord({ id: "l-3", units: 500 }), members, loads)
    expect(suggestion).not.toBeNull()
    expect(suggestion?.overCapacity).toBe(true)
  })

  it("returns null when nobody is eligible", () => {
    const loads = loadsFor(members, [], [])
    const suggestion = suggestAssignee(
      landlord({ id: "l-3", units: 5 }),
      [member({ id: "clerk", role: "accountant" }), member({ id: "viewer", role: "viewer" })],
      loads,
    )
    expect(suggestion).toBeNull()
  })

  it("does not offer a suspended person", () => {
    const loads = loadsFor(members, [], [])
    const suggestion = suggestAssignee(
      landlord({ id: "l-3", units: 5 }),
      [member({ id: "ada", name: "Ada Kamau", status: "suspended" })],
      loads,
    )
    expect(suggestion).toBeNull()
  })
})

describe("rebalancePlan", () => {
  it("moves a portfolio off an over-capacity person", () => {
    const members = [
      member({ id: "joseph", name: "Joseph Mutiso", role: "agent", capacity_units: 25 }),
      member({ id: "wanjiru", name: "Wanjiru Njeri", role: "agent", capacity_units: 40 }),
    ]
    const landlords = [landlord({ id: "l-1", name: "Kilimani Court", units: 30 })]
    const assignments = [
      assignment({ id: "a-1", landlord_id: "l-1", member_id: "joseph", role: "lead" }),
    ]

    const moves = rebalancePlan(members, assignments, landlords)

    expect(moves).toHaveLength(1)
    expect(moves[0].landlordName).toBe("Kilimani Court")
    expect(moves[0].fromMemberId).toBe("joseph")
    expect(moves[0].toMemberId).toBe("wanjiru")
    expect(moves[0].units).toBe(30)
  })

  it("offers the SMALLEST portfolio first — it is the cheapest change", () => {
    const members = [
      member({ id: "joseph", name: "Joseph Mutiso", role: "agent", capacity_units: 35 }),
      member({ id: "wanjiru", name: "Wanjiru Njeri", role: "agent", capacity_units: 40 }),
    ]
    const landlords = [
      landlord({ id: "l-1", name: "Kilimani Court", units: 30 }),
      landlord({ id: "l-2", name: "Westlands Annex", units: 10 }),
    ]
    const assignments = [
      assignment({ id: "a-1", landlord_id: "l-1", member_id: "joseph", role: "lead" }),
      assignment({ id: "a-2", landlord_id: "l-2", member_id: "joseph", role: "lead" }),
    ]

    // Joseph carries 40 units against a ceiling of 35. Moving the
    // 10-unit portfolio is enough, and it is the smaller change.
    const moves = rebalancePlan(members, assignments, landlords)

    expect(moves).toHaveLength(1)
    expect(moves[0].landlordName).toBe("Westlands Annex")
    expect(moves[0].units).toBe(10)
  })

  it("keeps moving until the person is back under their ceiling", () => {
    const members = [
      member({ id: "joseph", name: "Joseph Mutiso", role: "agent", capacity_units: 5 }),
      member({ id: "wanjiru", name: "Wanjiru Njeri", role: "agent", capacity_units: 40 }),
    ]
    const landlords = [
      landlord({ id: "l-1", name: "Kilimani Court", units: 30 }),
      landlord({ id: "l-2", name: "Westlands Annex", units: 10 }),
    ]
    const assignments = [
      assignment({ id: "a-1", landlord_id: "l-1", member_id: "joseph", role: "lead" }),
      assignment({ id: "a-2", landlord_id: "l-2", member_id: "joseph", role: "lead" }),
    ]

    // 40 units against a ceiling of 5: one move is not enough, so the
    // plan keeps going until Joseph is under.
    const moves = rebalancePlan(members, assignments, landlords)
    expect(moves).toHaveLength(2)
    expect(moves.every((move) => move.fromMemberId === "joseph")).toBe(true)
  })

  it("proposes nothing when the load is fair", () => {
    const members = [member({ id: "ada", capacity_units: 40 })]
    const landlords = [landlord({ id: "l-1", units: 30 })]
    const assignments = [
      assignment({ id: "a-1", landlord_id: "l-1", member_id: "ada", role: "lead" }),
    ]
    expect(rebalancePlan(members, assignments, landlords)).toEqual([])
  })

  it("proposes nothing when nobody has room", () => {
    const members = [
      member({ id: "joseph", capacity_units: 5 }),
      member({ id: "wanjiru", capacity_units: 5 }),
    ]
    const landlords = [landlord({ id: "l-1", units: 30 })]
    const assignments = [
      assignment({ id: "a-1", landlord_id: "l-1", member_id: "joseph", role: "lead" }),
    ]
    expect(rebalancePlan(members, assignments, landlords)).toEqual([])
  })
})
