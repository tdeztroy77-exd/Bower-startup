import { createClient } from "@/lib/supabase/server"
import { AUTOMATION_TRIGGERS, type AutomationTrigger } from "@/lib/automations/triggers"

export { AUTOMATION_TRIGGERS }
export type AutomationEvent = AutomationTrigger

/**
 * Run every enabled automation for a user that matches the trigger event.
 * Never throws: an automation failure must not break the action that fired it.
 */
export async function runAutomations(
  userId: string,
  triggerEvent: string,
  payload: Record<string, unknown> = {},
) {
  try {
    const supabase = await createClient()

    // Workspace-level switch from Settings > Automations.
    const { data: profile } = await supabase
      .from("user_profiles")
      .select("preferences")
      .eq("user_id", userId)
      .maybeSingle()
    const preferences = (profile?.preferences || {}) as Record<string, string>
    if (preferences.automations_enabled === "off") return

    const { data: rules } = await supabase
      .from("automations")
      .select("id, name, action_type, config, enabled")
      .eq("user_id", userId)
      .eq("trigger_event", triggerEvent)
      .eq("enabled", true)

    for (const auto of rules ?? []) {
      try {
        const config = (auto.config || {}) as Record<string, unknown>
        if (auto.action_type === "notify") {
          const custom = typeof config.message === "string" ? config.message.trim().slice(0, 400) : ""
          const detail = typeof payload.title === "string"
            ? payload.title
            : typeof payload.tenant_name === "string"
              ? payload.tenant_name
              : typeof payload.amount === "number"
                ? `KES ${payload.amount.toLocaleString("en-KE")}`
                : ""
          const message = custom || `Automation "${auto.name}" ran.${detail ? ` ${detail}.` : ""}`

          await supabase.from("notifications").insert({
            user_id: userId,
            type: "automation",
            title: auto.name,
            message,
            severity: "info",
            link: typeof payload.link === "string" ? payload.link : "/dashboard",
            metadata: { automation_id: auto.id, trigger_event: triggerEvent, payload },
          })
        }

        await supabase.from("audit_log").insert({
          user_id: userId,
          action: `automation:${auto.name}`,
          target_type: "automation",
          target_id: auto.id,
        })

        await supabase.from("automation_runs").insert({
          automation_id: auto.id,
          user_id: userId,
          trigger_event: triggerEvent,
          status: "ok",
          detail: payload as Record<string, unknown>,
        })
      } catch (error) {
        console.error("[automations] rule failed", error)
      }
    }
  } catch (error) {
    console.error("[automations] runner error", error)
  }
}
