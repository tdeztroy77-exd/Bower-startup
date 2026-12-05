"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Check, Gauge, Loader2, Scale, UserPlus } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { PulseStrip, type PulseMetric } from "@/components/dashboard/pulse-strip"
import { Panel } from "@/components/dashboard/panel"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { avatarTint, initials } from "./tokens"

/* --------------------------------------------------------------------------
 * Types                                                                    
 * -------------------------------------------------------------------------- */

type MemberRow = {
  id: string
  name: string
  role: string
  department: string | null
  job_title: string | null
  avatar_url: string | null
  capacity_units: number | null
  units: number
  capacity: number
  ratio: number
  landlords: number
  support_count: number
  over_capacity: boolean
}

type LandlordRow = {
  id: string
  name: string
  units: number
  revenue_share: number | null
  status: string | null
  contact_email: string | null
  contact_phone: string | null
  lead_member_id: string | null
}

type AssignmentRow = {
  id: string
  landlord_id: string
  member_id: string
  role: "lead" | "support"
}

type SuggestionRow = {
  landlord_id: string
  landlord_name: string
  units: number
  member_id: string | null
  member_name: string | null
  over_capacity: boolean
}

type RebalanceMove = {
  landlord_id: string
  landlord_name: string
  from_member_id: string
  from_member_name: string
  to_member_id: string
  to_member_name: string
  units: number
}

type TaskRow = {
  id: string
  title: string
  status: string
  assignee_member_id: string | null
  due_at: string | null
}

type Payload = {
  landlords: LandlordRow[]
  assignments: AssignmentRow[]
  members: MemberRow[]
  tasks: TaskRow[]
  suggestions: SuggestionRow[]
  rebalance: RebalanceMove[]
  totals: { landlords: number; units: number; people: number; unassigned: number }
  viewer: { id: string; role: string; is_owner: boolean }
}

/* --------------------------------------------------------------------------
 * Small pieces                                                             
 * -------------------------------------------------------------------------- */

/**
 * How much of a person capacity is in use.
 *
 * The bar is a measurement, not decoration: it turns "Ada is busy" into
 * "Ada is carrying 34 of 40 units", which is a number somebody can
 * argue with.
 */
function LoadBar({ units, capacity, ratio }: { units: number; capacity: number; ratio: number }) {
  const tone = ratio > 1 ? "over" : ratio >= 0.75 ? "busy" : "idle"

  return (
    <div className="flex items-center gap-2">
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <span
          className={cn(
            "block h-full rounded-full transition-[width] duration-500 ease-spring",
            tone === "over" ? "bg-destructive" : tone === "busy" ? "bg-warning" : "bg-primary",
          )}
          style={{ width: Math.min(100, Math.round(ratio * 100)) + "%" }}
        />
      </span>
      <span className="shrink-0 text-[11px] tabular text-muted-foreground">
        {units}/{capacity}
      </span>
    </div>
  )
}

/**
 * A due date, short.
 *
 * `8 Dec` is what a person needs. `2026-12-08T09:00:00.000Z` is what the
 * database needs.
 */
function formatDue(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date)
}
function Person({ member, size = "sm" }: { member: MemberRow; size?: "sm" | "md" }) {
  const box = size === "md" ? "size-8 text-[11px]" : "size-6 text-[9px]"
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-bold",
        box,
        member.avatar_url
          ? "bg-muted text-foreground"
          : avatarTint(member.id),
      )}
      title={member.name}
    >
      {member.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={member.avatar_url} alt="" className="size-full rounded-full object-cover" />
      ) : (
        initials(member.name)
      )}
    </span>
  )
}

/* --------------------------------------------------------------------------
 * The board                                                                
 * -------------------------------------------------------------------------- */

/**
 * The allocation board.
 *
 * This is the company section's answer to "who is answerable for
 * what", and it is deliberately NOT a table of landlords with a
 * column called "manager" — that column existed before, as free
 * text, and it was never true.
 *
 * Three surfaces, in the order a manager actually asks the questions:
 *
 *   1. What has nobody holding it?   (and who has room)
 *   2. Who holds what?
 *   3. Is the load fair?
 *
 * The suggestion under an unowned landlord is the allocation
 * algorithm made visible: it names the person with the most room
 * relative to their ceiling, and says how much room they have left.
 */
export function AllocationBoard({ canAssign }: { canAssign: boolean }) {
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/company/allocation")
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        setError(body?.error || "The allocation board could not be loaded.")
        return
      }
      setData(await response.json())
      setError(null)
    } catch {
      setError("The allocation board could not be loaded.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function assign(landlordId: string, memberId: string, role: "lead" | "support") {
    setBusyId(landlordId)
    try {
      const response = await fetch("/api/company/allocation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ landlord_id: landlordId, member_id: memberId, role }),
      })
      if (response.ok) await load()
    } finally {
      setBusyId(null)
    }
  }

  async function unassign(assignmentId: string) {
    setBusyId(assignmentId)
    try {
      const response = await fetch("/api/company/allocation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignment_id: assignmentId }),
      })
      if (response.ok) await load()
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error) {
    return (
      <Panel title="Allocation">
        <p className="text-[13px] text-destructive">{error}</p>
      </Panel>
    )
  }

  if (!data) return null

  const memberById = new Map(data.members.map((m) => [m.id, m]))
  const leadOf = (landlordId: string) =>
    data.assignments.find((a) => a.landlord_id === landlordId && a.role === "lead") ?? null
  const supportOf = (landlordId: string) =>
    data.assignments.filter((a) => a.landlord_id === landlordId && a.role === "support")

  const overCapacity = data.members.filter((m) => m.over_capacity)
  // A task is open until somebody closes it. Cancelled work is not
  // outstanding -- it never was.
  const openTaskList = (data.tasks ?? []).filter(
    (task) => task.status !== "done" && task.status !== "cancelled",
  )
  const openTasks = openTaskList.length
  const suggestionsByLandlord = new Map(data.suggestions.map((s) => [s.landlord_id, s]))

  const metrics: PulseMetric[] = [
    { label: "Landlords", value: data.totals.landlords, hint: "under management" },
    { label: "Units", value: data.totals.units, hint: "carried" },
    { label: "People", value: data.totals.people, hint: "with access" },
    {
      label: "Unowned",
      value: data.totals.unassigned,
      hint: data.totals.unassigned === 0 ? "everything is held" : "need an owner",
    },
    {
      label: "Over capacity",
      value: overCapacity.length,
      hint: overCapacity.length === 0 ? "the load is fair" : "carrying too much",
    },
    {
      label: "Open tasks",
      value: openTasks,
      hint: openTasks === 0 ? "nothing outstanding" : "still to close",
    },
  ]

  return (
    <div className="space-y-5">
      <PulseStrip metrics={metrics} />

      {/* 1. Nobody owns it ------------------------------------------- */}
      {data.totals.unassigned > 0 ? (
        <Panel
          title="Nobody owns these yet"
          description="Each one is a portfolio somebody has to answer for. The suggestion names the person with the most room."
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-border/60">
            {data.landlords
              .filter((landlord) => !leadOf(landlord.id))
              .map((landlord) => {
                const suggestion = suggestionsByLandlord.get(landlord.id)
                const suggestedMember = suggestion?.member_id
                  ? memberById.get(suggestion.member_id)
                  : undefined

                return (
                  <li
                    key={landlord.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                  >
                    <div className="min-w-0 w-full sm:flex-1">
                      <p className="truncate text-[13.5px] font-medium text-foreground">
                        {landlord.name}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                        {landlord.units} units
                        {landlord.revenue_share
                          ? " · " + Number(landlord.revenue_share) + "% of portfolio"
                          : ""}
                      </p>
                    </div>

                    {suggestedMember ? (
                      <div className="flex min-w-0 items-center gap-2">
                        <Person member={suggestedMember} />
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-foreground">
                            {suggestedMember.name}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {suggestedMember.units} of {suggestedMember.capacity} units
                            {suggestion?.over_capacity ? " · still over" : " · has room"}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[12px] text-muted-foreground">
                        No one eligible to take it
                      </p>
                    )}

                    {canAssign && suggestedMember ? (
                      <Button
                        size="sm"
                        className="h-8 rounded-lg"
                        disabled={busyId === landlord.id}
                        onClick={() =>
                          void assign(landlord.id, suggestedMember.id, "lead")
                        }
                      >
                        {busyId === landlord.id ? (
                          <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                        ) : (
                          <UserPlus className="mr-1.5 size-3.5" />
                        )}
                        Assign
                      </Button>
                    ) : null}
                  </li>
                )
              })}
          </ul>
        </Panel>
      ) : null}

      {/* 2. Who holds what ------------------------------------------ */}
      <Panel
        title="Portfolios"
        description="Every landlord under management, and who is answerable for it."
        bodyClassName="p-0"
      >
        {data.landlords.length === 0 ? (
          <EmptyBlock
            icon={Scale}
            title="No landlords under management yet"
            description="Landlords appear here once they are on the company register."
          />
        ) : (
          <ul className="divide-y divide-border/60">
            {data.landlords.map((landlord) => {
              const lead = leadOf(landlord.id)
              const leadMember = lead ? memberById.get(lead.member_id) : undefined
              const supports = supportOf(landlord.id)

              return (
                <li
                  key={landlord.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                >
                  <div className="min-w-0 w-full sm:flex-1">
                    <p className="truncate text-[13.5px] font-medium text-foreground">
                      {landlord.name}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground">
                      <span className="tabular">{landlord.units} units</span>
                      {landlord.revenue_share ? (
                        <span aria-hidden>·</span>
                      ) : null}
                      {landlord.revenue_share ? (
                        <span className="tabular">
                          {Number(landlord.revenue_share)}% of portfolio
                        </span>
                      ) : null}
                      {landlord.contact_phone ? (
                        <span aria-hidden>·</span>
                      ) : null}
                      {landlord.contact_phone ? (
                        <span className="tabular">{landlord.contact_phone}</span>
                      ) : null}
                    </p>
                  </div>

                  {leadMember ? (
                    <div className="flex min-w-0 items-center gap-2">
                      <Person member={leadMember} />
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium text-foreground">
                          {leadMember.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {leadMember.units} of {leadMember.capacity} units
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12px] text-muted-foreground">Unowned</p>
                  )}

                  {supports.length > 0 ? (
                    <div className="flex -space-x-1.5">
                      {supports.map((assignment) => {
                        const member = memberById.get(assignment.member_id)
                        if (!member) return null
                        return (
                          <span key={assignment.id} className="ring-2 ring-card rounded-full">
                            <Person member={member} />
                          </span>
                        )
                      })}
                    </div>
                  ) : null}

                  {canAssign ? (
                    <AssignMenu
                      landlord={landlord}
                      members={data.members}
                      currentLeadId={lead?.member_id ?? null}
                      busy={busyId === landlord.id}
                      onAssign={(memberId, role) =>
                        void assign(landlord.id, memberId, role)
                      }
                      onUnassign={(assignmentId) => void unassign(assignmentId)}
                      leadAssignmentId={lead?.id ?? null}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

      {/* 3. What is on the pile ------------------------------------- */}
      <Panel
        title="Open tasks"
        description="Work that has an owner and has not been closed."
        bodyClassName="p-0"
      >
        {openTaskList.length === 0 ? (
          <EmptyBlock
            icon={Check}
            title="Nothing outstanding"
            description="Every task on the company board has been closed."
          />
        ) : (
          <ul className="divide-y divide-border/60">
            {openTaskList.map((task) => {
              const owner = task.assignee_member_id
                ? memberById.get(task.assignee_member_id)
                : undefined

              return (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                >
                  <div className="min-w-0 w-full sm:flex-1">
                    <p className="truncate text-[13.5px] font-medium text-foreground">
                      {task.title}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground">
                      <span
                        className={cn(
                          "capitalize",
                          task.status === "in_progress" && "text-primary",
                        )}
                      >
                        {task.status.replace("_", " ")}
                      </span>
                      {task.due_at ? (
                        <>
                          <span aria-hidden>·</span>
                          <span className="tabular">due {formatDue(task.due_at)}</span>
                        </>
                      ) : null}
                    </p>
                  </div>

                  {owner ? (
                    <div className="flex min-w-0 items-center gap-2">
                      <Person member={owner} />
                      <span className="truncate text-[12.5px] text-foreground">
                        {owner.name}
                      </span>
                    </div>
                  ) : (
                    <p className="text-[12px] text-muted-foreground">Unassigned</p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      {/* 4. Is the load fair? --------------------------------------- */}
      <Panel
        title="Who is carrying what"
        description="Units held against each person capacity. The bar is a measurement, not a mood."
        bodyClassName="p-0"
      >
        {data.members.length === 0 ? (
          <EmptyBlock
            icon={Gauge}
            title="No team members yet"
            description="Invite your team to see who is carrying what."
          />
        ) : (
          <ul className="divide-y divide-border/60">
            {[...data.members]
              .sort((a, b) => b.ratio - a.ratio || b.units - a.units)
              .map((member, index) => (
                <li
                  key={member.id}
                  className="flex items-center gap-3 px-4 py-3"
                  style={{ animationDelay: Math.min(index, 12) * 24 + "ms" }}
                >
                  <Person member={member} size="md" />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium text-foreground">
                      {member.name}
                    </p>
                    <p className="truncate text-[11.5px] text-muted-foreground">
                      {member.job_title || member.department || "No title"}
                      {member.landlords > 0
                        ? " · " + member.landlords + (member.landlords === 1 ? " portfolio" : " portfolios")
                        : " · no portfolios yet"}
                      {member.support_count > 0
                        ? " · supporting " + member.support_count
                        : ""}
                    </p>
                  </div>

                  <div className="hidden w-40 shrink-0 sm:block">
                    <LoadBar units={member.units} capacity={member.capacity} ratio={member.ratio} />
                  </div>

                  <div className="w-24 shrink-0 sm:hidden">
                    <LoadBar units={member.units} capacity={member.capacity} ratio={member.ratio} />
                  </div>

                  {member.over_capacity ? (
                    <span className="shrink-0 rounded-full bg-destructive/12 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                      Over
                    </span>
                  ) : null}
                </li>
              ))}
          </ul>
        )}
      </Panel>

      {/* 5. Rebalance ------------------------------------------------ */}
      {canAssign && data.rebalance.length > 0 ? (
        <Panel
          title="Rebalance"
          description="Moves that would bring an over-capacity person back under their ceiling."
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-border/60">
            {data.rebalance.map((move) => (
              <li key={move.landlord_id} className="flex items-center gap-3 px-4 py-3">
                <Scale className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.9} />
                <p className="min-w-0 flex-1 text-[13px] text-foreground">
                  Move{" "}
                  <span className="font-medium">{move.landlord_name}</span>
                  <span className="text-muted-foreground"> ({move.units} units) from </span>
                  <span className="font-medium">{move.from_member_name}</span>
                  <span className="text-muted-foreground"> to </span>
                  <span className="font-medium">{move.to_member_name}</span>
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  )
}

/**
 * Assign a landlord to somebody.
 *
 * The menu shows each candidate with their load, so the choice is
 * informed rather than a guess between eleven names.
 */
function AssignMenu({
  landlord,
  members,
  currentLeadId,
  leadAssignmentId,
  busy,
  onAssign,
  onUnassign,
}: {
  landlord: LandlordRow
  members: MemberRow[]
  currentLeadId: string | null
  leadAssignmentId: string | null
  busy: boolean
  onAssign: (memberId: string, role: "lead" | "support") => void
  onUnassign: (assignmentId: string) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 shrink-0 rounded-lg">
          {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
          {currentLeadId ? "Change" : "Assign"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-[11px] uppercase tracking-[0.1em]">
          Who carries this
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {members.length === 0 ? (
          <DropdownMenuItem disabled className="text-[13px]">
            No team members yet
          </DropdownMenuItem>
        ) : (
          members.map((member) => (
            <DropdownMenuItem
              key={member.id}
              className="flex items-center gap-2 text-[13px]"
              onSelect={() => onAssign(member.id, "lead")}
            >
              <Person member={member} />
              <span className="min-w-0 flex-1 truncate">{member.name}</span>
              <span className="shrink-0 text-[11px] tabular text-muted-foreground">
                {member.units}/{member.capacity}
              </span>
              {member.id === currentLeadId ? (
                <Check className="size-3.5 shrink-0 text-primary" />
              ) : null}
            </DropdownMenuItem>
          ))
        )}
        {currentLeadId && leadAssignmentId ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-[13px] text-destructive"
              onSelect={() => onUnassign(leadAssignmentId)}
            >
              Leave unowned
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
