import { NextResponse } from "next/server"
import { z } from "zod"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { canPostMessage } from "@/lib/company/chat"
import { resolveMentions } from "@/lib/company/mentions"
import { notifyMany } from "@/lib/company/notify"
import { MESSAGE_COLUMNS, loadChannel } from "@/lib/company/chat-store"

export const runtime = "nodejs"

const MessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
})

/**
 * POST /api/company/channels/[channelId]/messages
 *
 * Write a message.
 *
 * Mentions are resolved HERE, by the server. The client sends only the
 * body: a client that sent member ids could mention anybody, and a
 * mention produces a notification, so it has to be trustworthy.
 *
 * The notification is fire-and-forget. A failed mention must never
 * lose the message.
 */
export const POST = withAuth(
  async (request, { supabase, userId }, { channelId }: { channelId: string }) => {
    try {
      const { company, member } = await requireCompanyMember(supabase, userId)

      const channel = await loadChannel(supabase, company.id, channelId)
      if (!channel) return errorResponse("Channel not found", 404)

      if (!canPostMessage(member.role, channel)) {
        // An archived channel is closed: from the caller's side there
        // is nothing to post into, so it reads as "not there". Every
        // other refusal is about who is asking.
        return channel.is_archived
          ? errorResponse("Channel not found", 404)
          : errorResponse("You cannot post in chat", 403)
      }

      const parsed = MessageSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid input" },
          { status: 400 },
        )
      }

      const { data: teammateRows } = await supabase
        .from("team_members")
        .select("id, name, user_id")
        .eq("company_id", company.id)
        .eq("status", "active")

      const teammates = (teammateRows as any[]) ?? []
      const mentions = resolveMentions(
        parsed.data.body,
        teammates.map((row) => ({ id: String(row.id), name: String(row.name) })),
        { excludeId: member.id },
      )

      const { data: message, error } = await supabase
        .from("company_messages")
        .insert({
          company_id: company.id,
          channel_id: channel.id,
          author_member_id: member.id,
          author_user_id: userId,
          author_name: member.name,
          body: parsed.data.body,
          mention_member_ids: mentions.ids,
        })
        .select(MESSAGE_COLUMNS)
        .single()

      if (error) {
        return dbError("app/api/company/channels/[channelId]/messages/route.ts", error, 500)
      }

      await notifyMentions(supabase, {
        company,
        member,
        channel,
        message,
        mentions,
        teammates,
        body: parsed.data.body,
      })

      return NextResponse.json({ message }, { status: 201 })
    } catch (e) {
      if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
      return dbError("app/api/company/channels/[channelId]/messages/route.ts", e, 500)
    }
  },
)

/**
 * Tell the people who were mentioned.
 *
 * One notification per mentioned member, none for the author. A member
 * whose account has no user id cannot receive a notification and is
 * skipped rather than being given a broken one.
 */
async function notifyMentions(
  supabase: any,
  context: {
    company: { id: string; name: string }
    member: { name: string }
    channel: { id: string; name: string }
    message: { id: string }
    mentions: { ids: string[] }
    teammates: any[]
    body: string
  },
) {
  if (!context.mentions.ids.length) return

  const recipients = context.teammates
    .filter((row) => context.mentions.ids.includes(String(row.id)))
    .map((row) => ({ userId: row.user_id as string | null }))
    .filter((row): row is { userId: string } => Boolean(row.userId))

  if (!recipients.length) return

  await notifyMany(supabase, recipients, {
    companyId: context.company.id,
    type: "chat_mention",
    // The bell renders a notification as one sentence: actor, then
    // action, then object. The title IS the action, so it must not
    // repeat the name -- that would read "Ada Kamau Ada Kamau
    // mentioned you in General".
    actorName: context.member.name,
    title: `mentioned you in ${context.channel.name}`,
    message: excerpt(context.body),
    severity: "info",
    link: `/dashboard/company/chat?channel=${context.channel.id}`,
    payload: {
      channel_id: context.channel.id,
      message_id: context.message.id,
    },
  })
}

/** The first line of a message, for the notification body. */
function excerpt(body: string): string {
  const first = body.split("\n")[0].trim()
  return first.length > 140 ? `${first.slice(0, 140)}…` : first
}
