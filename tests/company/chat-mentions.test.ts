import { describe, expect, it } from "vitest"
import { resolveMentions } from "@/lib/company/mentions"

/**
 * Mention resolution.
 *
 * A mention produces a notification, so resolving one wrongly is not a
 * cosmetic bug: it tells somebody they were named in a conversation they
 * were never part of, or misses the person who was. Every rule below is
 * a decision somebody could disagree with, so they are asserted.
 */

const members = [
  { id: "m-1", name: "Ada Kamau" },
  { id: "m-2", name: "Joseph Mutiso" },
  { id: "m-3", name: "Wanjiru Njeri" },
]

describe("resolveMentions", () => {
  it("resolves a first name", () => {
    const out = resolveMentions("Can you check Kilimani Court, @ada?", members)
    expect(out.ids).toEqual(["m-1"])
    expect(out.names).toEqual(["ada"])
  })

  it("resolves a full name written without a space", () => {
    const out = resolveMentions("cc @adakamau", members)
    expect(out.ids).toEqual(["m-1"])
  })

  it("is case insensitive", () => {
    expect(resolveMentions("@ADA", members).ids).toEqual(["m-1"])
    expect(resolveMentions("@Ada", members).ids).toEqual(["m-1"])
  })

  it("mentions nobody when the name is ambiguous", () => {
    const two = [
      ...members,
      { id: "m-4", name: "Sam Ochieng" },
      { id: "m-5", name: "Sam Kibe" },
    ]
    expect(resolveMentions("cc @sam", two).ids).toEqual([])
  })

  it("still reaches the right person when two people share a first name", () => {
    const two = [
      ...members,
      { id: "m-4", name: "Sam Kibe" },
      { id: "m-5", name: "Sam Ochieng" },
    ]
    expect(resolveMentions("cc @sam", two).ids).toEqual([])
    expect(resolveMentions("cc @samkibe", two).ids).toEqual(["m-4"])
  })

  it("ignores an email address in the body", () => {
    const out = resolveMentions("mail ada@example.com about it", members)
    expect(out.ids).toEqual([])
  })

  it("finds two mentions in one message", () => {
    const out = resolveMentions("@ada and @joseph please", members)
    expect(out.ids).toEqual(["m-1", "m-2"])
  })

  it("mentions a person once, not twice", () => {
    const out = resolveMentions("@ada @ada", members)
    expect(out.ids).toEqual(["m-1"])
  })

  it("never mentions the author", () => {
    const out = resolveMentions("@ada", members, { excludeId: "m-1" })
    expect(out.ids).toEqual([])
  })

  it("ignores a name nobody matches", () => {
    expect(resolveMentions("cc @nobody", members).ids).toEqual([])
  })

  it("handles an empty body", () => {
    expect(resolveMentions("", members).ids).toEqual([])
  })

  it("handles a body with no members to match", () => {
    expect(resolveMentions("@ada", []).ids).toEqual([])
  })
})
