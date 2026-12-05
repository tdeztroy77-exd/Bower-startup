import { describe, expect, it } from "vitest"
import {
  applyFilter,
  collapseRepeats,
  eventLine,
  groupByDay,
  type ActivityItem,
} from "@/lib/notifications"

/**
 * The notification vocabulary.
 *
 * A feed is only scannable if every line has the same shape, so the
 * actor-action-object contract is asserted here.
 */

function item(overrides: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: "n-1",
    type: "role_changed",
    title: "Role changed",
    message: "Joseph is now a Manager",
    severity: "info",
    link: null,
    is_read: false,
    created_at: new Date().toISOString(),
    ...overrides,
  }
}

describe("eventLine", () => {
  it("splits a notification into actor, action and object", () => {
    const line = eventLine(item({ actor_name: "Ada Kamau" }))
    expect(line.actor).toBe("Ada Kamau")
    expect(line.action).toBe("Role changed")
    expect(line.object).toBe("Joseph is now a Manager")
  })

  it("has no actor for a system event", () => {
    const line = eventLine(item({ type: "lease_expiring" }))
    expect(line.actor).toBeNull()
    expect(line.action).toBe("Role changed")
  })

  it("survives a notification with no message", () => {
    const line = eventLine(item({ message: "" }))
    expect(line.object).toBeNull()
    expect(line.action).toBe("Role changed")
  })
})

describe("groupByDay", () => {
  it("puts today and yesterday in their own buckets", () => {
    const now = new Date()
    const yesterday = new Date(now)
    yesterday.setDate(now.getDate() - 1)

    const groups = groupByDay([
      item({ id: "a", created_at: now.toISOString() }),
      item({ id: "b", created_at: yesterday.toISOString() }),
    ])

    expect(groups.map((g) => g.day)).toEqual(["Today", "Yesterday"])
    expect(groups[0].items).toHaveLength(1)
  })

  it("keeps a day in one bucket", () => {
    const now = new Date()
    const groups = groupByDay([
      item({ id: "a", created_at: now.toISOString() }),
      item({ id: "b", created_at: now.toISOString() }),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].items).toHaveLength(2)
  })
})

describe("collapseRepeats", () => {
  const now = new Date()

  function at(minutesAgo: number) {
    return new Date(now.getTime() - minutesAgo * 60_000).toISOString()
  }

  it("collapses the same actor doing the same thing close together", () => {
    const collapsed = collapseRepeats([
      item({ id: "a", actor_user_id: "u-1", type: "role_changed", created_at: at(1) }),
      item({ id: "b", actor_user_id: "u-1", type: "role_changed", created_at: at(20) }),
      item({ id: "c", actor_user_id: "u-1", type: "role_changed", created_at: at(40) }),
    ])

    expect(collapsed).toHaveLength(1)
    expect(collapsed[0].count).toBe(3)
    expect(collapsed[0].item.id).toBe("a")
  })

  it("does not collapse different actors", () => {
    const collapsed = collapseRepeats([
      item({ id: "a", actor_user_id: "u-1", type: "role_changed", created_at: at(1) }),
      item({ id: "b", actor_user_id: "u-2", type: "role_changed", created_at: at(2) }),
    ])
    expect(collapsed).toHaveLength(2)
  })

  it("does not collapse different kinds of event by the same actor", () => {
    const collapsed = collapseRepeats([
      item({ id: "a", actor_user_id: "u-1", type: "role_changed", created_at: at(1) }),
      item({ id: "b", actor_user_id: "u-1", type: "event_created", created_at: at(2) }),
    ])
    expect(collapsed).toHaveLength(2)
  })

  it("does not collapse across a long gap", () => {
    const collapsed = collapseRepeats([
      item({ id: "a", actor_user_id: "u-1", type: "role_changed", created_at: at(1) }),
      item({ id: "b", actor_user_id: "u-1", type: "role_changed", created_at: at(60 * 24) }),
    ])
    expect(collapsed).toHaveLength(2)
  })

  it("does not collapse system events with no actor", () => {
    const collapsed = collapseRepeats([
      item({ id: "a", type: "lease_expired", created_at: at(1) }),
      item({ id: "b", type: "lease_expired", created_at: at(2) }),
    ])
    expect(collapsed).toHaveLength(2)
  })
})

describe("applyFilter", () => {
  const items = [
    item({ id: "a", type: "lease_expired", is_read: false, severity: "critical" }),
    item({ id: "b", type: "role_changed", is_read: true, severity: "info" }),
    item({ id: "c", type: "invite_accepted", is_read: false, severity: "info" }),
  ]

  it("returns everything for the all filter", () => {
    expect(applyFilter(items, "all")).toHaveLength(3)
  })

  it("returns only unread for the unread filter", () => {
    const filtered = applyFilter(items, "unread")
    expect(filtered.map((i) => i.id)).toEqual(["a", "c"])
  })

  it("keeps critical and unread events for the needs-you filter", () => {
    const filtered = applyFilter(items, "action")
    expect(filtered.map((i) => i.id)).toContain("a")
    expect(filtered.map((i) => i.id)).toContain("c")
    expect(filtered.map((i) => i.id)).not.toContain("b")
  })
})
