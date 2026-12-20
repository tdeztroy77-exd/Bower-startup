import { createClient } from "@/lib/supabase/server"

export async function runAutomations(userId: string, triggerEvent: string, payload: Record<string, unknown> = {}) {
  const supabase = await createClient()
  const { data } = await supabase
    .from("automations")
    .select("id, name, action_type, config, enabled")
    .eq("user_id", userId)
    .eq("trigger_event", triggerEvent)
    .eq("enabled", true)

  for (const auto of data ?? []) {
    try {
      if (auto.action_type === "notify") {
        await supabase.from("audit_log").insert({
          user_id: userId,
          action: `automation:${auto.name}`,
          target_type: "automation",
          target_id: auto.id,
        })
      }
      // Other action types can be added here.
    } catch {
      // Never let an automation break the caller.
    }
  }
}
