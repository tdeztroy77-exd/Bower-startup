/**
 * The pure parts of chat.
 *
 * No I/O, no database, no React. Everything here is a decision somebody
 * could argue with, so it is a function somebody can test.
 */
import { can } from "./permissions"
import { dayLabel } from "../notifications"
import type { CompanyMessage, CompanyRole } from "./types"

/**
 * How many messages a member has not read in a channel.
 *
 * Derived from the read cursor, never counted. A counter would have to
 * be kept in step with the messages by every writer, and the day one
 * writer forgot would be a badge that never clears.
 */
export function unreadFor(
  messages: Array<{ created_at: string; deleted_at?: string | null }>,
  lastReadAt: string | null | undefined,
): number {
  const cursor = lastReadAt ? new Date(lastReadAt).getTime() : Number.NEGATIVE_INFINITY
  return messages.filter((message) => {
    if (message.deleted_at) return false
    const at = new Date(message.created_at).getTime()
    return Number.isFinite(at) && at > cursor
  }).length
}

/**
 * Group a conversation into day buckets.
 *
 * The day label is the same one the activity feed uses, so a message
 * and a notification about that message say the same day.
 */
export function groupMessagesByDay(
  messages: CompanyMessage[],
): Array<{ day: string; messages: CompanyMessage[] }> {
  const groups: Array<{ day: string; messages: CompanyMessage[] }> = []
  for (const message of messages) {
    const day = dayLabel(message.created_at)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.messages.push(message)
    else groups.push({ day, messages: [message] })
  }
  return groups
}

/**
 * A slug for a channel name.
 *
 * A channel's slug is its identity in the URL and its uniqueness key
 * inside the company, so it has to be predictable and boring.
 */
export function channelSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "channel"
  )
}

/**
 * May this person post in this channel?
 *
 * An archived channel is a conversation that is finished. Nobody writes
 * into it, not even an admin — reopening it is an explicit act
 * (un-archive), not a side effect of posting.
 */
export function canPostMessage(
  role: CompanyRole,
  channel: { is_archived: boolean },
): boolean {
  if (channel.is_archived) return false
  return can(role, "post_message")
}

/** May this person rename or archive a channel? */
export function canManageChannel(role: CompanyRole): boolean {
  return can(role, "manage_channel")
}

/** Does this message mention this member? */
export function isMentioned(message: CompanyMessage, memberId: string): boolean {
  return Array.isArray(message.mention_member_ids)
    ? message.mention_member_ids.includes(memberId)
    : false
}
