/**
 * Allocation: who is answerable for what, and whether that is fair.
 *
 * This is the arithmetic behind the company section. A landlord under
 * management is not a line on a report -- it is a portfolio somebody
 * carries, with a workload that can be measured and rebalanced.
 *
 * Pure functions, no I/O. The API, the board and the tests all read
 * from this file so a rule can never drift between the screen and the
 * server.
 *
 * Two questions are kept deliberately separate:
 *
 *   load    -- how many units a person is carrying right now.
 *   capacity-- how many units a person is expected to carry.
 *
 * Capacity is a CEILING, not a target. Somebody at 90% is healthy.
 * Somebody at 130% is the reason the rebalance button exists.
 */
import type { CompanyRole } from "./types"

/** Used when a member has not set their own ceiling. */
export const DEFAULT_CAPACITY_UNITS = 40

/** The role an assignment plays. */
export type AssignmentRole = "lead" | "support"

/** The minimum a person carries to be eligible for new work. */
export const ELIGIBLE_ROLES: CompanyRole[] = ["admin", "manager", "agent"]

export interface AllocationMember {
  id: string
  name: string
  role: CompanyRole
  status?: string | null
  /** Units this person expects to carry. Null means "use the default". */
  capacity_units?: number | null
}

export interface AllocationLandlord {
  id: string
  name: string
  units: number
  revenue_share?: number | null
  status?: string | null
  contact_email?: string | null
  contact_phone?: string | null
}

export interface AllocationAssignment {
  id: string
  landlord_id: string
  member_id: string
  role: AssignmentRole
}

/** What one person is carrying. */
export interface MemberLoad {
  memberId: string
  /** Units carried as the lead on somebody else's portfolio. */
  units: number
  /** The ceiling. */
  capacity: number
  /** units / capacity. 1 means exactly at the ceiling. */
  ratio: number
  /** How many landlords this person leads. */
  landlords: number
  /** How many landlords this person helps on without leading. */
  supportCount: number
  /** True when the person is carrying more than their ceiling. */
  overCapacity: boolean
}

/** The ceiling for a member. */
export function capacityOf(member: AllocationMember): number {
  const raw = member.capacity_units
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw)
  return DEFAULT_CAPACITY_UNITS
}

/**
 * What one person is carrying.
 *
 * Only a LEAD assignment carries units. A support assignment is
 * presence, not capacity -- otherwise a person helping on six
 * portfolios would read as carrying six portfolios.
 */
export function loadOf(
  memberId: string,
  assignments: AllocationAssignment[],
  landlords: AllocationLandlord[],
): MemberLoad {
  const units = unitsCarried(memberId, assignments, landlords)
  return {
    memberId,
    units,
    capacity: DEFAULT_CAPACITY_UNITS,
    ratio: 0,
    landlords: ledCount(memberId, assignments),
    supportCount: supportCount(memberId, assignments),
    overCapacity: false,
  }
}

/**
 * The load of every member, keyed by member id.
 *
 * Capacity comes from the member record, so this is the only place
 * that knows a member has a ceiling.
 */
export function loadsFor(
  members: AllocationMember[],
  assignments: AllocationAssignment[],
  landlords: AllocationLandlord[],
): Map<string, MemberLoad> {
  const loads = new Map<string, MemberLoad>()

  for (const member of members) {
    const units = unitsCarried(member.id, assignments, landlords)
    const capacity = capacityOf(member)
    const ratio = capacity > 0 ? units / capacity : 0
    loads.set(member.id, {
      memberId: member.id,
      units,
      capacity,
      ratio,
      landlords: ledCount(member.id, assignments),
      supportCount: supportCount(member.id, assignments),
      overCapacity: ratio > 1,
    })
  }

  return loads
}

/** Units a member carries as the lead on somebody else's portfolio. */
export function unitsCarried(
  memberId: string,
  assignments: AllocationAssignment[],
  landlords: AllocationLandlord[],
): number {
  const byId = new Map(landlords.map((l) => [l.id, l]))
  let units = 0
  for (const assignment of assignments) {
    if (assignment.member_id !== memberId || assignment.role !== "lead") continue
    const landlord = byId.get(assignment.landlord_id)
    if (!landlord) continue
    units += Number(landlord.units || 0)
  }
  return units
}

/** How many landlords a member leads. */
export function ledCount(memberId: string, assignments: AllocationAssignment[]): number {
  return assignments.filter((a) => a.member_id === memberId && a.role === "lead").length
}

/** How many landlords a member supports. */
export function supportCount(memberId: string, assignments: AllocationAssignment[]): number {
  return assignments.filter((a) => a.member_id === memberId && a.role === "support").length
}

/** The assignments on one landlord. */
export function assignmentsForLandlord(
  landlordId: string,
  assignments: AllocationAssignment[],
): AllocationAssignment[] {
  return assignments.filter((a) => a.landlord_id === landlordId)
}

/** The lead on a landlord, if there is one. */
export function leadOf(
  landlordId: string,
  assignments: AllocationAssignment[],
): AllocationAssignment | null {
  return assignments.find((a) => a.landlord_id === landlordId && a.role === "lead") ?? null
}

/**
 * Who should carry this landlord?
 *
 * The rule is deliberately boring: the eligible person carrying the
 * least, relative to their ceiling. Relative, not absolute -- an agent
 * with a ceiling of 60 and 30 units is emptier than a clerk with a
 * ceiling of 20 and 15 units, even though the clerk has fewer units.
 *
 * Ties break on absolute units and then on name, so the same company
 * always gets the same answer. A suggestion that changes when the
 * page is reloaded is not a suggestion anybody trusts.
 *
 * The result carries an `overCapacity` flag rather than returning
 * null when the landlord is too big for anybody: a portfolio of 200
 * units still needs an owner, and the flag is what the board turns
 * into a warning.
 */
export function suggestAssignee(
  landlord: AllocationLandlord,
  members: AllocationMember[],
  loads: Map<string, MemberLoad>,
): { member: AllocationMember; load: MemberLoad; overCapacity: boolean } | null {
  const eligible = members.filter(
    (member) =>
      ELIGIBLE_ROLES.includes(member.role) &&
      (member.status ?? "active") === "active",
  )

  if (eligible.length === 0) return null

  const ranked = [...eligible].sort((a, b) => {
    const la = loads.get(a.id)
    const lb = loads.get(b.id)
    const ra = la?.ratio ?? 0
    const rb = lb?.ratio ?? 0
    if (ra !== rb) return ra - rb
    const ua = la?.units ?? 0
    const ub = lb?.units ?? 0
    if (ua !== ub) return ua - ub
    return a.name.localeCompare(b.name)
  })

  const member = ranked[0]
  const load = loads.get(member.id)
  if (!load) return null

  return {
    member,
    load,
    overCapacity: load.units + Number(landlord.units || 0) > load.capacity,
  }
}

/** A proposed move of one landlord from one person to another. */
export interface RebalanceMove {
  landlordId: string
  landlordName: string
  fromMemberId: string
  fromMemberName: string
  toMemberId: string
  toMemberName: string
  units: number
}

/**
 * Moves that would bring an over-capacity person back under their
 * ceiling.
 *
 * Only whole portfolios move. Splitting one landlord between two
 * people is possible in the data model but nobody in the field wants
 * to explain to a landlord that half their building is handled by
 * somebody else.
 *
 * The smallest portfolio a person leads is the one offered first --
 * it is the cheapest change that fixes the problem.
 */
export function rebalancePlan(
  members: AllocationMember[],
  assignments: AllocationAssignment[],
  landlords: AllocationLandlord[],
): RebalanceMove[] {
  const byId = new Map(members.map((m) => [m.id, m]))
  const landlordById = new Map(landlords.map((l) => [l.id, l]))
  const moves: RebalanceMove[] = []

  // Work on a copy: a move changes the loads for the next move.
  const working = assignments.map((a) => ({ ...a }))

  const over = members.filter((m) => {
    const load = loadsFor(members, working, landlords).get(m.id)
    return load ? load.overCapacity : false
  })

  for (const person of over) {
    const led = working
      .filter((a) => a.member_id === person.id && a.role === "lead")
      .map((a) => ({ assignment: a, landlord: landlordById.get(a.landlord_id) }))
      .filter((entry): entry is { assignment: AllocationAssignment; landlord: AllocationLandlord } => Boolean(entry.landlord))
      .sort((a, b) => Number(a.landlord.units || 0) - Number(b.landlord.units || 0))

    for (const entry of led) {
      const current = loadsFor(members, working, landlords).get(person.id)
      if (!current || !current.overCapacity) break

      const units = Number(entry.landlord.units || 0)
      if (units <= 0) continue

      const target = eligibleTarget(members, working, landlords, person.id, units)
      if (!target) continue

      moves.push({
        landlordId: entry.landlord.id,
        landlordName: entry.landlord.name,
        fromMemberId: person.id,
        fromMemberName: person.name,
        toMemberId: target.member.id,
        toMemberName: target.member.name,
        units,
      })

      entry.assignment.member_id = target.member.id
    }
  }

  void byId
  return moves
}

/**
 * The emptiest eligible person who can absorb the units without
 * going over their own ceiling.
 */
function eligibleTarget(
  members: AllocationMember[],
  assignments: AllocationAssignment[],
  landlords: AllocationLandlord[],
  excludeMemberId: string,
  units: number,
): { member: AllocationMember; load: MemberLoad } | null {
  const loads = loadsFor(members, assignments, landlords)

  const candidates = members.filter((member) => {
    if (member.id === excludeMemberId) return false
    if (!ELIGIBLE_ROLES.includes(member.role)) return false
    if ((member.status ?? "active") !== "active") return false
    const load = loads.get(member.id)
    if (!load) return false
    return load.units + units <= load.capacity
  })

  if (candidates.length === 0) return null

  candidates.sort((a, b) => {
    const la = loads.get(a.id)
    const lb = loads.get(b.id)
    const ra = la?.ratio ?? 0
    const rb = lb?.ratio ?? 0
    if (ra !== rb) return ra - rb
    const ua = la?.units ?? 0
    const ub = lb?.units ?? 0
    if (ua !== ub) return ua - ub
    return a.name.localeCompare(b.name)
  })

  const member = candidates[0]
  const load = loads.get(member.id)
  if (!load) return null
  return { member, load }
}

/**
 * A one-word summary of a load, for a chip.
 */
export function loadTone(ratio: number): "idle" | "busy" | "over" {
  if (ratio > 1) return "over"
  if (ratio >= 0.75) return "busy"
  return "idle"
}
