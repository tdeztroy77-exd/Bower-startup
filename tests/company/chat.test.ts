import { describe, expect, it } from "vitest"
import { can } from "@/lib/company/permissions"

/**
 * The chat permission matrix.
 *
 * Chat is the only surface in the workspace where a viewer reads but
 * does not write, and where an accountant writes but cannot run the
 * room. Both are deliberate, and both are asserted here so that a
 * later change to the matrix is a decision rather than an accident.
 */

describe("chat permissions", () => {
  it("lets every member read chat", () => {
    for (const role of ["admin", "manager", "agent", "accountant", "viewer"] as const) {
      expect(can(role, "read_chat")).toBe(true)
    }
  })

  it("lets everybody but a viewer post", () => {
    expect(can("admin", "post_message")).toBe(true)
    expect(can("manager", "post_message")).toBe(true)
    expect(can("agent", "post_message")).toBe(true)
    // An accountant is read-only on the calendar but may talk here.
    expect(can("accountant", "post_message")).toBe(true)
    expect(can("viewer", "post_message")).toBe(false)
  })

  it("lets only admins and managers run the channels", () => {
    expect(can("admin", "create_channel")).toBe(true)
    expect(can("manager", "create_channel")).toBe(true)
    expect(can("agent", "create_channel")).toBe(false)
    expect(can("admin", "manage_channel")).toBe(true)
    expect(can("manager", "manage_channel")).toBe(true)
    expect(can("agent", "manage_channel")).toBe(false)
  })

  it("reserves deletion for an admin", () => {
    expect(can("admin", "delete_channel")).toBe(true)
    expect(can("manager", "delete_channel")).toBe(false)
    expect(can("admin", "delete_any_message")).toBe(true)
    expect(can("manager", "delete_any_message")).toBe(false)
    expect(can("agent", "delete_any_message")).toBe(false)
  })
})
import {
  canPostMessage,
  channelSlug,
  groupMessagesByDay,
  isMentioned,
  unreadFor,
} from "@/lib/company/chat"

/**
 * The pure parts of chat.
 *
 * Unread is derived from the read cursor rather than counted, so these
 * tests are about arithmetic, not about a column somebody has to keep in
 * step.
 */

describe("unreadFor", () => {
  const base = {
    id: "x",
    company_id: "c",
    channel_id: "ch",
    author_name: "Ada",
    body: "hi",
  }

  it("counts nothing when there is no cursor and no messages", () => {
    expect(unreadFor([], null)).toBe(0)
  })

  it("counts every message when there is no cursor", () => {
    const messages = [
      { ...base, id: "1", created_at: "2026-12-01T10:00:00Z", deleted_at: null },
      { ...base, id: "2", created_at: "2026-12-01T11:00:00Z", deleted_at: null },
    ]
    expect(unreadFor(messages as any, null)).toBe(2)
  })

  it("counts only the messages newer than the cursor", () => {
    const messages = [
      { ...base, id: "1", created_at: "2026-12-01T10:00:00Z", deleted_at: null },
      { ...base, id: "2", created_at: "2026-12-01T12:00:00Z", deleted_at: null },
    ]
    expect(unreadFor(messages as any, "2026-12-01T11:00:00Z")).toBe(1)
  })

  it("does not count a deleted message", () => {
    const messages = [
      { ...base, id: "1", created_at: "2026-12-01T10:00:00Z", deleted_at: "2026-12-01T10:30:00Z" },
    ]
    expect(unreadFor(messages as any, null)).toBe(0)
  })

  it("ignores a message with an unreadable timestamp", () => {
    const messages = [{ ...base, id: "1", created_at: "not a date", deleted_at: null }]
    expect(unreadFor(messages as any, null)).toBe(0)
  })
})

describe("canPostMessage", () => {
  it("refuses a viewer", () => {
    expect(canPostMessage("viewer", { is_archived: false })).toBe(false)
  })

  it("refuses an archived channel even for an admin", () => {
    expect(canPostMessage("admin", { is_archived: true })).toBe(false)
  })

  it("lets an agent post in a live channel", () => {
    expect(canPostMessage("agent", { is_archived: false })).toBe(true)
  })

  it("lets an accountant post in a live channel", () => {
    expect(canPostMessage("accountant", { is_archived: false })).toBe(true)
  })
})

describe("channelSlug", () => {
  it("lowercases and dashes a name", () => {
    expect(channelSlug("Kilimani Court")).toBe("kilimani-court")
  })

  it("strips characters that cannot be in a slug", () => {
    expect(channelSlug("Rent & Rates!")).toBe("rent-rates")
  })

  it("falls back to a usable slug for an empty name", () => {
    expect(channelSlug("   ")).toBe("channel")
    expect(channelSlug("!!!")).toBe("channel")
  })

  it("is stable for the same name", () => {
    expect(channelSlug("Maintenance")).toBe(channelSlug("maintenance"))
  })
})

describe("groupMessagesByDay", () => {
  it("puts messages into day buckets", () => {
    const messages = [
      { id: "1", created_at: "2026-12-01T10:00:00Z" },
      { id: "2", created_at: "2026-12-01T11:00:00Z" },
      { id: "3", created_at: "2026-12-01T23:59:00Z" },
      { id: "4", created_at: "2026-12-02T11:00:00Z" },
    ]
    const groups = groupMessagesByDay(messages as any)
    expect(groups).toHaveLength(2)
    expect(groups[0].messages).toHaveLength(3)
    expect(groups[1].messages).toHaveLength(1)
  })

  it("returns nothing for an empty conversation", () => {
    expect(groupMessagesByDay([])).toEqual([])
  })
})

describe("isMentioned", () => {
  it("is true for a member the message names", () => {
    const message = { mention_member_ids: ["m-1", "m-2"] } as any
    expect(isMentioned(message, "m-2")).toBe(true)
  })

  it("is false for a member the message does not name", () => {
    const message = { mention_member_ids: ["m-1"] } as any
    expect(isMentioned(message, "m-3")).toBe(false)
  })

  it("is false when the row carries no mentions at all", () => {
    expect(isMentioned({ mention_member_ids: null } as any, "m-1")).toBe(false)
  })
})
