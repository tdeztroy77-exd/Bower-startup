/**
 * The notification vocabulary.
 *
 * A notification that reads "Lease expiring — Kilimani Court expires in 30 days"
 * is a box with two lines of text in it. It tells a person there was
 * an event and gives them a noun to search for later. It does not
 * tell them what happened or who did it.
 *
 * The pattern every serious product converged on is the same: an
 * event LINE that answers three questions in the order a person asks
 * them — who did it, what they did, and to what. Linear, GitHub,
 * Slack, Stripe and Notion all render notifications as a sentence
 * because the sentence is scannable and the eye learns where to
 * look.
 *
 * So every notification in Bower is stored as a sentence's three
 * parts and rendered as one line.
 */
import type { LucideIcon } from "lucide-react"
import {
  AtSign,
  Bell,
  CalendarClock,
  CalendarPlus,
  CalendarX2,
  CircleDollarSign,
  FileText,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  Wrench,
} from "lucide-react"

/** The shape both bells agree on. */
export interface ActivityItem {
  id: string
  type: string
  title: string
  message: string
  severity: "info" | "warning" | "critical" | "success"
  link: string | null
  is_read: boolean
  created_at: string
  /** Who did it. Null for system events. */
  actor_name?: string | null
  actor_user_id?: string | null
  /** What it was about. */
  entity_type?: string | null
  entity_id?: string | null
  audience?: string | null
}

/**
 * The icon for an event type.
 *
 * The icon is the fallback for a system event — something that
 * happened to the workspace rather than to a person. When there IS a
 * person, their avatar is used instead, because a face carries more
 * information than a glyph.
 */
export const ACTIVITY_ICON: Record<string, LucideIcon> = {
  invite_accepted: UserCheck,
  invite_revoked: UserX,
  event_created: CalendarPlus,
  event_updated: CalendarClock,
  event_deleted: CalendarX2,
  role_changed: ShieldCheck,
  member_removed: UserMinus,
  member_added: UserPlus,
  member_assigned: UserCheck,
  landlord_assigned: UserCheck,
  lease_expiring: FileText,
  lease_expired: FileText,
  payment_late: CircleDollarSign,
  payment_received: CircleDollarSign,
  document_expiring: FileText,
  maintenance_raised: Wrench,
  maintenance_overdue: Wrench,
  chat_mention: AtSign,
}

/** The leading rail for a severity. Quiet by design. */
export const SEVERITY_RAIL: Record<string, string> = {
  info: "bg-border",
  success: "bg-live",
  warning: "bg-warning",
  critical: "bg-destructive",
}

/** The tone of the icon tile for a system event. */
export const SEVERITY_TONE: Record<string, string> = {
  info: "bg-muted text-muted-foreground",
  success: "bg-live/12 text-live",
  warning: "bg-warning/14 text-warning",
  critical: "bg-destructive/12 text-destructive",
}

/**
 * The three parts of an event line.
 *
 * `action` is the sentence's verb phrase and `object` is what it
 * happened to. The stored title and message are already written in
 * that shape — "Role changed" and "Joseph is now a Manager" — so the
 * reader sees one continuous sentence instead of a heading and a
 * paragraph.
 */
export interface EventLine {
  actor: string | null
  action: string
  object: string | null
}

export function eventLine(item: ActivityItem): EventLine {
  const action = item.title?.trim() || "Something happened"
  const object = item.message?.trim() || null
  const actor = item.actor_name?.trim() || null
  return { actor, action, object }
}

/** "Today", "Yesterday", or a date. */
export function dayLabel(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "Earlier"
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()

  if (sameDay(date, today)) return "Today"
  if (sameDay(date, yesterday)) return "Yesterday"
  return date.toLocaleDateString("en-KE", { day: "numeric", month: "short" })
}

/** Compact relative time — "now", "4m", "2h", "3d", then a date. */
export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return ""
  const diff = Date.now() - then
  if (diff < 0) return "now"
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return "now"
  if (minutes < 60) return minutes + "m"
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + "h"
  const days = Math.floor(hours / 24)
  if (days < 30) return days + "d"
  return new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" })
}

/** One day bucket of the feed. */
export interface ActivityGroup {
  day: string
  items: ActivityItem[]
}

/**
 * The feed, grouped by day.
 *
 * Days are the structure the eye navigates. A wall of timestamps is
 * a wall nobody reads.
 */
export function groupByDay(items: ActivityItem[]): ActivityGroup[] {
  const map = new Map<string, ActivityItem[]>()
  for (const item of items) {
    const key = dayLabel(item.created_at)
    const bucket = map.get(key)
    if (bucket) bucket.push(item)
    else map.set(key, [item])
  }
  return [...map.entries()].map(([day, groupItems]) => ({ day, items: groupItems }))
}

/**
 * One line of the feed, with the number of events behind it.
 */
export interface CollapsedItem {
  /** The most recent event in the run. */
  item: ActivityItem
  /** How many events this line stands for. */
  count: number
}

/**
 * Collapse repeats.
 *
 * The rule every mature feed converged on: several events by the same
 * person, of the same kind, close together are ONE line. Four role
 * changes by one administrator in an afternoon is four lines of noise
 * and one fact — that administrator changed four roles.
 *
 * Only runs that share an actor AND a type collapse. "Ada changed a
 * role" and "Ada created an event" are two different facts, and
 * merging them would hide the second one.
 *
 * The window is six hours. Long enough to catch an afternoon of
 * work, short enough that yesterday and today never merge.
 */
export function collapseRepeats(
  items: ActivityItem[],
  windowMs = 6 * 3_600_000,
): CollapsedItem[] {
  const collapsed: CollapsedItem[] = []

  for (const item of items) {
    const previous = collapsed[collapsed.length - 1]
    const sameActor =
      previous?.item.actor_user_id != null &&
      previous.item.actor_user_id === item.actor_user_id
    const sameType = previous?.item.type === item.type
    const withinWindow =
      previous != null &&
      Math.abs(
        new Date(previous.item.created_at).getTime() - new Date(item.created_at).getTime(),
      ) <= windowMs

    if (previous && sameActor && sameType && withinWindow) {
      previous.count += 1
      continue
    }

    collapsed.push({ item, count: 1 })
  }

  return collapsed
}

/** The filters the feed offers. */
export type ActivityFilter = "all" | "unread" | "action"

/**
 * A notification that needs a decision, as opposed to one that is
 * simply news.
 *
 * Linear filters its inbox down to work that needs a human. A lease
 * expiring in 30 days is news; a maintenance job that is overdue and
 * has nobody on it is a decision.
 */
const ACTION_TYPES = new Set([
  "lease_expired",
  "payment_late",
  "maintenance_overdue",
  "document_expiring",
  "invite_revoked",
  "member_removed",
  "event_deleted",
])

export function applyFilter(
  items: ActivityItem[],
  filter: ActivityFilter,
): ActivityItem[] {
  if (filter === "unread") return items.filter((item) => !item.is_read)
  if (filter === "action") {
    return items.filter(
      (item) => !item.is_read || ACTION_TYPES.has(item.type) || item.severity === "critical",
    )
  }
  return items
}

export { Bell }
