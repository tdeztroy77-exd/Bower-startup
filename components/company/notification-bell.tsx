"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Bell, Check, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { createClient } from "@/lib/supabase/client"
import { ActivityFeed } from "@/components/dashboard/activity-feed"
import type { ActivityItem } from "@/lib/notifications"

/**
 * The company notification bell.
 *
 * Company notifications live in the same `notifications` table as
 * everything else in Bower, tagged with a `company_id`. This bell
 * shows the company-scoped ones; the workspace bell in the header
 * shows the lot, so nothing is hidden by being in the wrong place.
 *
 * Updates arrive over Supabase Realtime — no polling.
 *
 * The list renders through the shared activity feed, so it is the
 * same sentence-and-avatar row as the workspace bell rather than a
 * second design.
 */
export function NotificationBell({
  companyId,
  userId,
}: {
  companyId: string
  userId: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<ActivityItem[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(false)
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set())
  const knownIds = useRef<Set<string>>(new Set())

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch("/api/company/notifications?limit=50")
      if (!response.ok) return
      const data = await response.json()
      const next = (Array.isArray(data?.notifications) ? data.notifications : []) as ActivityItem[]

      // Anything we have not seen before gets the arrival animation.
      const arriving = next.filter((item) => !knownIds.current.has(item.id)).map((item) => item.id)
      if (arriving.length > 0 && knownIds.current.size > 0) {
        setFreshIds(new Set(arriving))
        window.setTimeout(() => setFreshIds(new Set()), 1200)
      }
      knownIds.current = new Set(next.map((item) => item.id))

      setItems(next)
      setUnread(Number(data?.unread ?? 0))
    } catch {
      // Leave whatever is on screen.
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Live updates.
  useEffect(() => {
    if (!companyId || !userId) return

    // Live updates are a nicety. If the channel cannot be opened, the bell
    // still works — it just needs a refresh. It must never take the page
    // down with it.
    try {
      const supabase = createClient()
      const channel = supabase
        .channel(`company-notifications-${userId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${userId}`,
          },
          () => void load(),
        )
        .subscribe()

      return () => {
        void supabase.removeChannel(channel)
      }
    } catch {
      return
    }
  }, [companyId, userId, load])

  async function markRead(notification: ActivityItem) {
    if (notification.is_read) {
      if (notification.link) router.push(notification.link)
      return
    }

    setItems((prev) =>
      prev.map((item) => (item.id === notification.id ? { ...item, is_read: true } : item)),
    )
    setUnread((count) => Math.max(0, count - 1))

    try {
      await fetch(`/api/company/notifications/${notification.id}/read`, { method: "PATCH" })
    } catch {
      // Optimistic: the next load will reconcile it.
    }

    if (notification.link) {
      setOpen(false)
      router.push(notification.link)
    }
  }

  async function markAllRead() {
    setItems((prev) => prev.map((item) => ({ ...item, is_read: true })))
    setUnread(0)

    try {
      await fetch("/api/company/notifications/read-all", { method: "PATCH" })
    } catch {
      void load()
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Company notifications${unread ? ` (${unread} unread)` : ""}`}
        className="relative rounded-full text-brand-ink-foreground/80 transition-colors hover:bg-brand-ink-foreground/10 hover:text-brand-ink-foreground"
        onClick={() => setOpen(true)}
      >
        <Bell className="size-[18px]" />
        {unread > 0 ? (
          <span className="anim-pop absolute top-0.5 right-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-live px-1 text-[10px] font-semibold text-live-foreground ring-2 ring-brand-ink">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-sm">
          <SheetHeader className="text-left">
            <SheetTitle className="text-[15px] font-semibold tracking-[-0.01em]">
              Company notifications
            </SheetTitle>
            <SheetDescription className="text-xs">
              {unread > 0 ? `${unread} unread` : "All caught up"}
            </SheetDescription>
          </SheetHeader>

          {/* The list is exactly as wide as the sheet. An earlier version
              pulled it 24px wider on each side with a negative margin, which
              pushed the severity rail off the left edge of the sheet and
              clipped the timestamps off the right — on a phone, the unread
              dot was cut in half. Only the sticky day header bleeds now,
              and the container clips it. */}
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <ActivityFeed
                items={items}
                onSelect={(item) => void markRead(item)}
                freshIds={freshIds}
                emptyTitle="Nothing yet."
                emptyDescription="Invitations, role changes and calendar updates land here."
              />
            )}
          </div>

          {unread > 0 ? (
            <div className="border-t border-border/70 px-6 py-3">
              <Button variant="ghost" size="sm" onClick={markAllRead} className="h-8 w-full rounded-lg">
                <Check className="mr-1.5 size-3.5" />
                Mark all read
              </Button>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  )
}
