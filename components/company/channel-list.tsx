"use client"

import { useState } from "react"
import { Archive, Hash, Lock, Plus, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Panel } from "@/components/dashboard/panel"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Button } from "@/components/ui/button"
import type { CompanyChannel } from "@/lib/company/types"

/**
 * The channel list.
 *
 * A list of rows, the way a Slack sidebar is a list of rows. The
 * unread badge is the only thing that is allowed to shout.
 *
 * The three kinds of channel are told apart by their icon rather
 * than by a label: a company room, a landlord's own room, and a room
 * that has been closed.
 */
export function ChannelList({
  channels,
  unread,
  openId,
  loading,
  canCreate,
  onOpen,
  onCreate,
}: {
  channels: CompanyChannel[]
  unread: Record<string, number>
  openId: string | null
  loading: boolean
  /** Admins and managers may open a channel and create one. */
  canCreate: boolean
  onOpen: (id: string) => void
  onCreate: (name: string, description: string | null) => Promise<void>
}) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || busy) return

    setBusy(true)
    setError(null)
    try {
      await onCreate(trimmed, description.trim() || null)
      setName("")
      setDescription("")
      setCreating(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : "The channel could not be created")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Channels"
      bodyClassName="p-0"
      action={
        canCreate ? (
          <button
            type="button"
            onClick={() => setCreating((value) => !value)}
            aria-label="New channel"
            aria-expanded={creating}
            className="rounded-lg p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground"
          >
            {creating ? (
              <X className="size-4" strokeWidth={1.9} />
            ) : (
              <Plus className="size-4" strokeWidth={1.9} />
            )}
          </button>
        ) : null
      }
    >
      {creating ? (
        <form onSubmit={submit} className="space-y-2 border-b border-border/70 px-4 py-3">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Channel name"
            aria-label="Channel name"
            autoFocus
            className="w-full rounded-lg border border-border/80 bg-background px-2.5 py-1.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary/60"
          />
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What is it for? (optional)"
            aria-label="Channel description"
            className="w-full rounded-lg border border-border/80 bg-background px-2.5 py-1.5 text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary/60"
          />
          {error ? <p className="text-[11.5px] text-destructive">{error}</p> : null}
          <div className="flex items-center gap-1.5">
            <Button size="sm" type="submit" disabled={busy || !name.trim()}>
              Create
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="space-y-px p-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-9 animate-pulse rounded-lg bg-muted/60" />
          ))}
        </div>
      ) : channels.length === 0 ? (
        <EmptyBlock
          icon={Hash}
          title="No channels yet"
          description="A channel appears here for every landlord on the register, and for the rooms your company talks in."
        />
      ) : (
        <ul className="divide-y divide-border/60">
          {channels.map((channel) => {
            const count = unread[channel.id] ?? 0
            const active = channel.id === openId
            return (
              <li key={channel.id}>
                <button
                  type="button"
                  onClick={() => onOpen(channel.id)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors duration-150",
                    "hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none",
                    active && "bg-secondary/50",
                  )}
                >
                  {channel.is_archived ? (
                    <Archive className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                  ) : channel.kind === "landlord" ? (
                    <Lock className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                  ) : (
                    <Hash className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.8} />
                  )}
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-[13px]",
                      active ? "font-semibold text-foreground" : "text-foreground",
                    )}
                  >
                    {channel.name}
                  </span>
                  {count > 0 ? (
                    <span className="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[10.5px] font-semibold tabular text-primary-foreground">
                      {count > 99 ? "99+" : count}
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
