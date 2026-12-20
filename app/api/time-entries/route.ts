import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { data, error } = await supabase.from("time_entries").select("*").eq("user_id", user.id).order("started_at", { ascending: false }).limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ entries: data ?? [] })
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const description = typeof body?.description === "string" ? body.description : null
  const started_at = typeof body?.started_at === "string" ? body.started_at : new Date().toISOString()
  const ended_at = typeof body?.ended_at === "string" ? body.ended_at : null
  const duration_minutes = typeof body?.duration_minutes === "number" ? body.duration_minutes : null
  const { data, error } = await supabase.from("time_entries").insert({
    user_id: user.id, description, started_at, ended_at, duration_minutes,
  }).select("*").single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ entry: data })
}
