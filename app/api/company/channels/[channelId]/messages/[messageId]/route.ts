import { NextResponse } from "next/server"
import { z } from "zod"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { can } from "@/lib/company/permissions"
import { MESSAGE_COLUMNS, loadChannel } from "@/lib/company/chat-store"

export const runtime = "nodejs"

const EditSchema = z.object({
  body: z.string().trim().min(1).max(4000),
})

/**
 * PATCH  /api/company/channels/[channelId]/messages/[messageId]
 * DELETE /api/company/channels/[channelId]/messages/[messageId]
 *
 * Editing your own message, and removing one.
 *
 * A delete is a SOFT delete: the row stays with deleted_at set, and
 * the conversation shows "message removed". In a property dispute an
 * erasure is worse than a blank.
 *
 * Editing does NOT re-resolve mentions. A mention is a moment, not a
 * standing invitation — if Ada edited a message to add "@joseph",
 * Joseph would get a notification for a message that never said his
 * name. The edit is the author's text; the mention stands as it was.
 */
export const PATCH = withAuth(
  async (
    request,
    { supabase, userId },
    { channelId, messageId }: { channelId: string; messageId: string },
  ) => {
    try {
      const { company } = await requireCompanyMember(supabase, userId)

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      const existing = await loadMessage(supabase, company.id, channel.id, messageId)
      if (!existing) return errorResponse("Message not found", 404)
      if (existing.deleted_at) return errorResponse("That message was removed", 409)
      if (existing.author_user_id !== userId) {
        return errorResponse("You can only edit your own messages", 403)
      }

      const parsed = EditSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid input" },
          { status: 400 },
        )
      }

      const { data: message, error } = await supabase
        .from("company_messages")
        .update({
          body: parsed.data.body,
          edited_at: new Date().toISOString(),
        })
        .eq("id", messageId)
        .eq("company_id", company.id)
        .select(MESSAGE_COLUMNS)
        .single()

      if (error) {
        return dbError(
          "app/api/company/channels/[channelId]/messages/[messageId]/route.ts",
          error,
          500,
        )
      }

      return NextResponse.json({ message })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError(
        "app/api/company/channels/[channelId]/messages/[messageId]/route.ts",
        e,
        500,
      )
    }
  },
)

export const DELETE = withAuth(
  async (
    _request,
    { supabase, userId },
    { channelId, messageId }: { channelId: string; messageId: string },
  ) => {
    try {
      const { company, member } = await requireCompanyMember(supabase, userId)

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      const existing = await loadMessage(supabase, company.id, channel.id, messageId)
      if (!existing) return errorResponse("Message not found", 404)

      const isAuthor = existing.author_user_id === userId
      const isAdmin = can(member.role, "delete_any_message")
      if (!isAuthor && !isAdmin) {
        return errorResponse("You cannot remove that message", 403)
      }

      const { error } = await supabase
        .from("company_messages")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", messageId)
        .eq("company_id", company.id)

      if (error) {
        return dbError(
          "app/api/company/channels/[channelId]/messages/[messageId]/route.ts",
          error,
          500,
        )
      }

      return NextResponse.json({ ok: true })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError(
        "app/api/company/channels/[channelId]/messages/[messageId]/route.ts",
        e,
        500,
      )
    }
  },
)

/**
 * One message of one channel, or null.
 *
 * The company and the channel are both part of the filter, so a message
 * id from somewhere else is a 404 and never a permission error.
 */
async function loadMessage(
  supabase: any,
  companyId: string,
  channelId: string,
  messageId: string,
): Promise<{ id: string; author_user_id: string | null; deleted_at: string | null } | null> {
  const { data } = await supabase
    .from("company_messages")
    .select("id, author_user_id, deleted_at")
    .eq("id", messageId)
    .eq("channel_id", channelId)
    .eq("company_id", companyId)
    .maybeSingle()

  return (data as any) ?? null
}
