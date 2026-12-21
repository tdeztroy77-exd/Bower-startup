import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { AUTOMATION_TRIGGERS } from "@/lib/automations/triggers"

export const runtime = "nodejs"

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { data, error } = await supabase.from("automations").select("*").eq("user_id", user.id).order("created_at", { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ automations: data ?? [] })
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 })
  const allowedTriggers = new Set(AUTOMATION_TRIGGERS.map((item) => item.value as string))
  const trigger_event = typeof body?.trigger_event === "string" && allowedTriggers.has(body.trigger_event)
    ? body.trigger_event
    : "maintenance.created"
  const action_type = "notify"
  const rawConfig = body?.config && typeof body.config === "object" ? body.config : {}
  const config = typeof rawConfig.message === "string" ? { message: rawConfig.message.slice(0, 400) } : {}
  const { data, error } = await supabase.from("automations").insert({
    user_id: user.id, name, trigger_event, action_type, config,
  }).select("*").single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ automation: data })
}
