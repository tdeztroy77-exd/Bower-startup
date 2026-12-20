"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { MessageSquare } from "lucide-react"

type ChatMessage = { id: string; body: string; created_at: string }

export function ChatManager({ initial, initialHasMore = false }: { initial: ChatMessage[]; initialHasMore?: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(initialHasMore)

  async function send() {
    if (!text.trim()) return
    setBusy(true)
    const res = await fetch("/api/chat-messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: text }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.message) setMessages((prev) => [...prev, data.message])
    setText("")
    setBusy(false)
  }

  async function remove(id: string) {
    const res = await fetch(`/api/chat-messages/${id}`, { method: "DELETE" })
    if (res.ok) setMessages((prev) => prev.filter((m) => m.id !== id))
  }

  async function loadMore() {
    if (!hasMore || loadingMore || messages.length === 0) return
    setLoadingMore(true)
    const cursor = messages[messages.length - 1].created_at
    const res = await fetch(`/api/chat-messages?cursor=${encodeURIComponent(cursor)}&limit=50`)
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      const next = data.messages ?? []
      setMessages((prev) => [...prev, ...next])
      setHasMore(Boolean(data.nextCursor))
    }
    setLoadingMore(false)
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 px-5 py-4">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              send()
            }
          }}
        />
        <Button size="sm" className="rounded-lg" onClick={send} disabled={busy || !text.trim()}>
          Send
        </Button>
      </div>
      {messages.length === 0 ? (
        <div className="px-5 py-4">
          <EmptyBlock icon={MessageSquare} title="No messages yet" description="Send your first message." />
        </div>
      ) : (
        <div className="divide-y divide-border/60">
          {messages.map((m) => (
            <div key={m.id} className="flex items-center justify-between px-5 py-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">{m.body}</p>
                <p className="text-[11px] text-muted-foreground">{new Date(m.created_at).toLocaleString()}</p>
              </div>
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(m.id)}>
                Delete
              </Button>
            </div>
          ))}
          {hasMore ? (
            <div className="px-5 py-3">
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading..." : "Load more"}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
