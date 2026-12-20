"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Bell, Check, Loader2, ScanLine, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ActivityFeed } from "@/components/dashboard/activity-feed"
import type { ActivityItem } from "@/lib/notifications"

/**
 * The workspace notification bell.
 *
 * The list used to be a stack of small panels: a coloured dot, a
 * heading, a paragraph and a type chip, four boxes per event. It read
 * like a design system rather than like something that happened.
 *
 * It is now an activity stream — a sentence, a face and a time — and
 * the same component renders the company bell, so a notification
 * looks the same wherever a person meets it.
 */
export function NotificationsBell() {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<ActivityItem[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch("/api/notifications?limit=25")
      if (!r.ok) throw new Error("failed")
      const data = await r.json()
      setItems(Array.isArray(data) ? data : [])
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  // Lightweight poll every 60s while open; idle otherwise.
  useEffect(() => {
    if (!open) return
    load()
    const i = setInterval(load, 60_000)
    return () => clearInterval(i)
  }, [open, load])

  // Initial count poll on mount (for badge).
  useEffect(() => {
    fetch("/api/notifications?unread=1&limit=1")
      .then((r) => (r.ok ? r.json() : []))
      .then(() => {})
      .catch(() => {})
  }, [])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [open])

  const unread = items?.filter((n) => !n.is_read).length || 0

  const markAll = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    })
    setItems((prev) => prev?.map((n) => ({ ...n, is_read: true })) ?? prev)
  }

  const markRead = async (n: ActivityItem) => {
    if (n.is_read) return
    setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)) ?? prev)
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: n.id }),
    })
  }

  const clearRead = async () => {
    setItems((prev) => prev?.filter((n) => !n.is_read) ?? prev)
    await fetch("/api/notifications", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all_read: true }),
    })
  }

  const runScan = async () => {
    setScanning(true)
    try {
      const r = await fetch("/api/notifications/scan", { method: "POST" })
      const data = await r.json().catch(() => ({}))
      if (r.ok) {
        const total =
          (data.lease_inserted || 0) +
          (data.document_inserted || 0) +
          (data.recurring_inserted || 0) +
          (data.maintenance_inserted || 0)
        await load()
        router.refresh()
        return total
      }
      await load()
      return 0
    } finally {
      setScanning(false)
    }
  }

  const handleSelect = (n: ActivityItem) => {
    markRead(n)
    setOpen(false)
    if (n.link) router.push(n.link)
  }

  return (
    <div className="relative" ref={wrapperRef}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
        className="relative text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((o) => !o)}
      >
        <Bell className="size-[18px]" strokeWidth={1.9} />
        {unread > 0 && (
          <span className="absolute top-1.5 right-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-medium rounded-full bg-destructive text-destructive-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Button>

      {open && (
        <div
          className="fixed md:absolute left-2 right-2 md:left-auto md:right-0 top-[68px] md:top-12 z-50 w-auto md:w-[400px] max-h-[80vh] overflow-hidden rounded-2xl border bg-card shadow-xl flex flex-col"
          role="dialog"
          aria-label="Notifications"
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
            <div className="min-w-0">
              <h3 className="font-semibold text-sm tracking-[-0.01em]">Notifications</h3>
              <p className="text-xs text-muted-foreground">
                {unread > 0 ? `${unread} unread` : "All caught up"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                title="Scan for expiring leases and documents"
                aria-label="Scan for expiring leases and documents"
                onClick={() => void runScan()}
                disabled={scanning}
              >
                {scanning ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ScanLine className="size-3.5" />
                )}
              </Button>
              {items && items.some((n) => n.is_read) ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground"
                  aria-label="Clear read notifications"
                  onClick={() => void clearRead()}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
              {unread > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => void markAll()}
                >
                  <Check className="mr-1 size-3" />
                  Mark all read
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                className="size-7 md:hidden"
                onClick={() => setOpen(false)}
                aria-label="Close"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          {loading && items === null ? (
            <div className="space-y-2 p-3">
              {[...Array(4)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : (
            <ActivityFeed
              items={items ?? []}
              onSelect={handleSelect}
              emptyTitle="No notifications yet."
              emptyDescription="Run a scan to check for expiring leases, documents and overdue work."
            />
          )}
        </div>
      )}
    </div>
  )
}
