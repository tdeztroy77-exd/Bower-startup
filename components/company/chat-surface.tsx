"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { MessagesSquare } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { Panel } from "@/components/dashboard/panel"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { ChannelList } from "./channel-list"
import { MessageList } from "./message-list"
import { MessageComposer } from "./message-composer"
import type { CompanyChannel, CompanyMessage } from "@/lib/company/types"

export interface ChatMember {
  id: string
  name: string
}

export interface ChatViewer {
  id: string
  name: string
  role: string
}

/**
 * The chat surface.
 *
 * It owns the state: the channel list, the open channel, the messages
 * and the live subscription.
 *
 * The subscription listens to the WHOLE company rather than the open
 * channel, so a message that arrives in a channel you are not reading
 * still moves its badge. It is one subscription for the surface, not
 * one per channel.
 *
 * Nothing here is allowed to take the page down. A channel list that
 * will not load leaves an empty state; a Realtime subscription that
 * will not open says "live updates off" and the conversation still
 * works on the next refresh.
 */
export function ChatSurface({
  companyId,
  viewer,
  members,
  canPost,
  canCreate,
  canDeleteAny,
}: {
  companyId: string
  viewer: ChatViewer
  members: ChatMember[]
  canPost: boolean
  canCreate: boolean
  canDeleteAny: boolean
}) {
  const [channels, setChannels] = useState<CompanyChannel[]>([])
  const [unread, setUnread] = useState<Record<string, number>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const [messages, setMessages] = useState<CompanyMessage[]>([])
  /** The channel the loaded messages belong to. */
  const [messagesFor, setMessagesFor] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingConversation, setLoadingConversation] = useState(false)
  const [conversationError, setConversationError] = useState<string | null>(null)
  const [live, setLive] = useState(true)
  const [mobileView, setMobileView] = useState<"list" | "conversation">("list")

  /** The open channel, read by the subscription callback. */
  const openIdRef = useRef<string | null>(null)
  /** The browser Supabase client, so the subscription can be removed. */
  const supabaseRef = useRef<any>(null)
  /** Guards the "load older" request against a second one firing. */
  const loadingOlder = useRef(false)

  useEffect(() => {
    openIdRef.current = openId
  }, [openId])

  const loadChannels = useCallback(async () => {
    try {
      const response = await fetch("/api/company/channels")
      if (!response.ok) return
      const data = await response.json()
      setChannels(data.channels ?? [])
      setUnread(data.unread ?? {})
    } catch {
      // The list is the surface. If it cannot load, say so quietly and
      // leave the empty state to explain.
    }
  }, [])

  useEffect(() => {
    void loadChannels().finally(() => setLoading(false))
  }, [loadChannels])

  // Opening a channel loads it and marks it read.
  useEffect(() => {
    if (!openId) return
    let cancelled = false
    setLoadingConversation(true)
    setConversationError(null)

    void (async () => {
      try {
        const response = await fetch("/api/company/channels/" + openId)
        if (!response.ok) throw new Error("The conversation could not be loaded.")
        const data = await response.json()
        if (cancelled) return
        setMessages(data.messages ?? [])
        setMessagesFor(openId)
        setHasMore(data.has_more ?? false)
      } catch {
        if (cancelled) return
        // The conversation stays empty and says why. A spinner that
        // never ends is worse than an honest line.
        setMessages([])
        setMessagesFor(openId)
        setConversationError("The conversation could not be loaded.")
      } finally {
        if (!cancelled) setLoadingConversation(false)
      }
    })()

    // Unread is derived from the cursor, so marking read IS moving the
    // cursor. There is nothing to clear.
    setUnread((prev) => ({ ...prev, [openId]: 0 }))
    void fetch("/api/company/channels/" + openId + "/read", { method: "POST" }).catch(() => {})

    return () => {
      cancelled = true
    }
  }, [openId])

  // Live updates, for the whole company.
  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    let channel: any = null

    try {
      const supabase = createClient()
      supabaseRef.current = supabase

      channel = supabase
        .channel("company-chat-" + companyId)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "company_messages",
            filter: "company_id=eq." + companyId,
          },
          (payload: any) => {
            const message = payload.new as CompanyMessage
            if (!message || !message.id || message.deleted_at) return

            if (message.channel_id === openIdRef.current) {
              setMessages((prev) =>
                prev.some((m) => m.id === message.id) ? prev : [...prev, message],
              )
              // The reader is looking at it, so it counts as read.
              void fetch("/api/company/channels/" + message.channel_id + "/read", {
                method: "POST",
              }).catch(() => {})
            } else {
              setUnread((prev) => ({
                ...prev,
                [message.channel_id]: (prev[message.channel_id] ?? 0) + 1,
              }))
            }
          },
        )
        .subscribe((status: string) => {
          if (cancelled) return
          if (status === "SUBSCRIBED") setLive(true)
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            setLive(false)
          }
        })
    } catch {
      setLive(false)
    }

    return () => {
      cancelled = true
      try {
        if (channel) void supabaseRef.current?.removeChannel(channel)
      } catch {
        // The channel is already gone.
      }
    }
  }, [companyId])

  const open = useMemo(
    () => channels.find((channel) => channel.id === openId) ?? null,
    [channels, openId],
  )

  function openChannel(id: string) {
    setOpenId(id)
    setMobileView("conversation")
  }

  async function createChannel(name: string, description: string | null) {
    const response = await fetch("/api/company/channels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description: description ?? undefined }),
    })
    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      throw new Error(data.error ?? "The channel could not be created")
    }
    const data = await response.json()
    const channel = data.channel as CompanyChannel
    setChannels((prev) => (prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]))
    openChannel(channel.id)
  }

  function handleSent(message: CompanyMessage) {
    setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
  }

  async function editMessage(id: string, body: string) {
    if (!openId) return
    try {
      const response = await fetch("/api/company/channels/" + openId + "/messages/" + id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      })
      if (!response.ok) return
      const data = await response.json()
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? (data.message as CompanyMessage) : m)),
      )
    } catch {
      // The message stays as it was.
    }
  }

  async function deleteMessage(id: string) {
    if (!openId) return
    try {
      const response = await fetch("/api/company/channels/" + openId + "/messages/" + id, {
        method: "DELETE",
      })
      if (!response.ok) return
      setMessages((prev) =>
        prev.map((m) =>
          m.id === id ? { ...m, deleted_at: new Date().toISOString() } : m,
        ),
      )
    } catch {
      // The message stays; the conversation is unchanged.
    }
  }

  async function loadOlder() {
    if (!openId || !hasMore || loadingOlder.current) return
    const oldest = messages[0]
    if (!oldest) return

    loadingOlder.current = true
    try {
      const response = await fetch(
        "/api/company/channels/" + openId + "?before=" + encodeURIComponent(oldest.created_at),
      )
      if (!response.ok) return
      const data = await response.json()
      const older = (data.messages ?? []) as CompanyMessage[]
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id))
        return [...older.filter((m) => !known.has(m.id)), ...prev]
      })
      setHasMore(data.has_more ?? false)
    } catch {
      // Keep what is on screen.
    } finally {
      loadingOlder.current = false
    }
  }

  const ready = open !== null && messagesFor === open.id && !loadingConversation

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
      <div
        className={cn(
          "min-w-0",
          mobileView === "conversation" && "hidden lg:block",
        )}
      >
        <ChannelList
          channels={channels}
          unread={unread}
          openId={openId}
          loading={loading}
          canCreate={canCreate}
          onOpen={openChannel}
          onCreate={createChannel}
        />
      </div>

      <div
        className={cn(
          "min-w-0",
          mobileView === "list" && "hidden lg:block",
        )}
      >
        {open ? (
          <div className="flex h-[70vh] min-h-[420px] flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card">
            <div className="flex items-start gap-2 border-b border-border/70 px-4 py-3">
              <button
                type="button"
                onClick={() => setMobileView("list")}
                className="-ml-1 shrink-0 rounded-lg px-2 py-1 text-[12.5px] text-muted-foreground transition-colors duration-150 hover:text-foreground lg:hidden"
              >
                &larr; Channels
              </button>

              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[13.5px] font-semibold text-foreground">
                  {open.name}
                </h2>
                <div className="mt-0.5 flex items-baseline gap-2">
                  {open.description ? (
                    <p className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground">
                      {open.description}
                    </p>
                  ) : null}
                  {/* The live status sits on the second line. On a
                      phone the title needs the width more than the
                      status does. */}
                  {!live ? (
                    <span className="shrink-0 text-[10.5px] text-muted-foreground">
                      live updates off
                    </span>
                  ) : null}
                </div>
              </div>

              {open.is_archived ? (
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
                  archived
                </span>
              ) : null}
            </div>

            {conversationError ? (
              <div className="flex min-h-0 flex-1 items-center justify-center px-4">
                <p className="text-[13px] text-destructive">{conversationError}</p>
              </div>
            ) : ready ? (
              <MessageList
                key={open.id}
                messages={messages}
                viewerId={viewer.id}
                canDeleteAny={canDeleteAny}
                hasMore={hasMore}
                onLoadOlder={() => void loadOlder()}
                onEdit={(id, body) => void editMessage(id, body)}
                onDelete={(id) => void deleteMessage(id)}
              />
            ) : (
              <div className="flex min-h-0 flex-1 items-center justify-center px-4">
                <p className="text-[13px] text-muted-foreground">
                  Loading the conversation&hellip;
                </p>
              </div>
            )}

            <MessageComposer
              channelId={open.id}
              members={members}
              canPost={canPost && !open.is_archived}
              reason={
                open.is_archived
                  ? "This channel is closed."
                  : "You have read access to this channel."
              }
              onSent={handleSent}
            />
          </div>
        ) : (
          <Panel title="Chat">
            <EmptyBlock
              icon={MessagesSquare}
              title="Pick a channel"
              description="Conversations appear in the list on the left."
            />
          </Panel>
        )}
      </div>
    </div>
  )
}
