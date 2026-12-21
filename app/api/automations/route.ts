import { NextResponse, type NextRequest } from "next/server"
import { withAuth, successResponse, errorResponse } from "@/lib/api"
import { AUTOMATION_TRIGGERS } from "@/lib/automations/triggers"

export const runtime = "nodejs"

export const GET = withAuth(async (_request, { supabase, userId }) => {
  const { data, error } = await supabase
    .from("automations")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
  if (error) return errorResponse(error.message, 500)
  return successResponse({ automations: data ?? [] })
})

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => ({}))
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  if (!name) return errorResponse("Name is required", 400)
  const allowedTriggers = new Set(AUTOMATION_TRIGGERS.map((item) => item.value as string))
  const trigger_event = typeof body?.trigger_event === "string" && allowedTriggers.has(body.trigger_event)
    ? body.trigger_event
    : "maintenance.created"
  const action_type = "notify"
  const rawConfig = body?.config && typeof body.config === "object" ? body.config : {}
  const config = typeof rawConfig.message === "string" ? { message: rawConfig.message.slice(0, 400) } : {}
  const { data, error } = await supabase
    .from("automations")
    .insert({ user_id: userId, name, trigger_event, action_type, config })
    .select("*")
    .single()
  if (error) return errorResponse(error.message, 500)
  return successResponse({ automation: data })
})
