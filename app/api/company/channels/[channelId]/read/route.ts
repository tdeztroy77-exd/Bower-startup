import { NextResponse } from "next/server"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { can } from "@/lib/company/permissions"
import { loadChannel } from "@/lib/company/chat-store"

export const runtime = "nodejs"

/**
 * POST /api/company/channels/[channelId]/read
 *
 * Move the caller's read cursor to now.
 *
 * Unread is derived from this cursor, so moving it IS the whole of
 * "marking as read". There is no counter to clear and nothing to keep
 * in step with the messages.
 */
export const POST = withAuth(
  async (_request, { supabase, userId }, { channelId }: { channelId: string }) => {
    try {
      const { company, member } = await requireCompanyMember(supabase, userId)

      if (!can(member.role, "read_chat")) {
        return errorResponse("You cannot read chat", 403)
      }

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      const lastReadAt = new Date().toISOString()

      // The company owner is not always a team_members row, and the
      // cursor is keyed by member id. There is nothing to mark in that
      // case, and that is not an error.
      if (!member.id || member.id.startsWith("owner:")) {
        return NextResponse.json({ ok: true, last_read_at: lastReadAt })
      }

      const { error } = await supabase
        .from("company_channel_reads")
        .upsert(
          { channel_id: channel.id, member_id: member.id, last_read_at: lastReadAt },
          { onConflict: "channel_id,member_id" },
        )

      if (error) {
        return dbError("app/api/company/channels/[channelId]/read/route.ts", error, 500)
      }

      return NextResponse.json({ ok: true, last_read_at: lastReadAt })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError("app/api/company/channels/[channelId]/read/route.ts", e, 500)
    }
  },
)
