import { NextResponse } from "next/server"
import { z } from "zod"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { can } from "@/lib/company/permissions"
import {
  CHANNEL_COLUMNS,
  DEFAULT_MESSAGE_LIMIT,
  loadChannel,
  listMessages,
} from "@/lib/company/chat-store"

export const runtime = "nodejs"

/**
 * GET    /api/company/channels/[channelId]
 * PATCH  /api/company/channels/[channelId]
 * DELETE /api/company/channels/[channelId]
 *
 * One channel, its newest page of messages, and the two ways a
 * channel is changed.
 *
 * The page is newest-first on the wire and paged backwards with
 * `before`, which is how a chat is read: the bottom of the screen is
 * the present.
 */

const PatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  is_archived: z.boolean().optional(),
})

export const GET = withAuth(
  async (request, { supabase, userId }, { channelId }: { channelId: string }) => {
    try {
      const { company, member } = await requireCompanyMember(supabase, userId)

      if (!can(member.role, "read_chat")) {
        return errorResponse("You cannot read chat", 403)
      }

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      // An archived channel is closed to everybody but the people who
      // can reopen it. For the rest it does not exist.
      if (channel.is_archived && !can(member.role, "manage_channel")) {
        return errorResponse("Channel not found", 404)
      }

      const url = new URL(request.url)
      const before = url.searchParams.get("before")
      const requested = Number(url.searchParams.get("limit") ?? DEFAULT_MESSAGE_LIMIT)

      const { messages, hasMore } = await listMessages(supabase, company.id, channel.id, {
        before,
        limit: Number.isFinite(requested) ? requested : DEFAULT_MESSAGE_LIMIT,
      })

      return NextResponse.json({ channel, messages, has_more: hasMore })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError("app/api/company/channels/[channelId]/route.ts", e, 500)
    }
  },
)

export const PATCH = withAuth(
  async (request, { supabase, userId }, { channelId }: { channelId: string }) => {
    try {
      const { company, member } = await requireCompanyMember(supabase, userId)

      if (!can(member.role, "manage_channel")) {
        return errorResponse("You cannot change this channel", 403)
      }

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      const parsed = PatchSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid input" },
          { status: 400 },
        )
      }

      // Only the fields that were actually sent are written. A PATCH
      // that omits `name` must not blank it.
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (parsed.data.name !== undefined) patch.name = parsed.data.name
      if (parsed.data.description !== undefined) patch.description = parsed.data.description
      if (parsed.data.is_archived !== undefined) patch.is_archived = parsed.data.is_archived

      const { data: updated, error } = await supabase
        .from("company_channels")
        .update(patch)
        .eq("id", channel.id)
        .eq("company_id", company.id)
        .select(CHANNEL_COLUMNS)
        .single()

      if (error) return dbError("app/api/company/channels/[channelId]/route.ts", error, 500)

      return NextResponse.json({ channel: updated })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError("app/api/company/channels/[channelId]/route.ts", e, 500)
    }
  },
)

export const DELETE = withAuth(
  async (_request, { supabase, userId }, { channelId }: { channelId: string }) => {
    try {
      const { company, member } = await requireCompanyMember(supabase, userId)

      if (!can(member.role, "delete_channel")) {
        return errorResponse("You cannot delete a channel", 403)
      }

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      // A landlord channel belongs to the landlord record: the trigger
      // creates it, and the trigger archives it when the landlord goes.
      // Deleting it here would destroy the conversation for good and
      // nothing would bring it back. Archiving is the way to close it.
      if (channel.kind === "landlord") {
        return errorResponse(
          "Archive this channel instead — it belongs to a landlord",
          409,
        )
      }

      const { error } = await supabase
        .from("company_channels")
        .delete()
        .eq("id", channel.id)
        .eq("company_id", company.id)

      if (error) return dbError("app/api/company/channels/[channelId]/route.ts", error, 500)

      return NextResponse.json({ ok: true })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError("app/api/company/channels/[channelId]/route.ts", e, 500)
    }
  },
)
