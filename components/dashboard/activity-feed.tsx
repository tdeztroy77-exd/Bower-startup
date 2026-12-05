"use client"

import { useMemo, useState } from "react"
import { Bell, Inbox } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  ACTIVITY_ICON,
  SEVERITY_RAIL,
  SEVERITY_TONE,
  applyFilter,
  collapseRepeats,
  eventLine,
  groupByDay,
  relativeTime,
  type ActivityFilter,
  type ActivityItem,
} from "@/lib/notifications"
import { avatarTint, initials } from "@/components/company/tokens"

const FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "action", label: "Needs you" },
  { id: "unread", label: "Unread" },
]

/**
 * The activity feed.
 *
 * One pattern, two surfaces: the workspace bell and the company bell
 * both render through here, so a notification looks the same
 * wherever a person meets it.
 *
 * What this is NOT: a stack of cards. Every earlier version of the
 * notification list treated each item as a little panel with an icon
 * tile, a heading, a paragraph and a coloured type chip. That is four
 * boxes per event, and it is why the feed read as generic — it had
 * the shape of a design system rather than the shape of an activity.
 *
 * What it is: a sentence, an avatar and a time. The row is one
 * continuous line of text that reads as a sentence, because that is
 * the fastest form of information a person can scan.
 */
export function ActivityFeed({
  items,
  onSelect,
  freshIds,
  emptyTitle = "Nothing yet.",
  emptyDescription = "Invitations, role changes and calendar updates land here.",
  emptyIcon: EmptyIcon = Bell,
  className,
}: {
  items: ActivityItem[]
  onSelect: (item: ActivityItem) => void
  /** Ids that arrived since the last render, so they can animate in. */
  freshIds?: Set<string>
  emptyTitle?: string
  emptyDescription?: string
  emptyIcon?: typeof Bell
  className?: string
}) {
  const [filter, setFilter] = useState<ActivityFilter>("all")

  const visible = useMemo(() => applyFilter(items, filter), [items, filter])
  const groups = useMemo(() => groupByDay(visible), [visible])
  const unread = items.filter((item) => !item.is_read).length

  if (items.length === 0) {
    return (
      <div className="px-6 py-12 text-center">
        <span className="mx-auto mb-3 grid size-11 place-items-center rounded-2xl bg-muted/70 text-muted-foreground">
          <EmptyIcon className="size-5" strokeWidth={1.8} />
        </span>
        <p className="text-sm font-semibold text-foreground">{emptyTitle}</p>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          {emptyDescription}
        </p>
      </div>
    )
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {/* The filters are peers, so they sit on one line. */}
      <div className="flex items-center gap-1 border-b border-border/60 px-4 py-2">
        {FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
            className={cn(
              "rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors duration-200",
              filter === option.id
                ? "bg-secondary text-primary"
                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {option.label}
            {option.id === "unread" && unread > 0 ? (
              <span className="ml-1 tabular">{unread}</span>
            ) : null}
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <Inbox className="mx-auto mb-2 size-5 text-muted-foreground/60" strokeWidth={1.8} />
          <p className="text-[13px] text-muted-foreground">Nothing in this filter.</p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          {groups.map((group) => (
            <section key={group.day}>
              <div className="sticky top-0 z-10 border-y border-border/50 bg-background/90 px-4 py-1.5 backdrop-blur-md">
                <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {group.day}
                </h3>
              </div>

              <ul className="divide-y divide-border/50">
                {collapseRepeats(group.items).map(({ item, count }, index) => {
                  const line = eventLine(item)
                  const Icon = ACTIVITY_ICON[item.type] ?? Bell
                  const fresh = freshIds?.has(item.id)

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onSelect(item)}
                        style={{ animationDelay: Math.min(index, 12) * 22 + "ms" }}
                        className={cn(
                          "group relative flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150",
                          "hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none",
                          fresh && "anim-notify-in",
                        )}
                      >
                        {/* The severity rail. Only an unread event
                            carries one — a rail on every row makes
                            every row look urgent. */}
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute inset-y-0 left-0 w-[3px] transition-opacity duration-300",
                            item.is_read ? "opacity-0" : "opacity-100",
                            SEVERITY_RAIL[item.severity] ?? SEVERITY_RAIL.info,
                          )}
                        />

                        {/* A face, when there is a person. A glyph
                            when the event was the system doing it. */}
                        {line.actor ? (
                          <span
                            className={cn(
                              "grid size-8 shrink-0 place-items-center rounded-full text-[10.5px] font-bold",
                              avatarTint(item.actor_user_id ?? line.actor),
                            )}
                            title={line.actor}
                          >
                            {initials(line.actor)}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "grid size-8 shrink-0 place-items-center rounded-full",
                              SEVERITY_TONE[item.severity] ?? SEVERITY_TONE.info,
                            )}
                          >
                            <Icon className="size-3.5" strokeWidth={2} />
                          </span>
                        )}

                        <span className="min-w-0 flex-1">
                          {/* The sentence flows as one paragraph of inline
                              text, so a wrapped line returns to the left
                              edge of the block. As two flex items the
                              continuation started under the verb, which
                              reads as centred. */}
                          <span className="block text-[13px] sm:truncate">
                            {line.actor ? (
                              <>
                                <span className="font-semibold text-foreground">
                                  {line.actor}
                                </span>
                                {" "}
                              </>
                            ) : null}
                            <span className="text-foreground">{line.action}</span>
                          </span>
                          {line.object ? (
                            <span className="mt-0.5 block text-[11.5px] leading-5 text-muted-foreground sm:truncate">
                              {line.object}
                            </span>
                          ) : null}
                        </span>

                        {count > 1 ? (
                          <span
                            className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10.5px] font-semibold tabular text-muted-foreground"
                            title={`${count} similar events`}
                          >
                            ×{count}
                          </span>
                        ) : null}

                        <span className="shrink-0 text-[10.5px] tabular text-muted-foreground">
                          {relativeTime(item.created_at)}
                        </span>

                        {!item.is_read ? (
                          <span
                            aria-label="Unread"
                            className="size-1.5 shrink-0 rounded-full bg-primary"
                          />
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
