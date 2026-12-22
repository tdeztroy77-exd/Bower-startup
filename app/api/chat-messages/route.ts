import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { checkRateLimit } from "@/lib/rate-limit"

export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(request.url)
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 50), 1), 100)
  const cursor = url.searchParams.get("cursor")

  let query = supabase
    .from("chat_messages")
    .select("id, body, created_at")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(limit)

  if (cursor) {
    query = query.gt("created_at", cursor)
  }

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const messages = data ?? []
  const nextCursor = messages.length === limit ? messages[messages.length - 1].created_at : null
  return NextResponse.json({ messages, nextCursor })
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const rl = await checkRateLimit(`chat:${user.id}`, 30, 60_000)
  if (!rl.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": String(rl.retryAfter) } })
  const body = await request.json().catch(() => ({}))
  const text = typeof body?.body === "string" ? body.body.trim() : ""
  if (!text) return NextResponse.json({ error: "Message is required" }, { status: 400 })
  const { data, error } = await supabase
    .from("chat_messages")
    .insert({ user_id: user.id, body: text })
    .select("id, body, created_at")
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ message: data })
}
