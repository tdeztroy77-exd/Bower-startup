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

  // Settings > Time tracking: honour the workspace switch and rounding rule.
  const { data: profile } = await supabase
    .from("user_profiles")
    .select("preferences")
    .eq("user_id", user.id)
    .maybeSingle()
  const prefs = (profile?.preferences || {}) as Record<string, string>
  if (prefs.time_tracking_enabled === "off") {
    return NextResponse.json({ error: "Time tracking is turned off in Settings" }, { status: 400 })
  }
  const rounding = Math.max(1, Math.min(60, Number(prefs.time_tracking_rounding) || 1))

  const description = typeof body?.description === "string" ? body.description.trim().slice(0, 500) || null : null
  const started_at = typeof body?.started_at === "string" ? body.started_at : new Date().toISOString()
  const ended_at = typeof body?.ended_at === "string" ? body.ended_at : null
  let duration_minutes = typeof body?.duration_minutes === "number" && Number.isFinite(body.duration_minutes)
    ? Math.round(body.duration_minutes)
    : null
  if (duration_minutes !== null) {
    if (duration_minutes < 0 || duration_minutes > 24 * 60) {
      return NextResponse.json({ error: "Duration must be between 0 and 1440 minutes" }, { status: 400 })
    }
    if (rounding > 1) {
      duration_minutes = Math.max(rounding, Math.round(duration_minutes / rounding) * rounding)
    }
  }
  const { data, error } = await supabase.from("time_entries").insert({
    user_id: user.id, description, started_at, ended_at, duration_minutes,
  }).select("*").single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ entry: data })
}
