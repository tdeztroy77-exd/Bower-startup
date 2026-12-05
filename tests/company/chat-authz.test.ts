import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { createFakeState, type FakeState } from "./_fake-supabase"

const { stateRef } = vi.hoisted(() => ({ stateRef: { current: null as any } }))

vi.mock("@/lib/supabase/server", async () => {
  const { createFakeSupabase } = await import("./_fake-supabase")
  return { createClient: async () => createFakeSupabase(stateRef.current) }
})

vi.mock("@/lib/supabase/service", async () => {
  const { createFakeSupabase } = await import("./_fake-supabase")
  return {
    createServiceClient: () => createFakeSupabase(stateRef.current),
    isServiceRoleConfigured: () => true,
  }
})

import { GET as listChannels, POST as createChannel } from "@/app/api/company/channels/route"
import {
  GET as getChannel,
  PATCH as patchChannel,
  DELETE as deleteChannel,
} from "@/app/api/company/channels/[channelId]/route"
import { POST as postMessage } from "@/app/api/company/channels/[channelId]/messages/route"
import {
  PATCH as editMessage,
  DELETE as deleteMessage,
} from "@/app/api/company/channels/[channelId]/messages/[messageId]/route"
import { POST as markRead } from "@/app/api/company/channels/[channelId]/read/route"
import { POST as createWorkspace } from "@/app/api/company/workspace/route"

/**
 * Chat authorisation, at the route.
 *
 * Two things are proved here that a unit test of the permission matrix
 * cannot prove:
 *
 *   1. a channel of another company is a 404, not a 403 — the caller
 *      must not learn that the id exists;
 *   2. the permission matrix is actually consulted by the route, so a
 *      role that may not write cannot write.
 *
 * The routes are driven for real; the double is the in-memory client
 * from `_fake-supabase.ts`, the same one the directory and calendar
 * tests use.
 */

const COMPANY_A = "company-a"
const COMPANY_B = "company-b"

const A_ADMIN = "user-a-admin"
const A_MANAGER = "user-a-manager"
const A_AGENT = "user-a-agent"
const A_VIEWER = "user-a-viewer"
const B_AGENT = "user-b-agent"

const CH_A_GENERAL = "ch-a-general"
const CH_A_ARCHIVED = "ch-a-archived"
const CH_A_LANDLORD = "ch-a-landlord"
const CH_B_GENERAL = "ch-b-general"

function channel(overrides: Record<string, unknown>) {
  return {
    description: null,
    kind: "company",
    landlord_id: null,
    created_by: A_ADMIN,
    created_by_name: "Admin A",
    is_archived: false,
    created_at: "2026-12-01T09:00:00.000Z",
    ...overrides,
  }
}

function message(overrides: Record<string, unknown>) {
  return {
    company_id: COMPANY_A,
    channel_id: CH_A_GENERAL,
    author_member_id: "m-agent-a",
    author_user_id: A_AGENT,
    author_name: "Agent A",
    body: "The water tank is empty again.",
    mention_member_ids: [],
    edited_at: null,
    deleted_at: null,
    created_at: "2026-12-01T09:05:00.000Z",
    ...overrides,
  }
}

function seed(): FakeState {
  const state = createFakeState(
    {
      companies: [
        {
          id: COMPANY_A,
          owner_id: "user-a-owner",
          name: "Acme Property Co",
          slug: "acme",
          type: "agency",
          address: null,
          phone: null,
          website: null,
          logo_url: null,
          created_at: "2026-11-01T09:00:00.000Z",
        },
        {
          id: COMPANY_B,
          owner_id: "user-b-owner",
          name: "Globex Ltd",
          slug: "globex",
          type: "agency",
          address: null,
          phone: null,
          website: null,
          logo_url: null,
          created_at: "2026-11-01T09:00:00.000Z",
        },
      ],
      team_members: [
        {
          id: "m-admin-a",
          company_id: COMPANY_A,
          user_id: A_ADMIN,
          name: "Admin A",
          email: "admin@acme.com",
          role: "admin",
          status: "active",
          invited_at: "2026-11-01T09:00:00.000Z",
          accepted_at: "2026-11-01T09:00:00.000Z",
        },
        {
          id: "m-manager-a",
          company_id: COMPANY_A,
          user_id: A_MANAGER,
          name: "Manager A",
          email: "manager@acme.com",
          role: "manager",
          status: "active",
          invited_at: "2026-11-01T09:00:00.000Z",
          accepted_at: "2026-11-01T09:00:00.000Z",
        },
        {
          id: "m-agent-a",
          company_id: COMPANY_A,
          user_id: A_AGENT,
          name: "Agent A",
          email: "agent@acme.com",
          role: "agent",
          status: "active",
          invited_at: "2026-11-01T09:00:00.000Z",
          accepted_at: "2026-11-01T09:00:00.000Z",
        },
        {
          id: "m-viewer-a",
          company_id: COMPANY_A,
          user_id: A_VIEWER,
          name: "Viewer A",
          email: "viewer@acme.com",
          role: "viewer",
          status: "active",
          invited_at: "2026-11-01T09:00:00.000Z",
          accepted_at: "2026-11-01T09:00:00.000Z",
        },
        {
          id: "m-agent-b",
          company_id: COMPANY_B,
          user_id: B_AGENT,
          name: "Agent B",
          email: "agent@globex.com",
          role: "agent",
          status: "active",
          invited_at: "2026-11-01T09:00:00.000Z",
          accepted_at: "2026-11-01T09:00:00.000Z",
        },
      ],
      company_channels: [
        channel({ id: CH_A_GENERAL, company_id: COMPANY_A, slug: "general", name: "General" }),
        channel({
          id: CH_A_ARCHIVED,
          company_id: COMPANY_A,
          slug: "old-tenant-issues",
          name: "Old tenant issues",
          is_archived: true,
          created_at: "2026-12-02T09:00:00.000Z",
        }),
        channel({
          id: CH_A_LANDLORD,
          company_id: COMPANY_A,
          slug: "landlord-acme-holdings",
          name: "Acme Holdings",
          kind: "landlord",
          landlord_id: "landlord-1",
          created_at: "2026-12-03T09:00:00.000Z",
        }),
        channel({
          id: CH_B_GENERAL,
          company_id: COMPANY_B,
          slug: "general",
          name: "General",
          created_by: B_AGENT,
          created_by_name: "Agent B",
        }),
      ],
      company_messages: [
        message({ id: "msg-a-1" }),
        message({
          id: "msg-a-2",
          author_member_id: "m-admin-a",
          author_user_id: A_ADMIN,
          author_name: "Admin A",
          body: "Calling the plumber at ten.",
          created_at: "2026-12-01T10:05:00.000Z",
        }),
        message({
          id: "msg-a-3",
          channel_id: CH_A_ARCHIVED,
          body: "This one was removed.",
          deleted_at: "2026-12-04T09:00:00.000Z",
        }),
        message({
          id: "msg-b-1",
          company_id: COMPANY_B,
          channel_id: CH_B_GENERAL,
          body: "Nothing to report.",
        }),
      ],
      company_channel_reads: [],
      notifications: [],
    },
    { id: A_AGENT, email: "agent@acme.com" },
  )

  stateRef.current = state
  return state
}

function signInAs(id: string, email: string) {
  stateRef.current.user = { id, email }
}

function request(path: string, method = "GET", body?: unknown) {
  const headers: Record<string, string> = { host: "localhost:3000" }
  if (method !== "GET") headers.origin = "http://localhost:3000"
  if (body !== undefined) headers["content-type"] = "application/json"

  return new NextRequest(`http://localhost:3000${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function call(
  handler: (req: any, ctx: any) => Promise<Response>,
  req: NextRequest,
  params: Record<string, string> = {},
) {
  return handler(req, { params: Promise.resolve(params) })
}

describe("GET /api/company/channels", () => {
  beforeEach(() => seed())

  it("lists only the caller's company channels", async () => {
    const response = await call(listChannels as any, request("/api/company/channels"))
    expect(response.status).toBe(200)

    const body = await response.json()
    const ids = body.channels.map((c: any) => c.id)

    expect(ids).toContain(CH_A_GENERAL)
    expect(ids).not.toContain(CH_B_GENERAL)
  })

  it("hides an archived channel from an agent", async () => {
    const response = await call(listChannels as any, request("/api/company/channels"))
    const body = await response.json()
    const ids = body.channels.map((c: any) => c.id)

    expect(ids).not.toContain(CH_A_ARCHIVED)
  })

  it("keeps an archived channel visible to a manager", async () => {
    signInAs(A_MANAGER, "manager@acme.com")

    const response = await call(listChannels as any, request("/api/company/channels"))
    const body = await response.json()
    const ids = body.channels.map((c: any) => c.id)

    expect(ids).toContain(CH_A_ARCHIVED)
  })

  it("returns the channels even when the unread counts are unavailable", async () => {
    const response = await call(listChannels as any, request("/api/company/channels"))
    const body = await response.json()

    // The fake client has no company_unread_counts function, which is
    // what a half-patched database looks like.
    expect(body.unread).toEqual({})
    expect(body.channels.length).toBeGreaterThan(0)
  })
})

describe("GET /api/company/channels/[channelId]", () => {
  beforeEach(() => seed())

  it("returns the channel and its messages, oldest first", async () => {
    const response = await call(
      getChannel as any,
      request(`/api/company/channels/${CH_A_GENERAL}`),
      { channelId: CH_A_GENERAL },
    )
    expect(response.status).toBe(200)

    const body = await response.json()
    expect(body.channel.id).toBe(CH_A_GENERAL)
    expect(body.messages.map((m: any) => m.id)).toEqual(["msg-a-1", "msg-a-2"])
    expect(body.has_more).toBe(false)
  })

  it("hides another company's channel as not found", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      getChannel as any,
      request(`/api/company/channels/${CH_B_GENERAL}`),
      { channelId: CH_B_GENERAL },
    )

    expect(response.status).toBe(404)
  })

  it("hides an archived channel from an agent", async () => {
    const response = await call(
      getChannel as any,
      request(`/api/company/channels/${CH_A_ARCHIVED}`),
      { channelId: CH_A_ARCHIVED },
    )

    expect(response.status).toBe(404)
  })

  it("lets an admin read an archived channel", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      getChannel as any,
      request(`/api/company/channels/${CH_A_ARCHIVED}`),
      { channelId: CH_A_ARCHIVED },
    )

    expect(response.status).toBe(200)
  })
})

describe("POST /api/company/channels", () => {
  beforeEach(() => seed())

  it("refuses an agent", async () => {
    const response = await call(
      createChannel as any,
      request("/api/company/channels", "POST", { name: "Rent Collections" }),
    )

    expect(response.status).toBe(403)
    expect(stateRef.current.tables.company_channels).toHaveLength(4)
  })

  it("refuses a viewer", async () => {
    signInAs(A_VIEWER, "viewer@acme.com")

    const response = await call(
      createChannel as any,
      request("/api/company/channels", "POST", { name: "Rent Collections" }),
    )

    expect(response.status).toBe(403)
  })

  it("lets a manager create a channel", async () => {
    signInAs(A_MANAGER, "manager@acme.com")

    const response = await call(
      createChannel as any,
      request("/api/company/channels", "POST", {
        name: "Rent Collections",
        description: "Money, and where it went.",
      }),
    )
    expect(response.status).toBe(201)

    const stored = stateRef.current.tables.company_channels.find(
      (c: any) => c.name === "Rent Collections",
    )
    expect(stored).toBeTruthy()
    expect(stored.slug).toBe("rent-collections")
    expect(stored.company_id).toBe(COMPANY_A)
    expect(stored.kind).toBe("company")
    expect(stored.created_by).toBe(A_MANAGER)
    expect(stored.created_by_name).toBe("Manager A")
  })

  it("refuses a channel with no name", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      createChannel as any,
      request("/api/company/channels", "POST", { name: "   " }),
    )

    expect(response.status).toBe(400)
    expect(stateRef.current.tables.company_channels).toHaveLength(4)
  })

  it("gives a duplicate name a second slug", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      createChannel as any,
      request("/api/company/channels", "POST", { name: "General" }),
    )
    expect(response.status).toBe(201)

    // Two channels now answer to the name "General" in Company A:
    // the one that was there, and the one just created.
    const named = stateRef.current.tables.company_channels.filter(
      (c: any) => c.name === "General" && c.company_id === COMPANY_A,
    )
    expect(named).toHaveLength(2)
    expect(named[1].slug).toBe("general-2")
  })
})

describe("PATCH /api/company/channels/[channelId]", () => {
  beforeEach(() => seed())

  it("lets a manager rename a channel", async () => {
    signInAs(A_MANAGER, "manager@acme.com")

    const response = await call(
      patchChannel as any,
      request(`/api/company/channels/${CH_A_GENERAL}`, "PATCH", { name: "Everyone" }),
      { channelId: CH_A_GENERAL },
    )
    expect(response.status).toBe(200)

    const stored = stateRef.current.tables.company_channels.find(
      (c: any) => c.id === CH_A_GENERAL,
    )
    expect(stored.name).toBe("Everyone")
  })

  it("refuses an agent", async () => {
    const response = await call(
      patchChannel as any,
      request(`/api/company/channels/${CH_A_GENERAL}`, "PATCH", { name: "Everyone" }),
      { channelId: CH_A_GENERAL },
    )

    expect(response.status).toBe(403)
    expect(
      stateRef.current.tables.company_channels.find((c: any) => c.id === CH_A_GENERAL).name,
    ).toBe("General")
  })

  it("hides another company's channel as not found, even from an admin", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      patchChannel as any,
      request(`/api/company/channels/${CH_B_GENERAL}`, "PATCH", { name: "Hijacked" }),
      { channelId: CH_B_GENERAL },
    )

    expect(response.status).toBe(404)
    expect(
      stateRef.current.tables.company_channels.find((c: any) => c.id === CH_B_GENERAL).name,
    ).toBe("General")
  })

  it("archives a channel without touching the rest of it", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      patchChannel as any,
      request(`/api/company/channels/${CH_A_GENERAL}`, "PATCH", { is_archived: true }),
      { channelId: CH_A_GENERAL },
    )
    expect(response.status).toBe(200)

    const stored = stateRef.current.tables.company_channels.find(
      (c: any) => c.id === CH_A_GENERAL,
    )
    expect(stored.is_archived).toBe(true)
    expect(stored.name).toBe("General")
  })
})

describe("DELETE /api/company/channels/[channelId]", () => {
  beforeEach(() => seed())

  it("refuses a manager", async () => {
    signInAs(A_MANAGER, "manager@acme.com")

    const response = await call(
      deleteChannel as any,
      request(`/api/company/channels/${CH_A_GENERAL}`, "DELETE"),
      { channelId: CH_A_GENERAL },
    )

    expect(response.status).toBe(403)
    expect(stateRef.current.tables.company_channels).toHaveLength(4)
  })

  it("refuses to delete a landlord channel", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      deleteChannel as any,
      request(`/api/company/channels/${CH_A_LANDLORD}`, "DELETE"),
      { channelId: CH_A_LANDLORD },
    )

    // The channel belongs to the landlord record. Archive it instead.
    expect(response.status).toBe(409)
    expect(
      stateRef.current.tables.company_channels.find((c: any) => c.id === CH_A_LANDLORD),
    ).toBeTruthy()
  })

  it("lets an admin delete a company channel", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      deleteChannel as any,
      request(`/api/company/channels/${CH_A_GENERAL}`, "DELETE"),
      { channelId: CH_A_GENERAL },
    )

    expect(response.status).toBe(200)
    expect(
      stateRef.current.tables.company_channels.find((c: any) => c.id === CH_A_GENERAL),
    ).toBeUndefined()
  })
})

describe("POST /api/company/channels/[channelId]/messages", () => {
  beforeEach(() => seed())

  it("refuses a viewer", async () => {
    signInAs(A_VIEWER, "viewer@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages`, "POST", {
        body: "Can anyone take this?",
      }),
      { channelId: CH_A_GENERAL },
    )

    expect(response.status).toBe(403)
    expect(stateRef.current.tables.company_messages).toHaveLength(4)
  })

  it("hides another company's channel as not found", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_B_GENERAL}/messages`, "POST", {
        body: "Hello from the wrong company.",
      }),
      { channelId: CH_B_GENERAL },
    )

    expect(response.status).toBe(404)
    expect(stateRef.current.tables.company_messages).toHaveLength(4)
  })

  it("refuses an archived channel", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_A_ARCHIVED}/messages`, "POST", {
        body: "One more thing.",
      }),
      { channelId: CH_A_ARCHIVED },
    )

    expect(response.status).toBe(404)
  })

  it("refuses an empty body", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages`, "POST", { body: "   " }),
      { channelId: CH_A_GENERAL },
    )

    expect(response.status).toBe(400)
    expect(stateRef.current.tables.company_messages).toHaveLength(4)
  })

  it("writes the message with the author on it", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages`, "POST", {
        body: "Calling the plumber at ten.",
      }),
      { channelId: CH_A_GENERAL },
    )
    expect(response.status).toBe(201)

    const stored = stateRef.current.tables.company_messages.find(
      (m: any) => m.body === "Calling the plumber at ten.",
    )
    expect(stored.company_id).toBe(COMPANY_A)
    expect(stored.channel_id).toBe(CH_A_GENERAL)
    expect(stored.author_user_id).toBe(A_ADMIN)
    expect(stored.author_name).toBe("Admin A")
    expect(stored.mention_member_ids).toEqual([])
  })

  it("writes exactly one notification for a mention", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages`, "POST", {
        body: "@agent the water tank is empty again",
      }),
      { channelId: CH_A_GENERAL },
    )
    expect(response.status).toBe(201)

    const stored = stateRef.current.tables.company_messages.find(
      (m: any) => m.body === "@agent the water tank is empty again",
    )
    expect(stored.mention_member_ids).toEqual(["m-agent-a"])

    const notifications = stateRef.current.tables.notifications
    expect(notifications).toHaveLength(1)
    expect(notifications[0].user_id).toBe(A_AGENT)
    expect(notifications[0].type).toBe("chat_mention")
    expect(notifications[0].link).toBe(`/dashboard/company/chat?channel=${CH_A_GENERAL}`)
    expect(notifications[0].is_read).toBe(false)

    // The bell renders "actor action object" as one sentence, so the
    // actor is carried separately and the title must not repeat it.
    expect(notifications[0].actor_name).toBe("Admin A")
    expect(notifications[0].title).toBe("mentioned you in General")
    expect(notifications[0].message).toBe("@agent the water tank is empty again")
  })

  it("does not notify the author of their own mention", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      postMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages`, "POST", {
        body: "@agent note to self",
      }),
      { channelId: CH_A_GENERAL },
    )
    expect(response.status).toBe(201)

    const stored = stateRef.current.tables.company_messages.find(
      (m: any) => m.body === "@agent note to self",
    )
    expect(stored.mention_member_ids).toEqual([])
    expect(stateRef.current.tables.notifications).toHaveLength(0)
  })
})

describe("PATCH /api/company/channels/[channelId]/messages/[messageId]", () => {
  beforeEach(() => seed())

  it("lets the author edit their own message", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      editMessage as any,
      request(
        `/api/company/channels/${CH_A_GENERAL}/messages/msg-a-1`,
        "PATCH",
        { body: "The water tank is empty AGAIN." },
      ),
      { channelId: CH_A_GENERAL, messageId: "msg-a-1" },
    )
    expect(response.status).toBe(200)

    const stored = stateRef.current.tables.company_messages.find(
      (m: any) => m.id === "msg-a-1",
    )
    expect(stored.body).toBe("The water tank is empty AGAIN.")
    expect(stored.edited_at).toBeTruthy()
  })

  it("refuses somebody else's message", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      editMessage as any,
      request(
        `/api/company/channels/${CH_A_GENERAL}/messages/msg-a-1`,
        "PATCH",
        { body: "Rewriting somebody else's words." },
      ),
      { channelId: CH_A_GENERAL, messageId: "msg-a-1" },
    )

    expect(response.status).toBe(403)
    expect(
      stateRef.current.tables.company_messages.find((m: any) => m.id === "msg-a-1").body,
    ).toBe("The water tank is empty again.")
  })

  it("refuses a message that was removed", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      editMessage as any,
      request(
        `/api/company/channels/${CH_A_ARCHIVED}/messages/msg-a-3`,
        "PATCH",
        { body: "Back from the dead." },
      ),
      { channelId: CH_A_ARCHIVED, messageId: "msg-a-3" },
    )

    expect(response.status).toBe(409)
  })

  it("hides a message of another company", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      editMessage as any,
      request(
        `/api/company/channels/${CH_B_GENERAL}/messages/msg-b-1`,
        "PATCH",
        { body: "Rewriting Globex's history." },
      ),
      { channelId: CH_B_GENERAL, messageId: "msg-b-1" },
    )

    expect(response.status).toBe(404)
  })

  it("does not re-resolve mentions on an edit", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      editMessage as any,
      request(
        `/api/company/channels/${CH_A_GENERAL}/messages/msg-a-1`,
        "PATCH",
        { body: "@admin could you look at this?" },
      ),
      { channelId: CH_A_GENERAL, messageId: "msg-a-1" },
    )
    expect(response.status).toBe(200)

    const stored = stateRef.current.tables.company_messages.find(
      (m: any) => m.id === "msg-a-1",
    )
    expect(stored.mention_member_ids).toEqual([])
    expect(stateRef.current.tables.notifications).toHaveLength(0)
  })
})

describe("DELETE /api/company/channels/[channelId]/messages/[messageId]", () => {
  beforeEach(() => seed())

  it("lets the author remove their own message, and keeps the row", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      deleteMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages/msg-a-1`, "DELETE"),
      { channelId: CH_A_GENERAL, messageId: "msg-a-1" },
    )

    expect(response.status).toBe(200)

    const stored = stateRef.current.tables.company_messages.find(
      (m: any) => m.id === "msg-a-1",
    )
    expect(stored).toBeTruthy()
    expect(stored.deleted_at).toBeTruthy()
  })

  it("lets an admin remove somebody else's message", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      deleteMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages/msg-a-1`, "DELETE"),
      { channelId: CH_A_GENERAL, messageId: "msg-a-1" },
    )

    expect(response.status).toBe(200)
    expect(
      stateRef.current.tables.company_messages.find((m: any) => m.id === "msg-a-1").deleted_at,
    ).toBeTruthy()
  })

  it("refuses a manager", async () => {
    signInAs(A_MANAGER, "manager@acme.com")

    const response = await call(
      deleteMessage as any,
      request(`/api/company/channels/${CH_A_GENERAL}/messages/msg-a-2`, "DELETE"),
      { channelId: CH_A_GENERAL, messageId: "msg-a-2" },
    )

    expect(response.status).toBe(403)
    expect(
      stateRef.current.tables.company_messages.find((m: any) => m.id === "msg-a-2").deleted_at,
    ).toBeNull()
  })

  it("hides a message of another company", async () => {
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      deleteMessage as any,
      request(`/api/company/channels/${CH_B_GENERAL}/messages/msg-b-1`, "DELETE"),
      { channelId: CH_B_GENERAL, messageId: "msg-b-1" },
    )

    expect(response.status).toBe(404)
    expect(
      stateRef.current.tables.company_messages.find((m: any) => m.id === "msg-b-1").deleted_at,
    ).toBeNull()
  })
})

describe("POST /api/company/channels/[channelId]/read", () => {
  beforeEach(() => seed())

  it("moves the cursor for the caller only", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      markRead as any,
      request(`/api/company/channels/${CH_A_GENERAL}/read`, "POST"),
      { channelId: CH_A_GENERAL },
    )

    expect(response.status).toBe(200)

    const reads = stateRef.current.tables.company_channel_reads
    expect(reads).toHaveLength(1)
    expect(reads[0].channel_id).toBe(CH_A_GENERAL)
    expect(reads[0].member_id).toBe("m-agent-a")
    expect(reads[0].last_read_at).toBeTruthy()
  })

  it("moves the cursor instead of adding a second row", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    await call(
      markRead as any,
      request(`/api/company/channels/${CH_A_GENERAL}/read`, "POST"),
      { channelId: CH_A_GENERAL },
    )
    await call(
      markRead as any,
      request(`/api/company/channels/${CH_A_GENERAL}/read`, "POST"),
      { channelId: CH_A_GENERAL },
    )

    expect(stateRef.current.tables.company_channel_reads).toHaveLength(1)
  })

  it("hides another company's channel", async () => {
    signInAs(A_AGENT, "agent@acme.com")

    const response = await call(
      markRead as any,
      request(`/api/company/channels/${CH_B_GENERAL}/read`, "POST"),
      { channelId: CH_B_GENERAL },
    )

    expect(response.status).toBe(404)
    expect(stateRef.current.tables.company_channel_reads).toHaveLength(0)
  })
})

describe("POST /api/company/workspace", () => {
  beforeEach(() => seed())

  it("starts a new workspace with the three company conversations", async () => {
    // A company with no channels is a company with nowhere to talk.
    signInAs(A_ADMIN, "admin@acme.com")

    const response = await call(
      createWorkspace as any,
      request("/api/company/workspace", "POST", { name: "Acme Property Co" }),
    )

    expect(response.status).toBe(200)

    // The three new ones are the ones the workspace added.
    const slugs = stateRef.current.tables.company_channels.map((c: any) => c.slug)
    expect(slugs.slice(-3)).toEqual(["general", "maintenance", "finance"])
    expect(
      stateRef.current.tables.company_channels
        .slice(-3)
        .every((c: any) => c.kind === "company"),
    ).toBe(true)
  })
})
