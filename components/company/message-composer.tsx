"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { CompanyMessage } from "@/lib/company/types"

/**
 * The composer.
 *
 * The @ list is a suggestion, not a picker: the members are the
 * company's, and the token is whatever was typed after the @. The
 * server resolves the mention from the text, so the client never sends
 * a member id.
 *
 * A failed send keeps the text. Losing what somebody typed because
 * the network hiccuped is the one failure a chat must not have.
 */
export function MessageComposer({
  channelId,
  members,
  canPost,
  reason,
  onSent,
}: {
  channelId: string
  members: Array<{ id: string; name: string }>
  canPost: boolean
  /** Why the composer is closed, when it is. */
  reason?: string | null
  onSent: (message: CompanyMessage) => void
}) {
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // The textarea grows with what is written in it, up to a point.
  // A one-line composer hides the message you are sending.
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [body])

  const suggestions = useMemo(() => {
    const match = /@([\p{L}\p{N}._-]*)$/u.exec(body)
    if (!match) return []
    const typed = match[1].toLowerCase()
    if (!typed) return members.slice(0, 6)
    return members
      .filter((member) => member.name.toLowerCase().includes(typed))
      .slice(0, 6)
  }, [body, members])

  function insertMention(name: string) {
    const match = /@[\p{L}\p{N}._-]*$/u.exec(body)
    if (!match) return
    const next = body.slice(0, match.index) + `@${name} `
    setBody(next)
    textareaRef.current?.focus()
  }

  async function send() {
    const text = body.trim()
    if (!text || sending) return
    setSending(true)
    setError(null)
    try {
      const response = await fetch(`/api/company/channels/${channelId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error ?? "The message could not be sent")
      }
      const data = await response.json()
      setBody("")
      onSent(data.message)
    } catch (e) {
      // The text stays in the composer on purpose.
      setError(e instanceof Error ? e.message : "The message could not be sent")
    } finally {
      setSending(false)
    }
  }

  if (!canPost) {
    return (
      <div className="border-t border-border/70 px-4 py-3">
        <p className="text-[12px] text-muted-foreground">
          {reason ?? "You have read access to this channel."}
        </p>
      </div>
    )
  }

  return (
    <div className="border-t border-border/70 px-3 py-3">
      {suggestions.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {suggestions.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => insertMention(member.name)}
                className="rounded-full bg-muted px-2.5 py-1 text-[11.5px] text-foreground transition-colors duration-150 hover:bg-secondary"
              >
                @{member.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              void send()
            }
          }}
          placeholder="Write a message"
          rows={1}
          aria-label="Write a message"
          className="min-h-[38px] max-h-40 flex-1 resize-none rounded-xl border border-border/80 bg-background px-3 py-2 text-[13px] leading-5 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary/60"
        />
        <Button
          type="button"
          size="icon"
          onClick={() => void send()}
          disabled={sending || !body.trim()}
          aria-label="Send message"
        >
          <Send className="size-4" strokeWidth={2} />
        </Button>
      </div>

      {error ? (
        <p className="mt-2 text-[11.5px] text-destructive">{error}</p>
      ) : null}
    </div>
  )
}
