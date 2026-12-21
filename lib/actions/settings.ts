"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { createFirebaseServerContext } from "@/lib/supabase/firebase-server"
import { getFirebaseAdminAuth } from "@/lib/firebase/admin"
import { createServiceClient } from "@/lib/supabase/service"

async function requireUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/auth/login")
  return { supabase, user }
}

// NOTE on return values: React's `<form action>` Action type wants
// `void | Promise<void>`. The settings actions below return sentinel
// objects so the UI can react optimistically (e.g. to refresh a list),
// but we cast to `void` to keep the type honest while still propagating
// the value at runtime (Next.js's Action handler accepts it).
type ActionResult = { success: true } | { error: string }
const asAction = (r: ActionResult): void => r as unknown as void

export async function updatePreferences(formData: FormData) {
  const { supabase, user } = await requireUser()

  // Only write the columns this form actually sent. Other settings sections
  // (automations, time tracking, work schedules, email) share this action and
  // must not reset timezone, currency or date format to defaults.
  const patch: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() }
  for (const key of ["currency", "date_format", "timezone"] as const) {
    const value = formData.get(key)
    if (typeof value === "string" && value.trim()) patch[key] = value.trim()
  }

  const fullName = formData.get("full_name")
  if (typeof fullName === "string" && fullName.trim()) {
    const name = fullName.trim()
    patch.full_name = name
    patch.first_name = name.split(" ")[0] || null
    patch.last_name = name.split(" ").slice(1).join(" ") || null
  }
  const phone = formData.get("phone")
  if (typeof phone === "string") patch.phone = phone.trim() || null

  // Collect every other submitted preference field into the jsonb blob so
  // switches and selects persist instead of being silently dropped.
  const handled = new Set(["full_name", "phone", "currency", "date_format", "timezone"])
  const extra: Record<string, string> = {}
  for (const [key, value] of formData.entries()) {
    if (handled.has(key)) continue
    if (Object.keys(extra).length >= 100) break
    if (key.length > 64 || key.startsWith("__")) continue
    if (typeof value === "string") extra[key] = value.slice(0, 500)
  }

  if (Object.keys(extra).length > 0) {
    // Merge into existing preferences so saving one section does not wipe others.
    const { data: existing } = await supabase
      .from("user_profiles")
      .select("preferences")
      .eq("user_id", user.id)
      .maybeSingle()
    patch.preferences = { ...((existing?.preferences as Record<string, string>) || {}), ...extra }
  }

  const { error } = await supabase
    .from("user_profiles")
    .upsert(patch, { onConflict: "user_id" })

  if (error) {
    console.error("[bower] preferences update error", error)
    throw new Error("Failed to update preferences")
  }

  revalidatePath("/dashboard/settings")
  return asAction({ success: true })
}

export async function updateNotifications(formData: FormData) {
  const { supabase, user } = await requireUser()

  const notifications = {
    rent_alerts: formData.get("rent_alerts") === "on",
    maintenance_alerts: formData.get("maintenance_alerts") === "on",
    lease_alerts: formData.get("lease_alerts") === "on",
    financial_reports: formData.get("financial_reports") === "on",
  }

  const { error } = await supabase
    .from("user_profiles")
    .upsert({
      user_id: user.id,
      notification_preferences: notifications,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" })

  if (error) {
    console.error("[bower] notification preferences update error", error)
    throw new Error("Failed to update notification preferences")
  }

  revalidatePath("/dashboard/settings")
  return asAction({ success: true })
}

export async function updateProfile(formData: FormData) {
  const { supabase, user } = await requireUser()

  const companyName = ((formData.get("company_name") as string) || "").trim()
  if (!companyName) throw new Error("Workspace name is required")

  const profileData = {
    full_name: (formData.get("full_name") as string) || null,
    phone: (formData.get("phone") as string) || null,
    company_name: companyName,
    address: (formData.get("address") as string) || null,
    city: (formData.get("city") as string) || null,
    county: (formData.get("county") as string) || null,
    first_name:
      ((formData.get("full_name") as string) || "").split(" ")[0] || null,
    last_name:
      ((formData.get("full_name") as string) || "")
        .split(" ")
        .slice(1)
        .join(" ") || null,
  }

  const { error } = await supabase
    .from("user_profiles")
    .upsert({ user_id: user.id, ...profileData, updated_at: new Date().toISOString() }, { onConflict: "user_id" })

  if (error) {
    console.error("[bower] profile update error", error)
    throw new Error("Failed to update profile")
  }

  {
    const baseSlug = profileData.company_name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64) || "workspace"
    const slug = `${baseSlug}-${user.id.slice(0, 8)}`
    const { data: existingCompany } = await supabase.from("companies").select("id").eq("owner_id", user.id).maybeSingle()
    const companyResult = existingCompany
      ? await supabase.from("companies").update({ name: profileData.company_name, slug }).eq("id", existingCompany.id).eq("owner_id", user.id)
      : await supabase.from("companies").insert({ owner_id: user.id, name: profileData.company_name, slug })
    if (companyResult.error) {
      console.warn("[bower] company workspace table unavailable; profile name was saved", companyResult.error.message)
    }
  }

  await supabase.from("audit_log").insert({ user_id: user.id, action: "profile.update", target_type: "user_profile", target_id: user.id })

  revalidatePath("/dashboard/settings")
  revalidatePath("/dashboard/company")
  revalidatePath("/dashboard")
  return asAction({ success: true })
}


export async function signOutAllDevices(): Promise<ActionResult> {
  const firebaseContext = await createFirebaseServerContext()

  if (firebaseContext) {
    try {
      const adminAuth = getFirebaseAdminAuth()
      const firebaseUid = firebaseContext.identity.firebaseUid
      await adminAuth.revokeRefreshTokens(firebaseUid)

      const revokedUser = await adminAuth.getUser(firebaseUid)
      if (!revokedUser.tokensValidAfterTime) {
        throw new Error("Firebase did not return a token revocation timestamp")
      }
      const tokensValidAfter = new Date(revokedUser.tokensValidAfterTime)
      if (Number.isNaN(tokensValidAfter.getTime())) {
        throw new Error("Firebase did not return a valid token revocation timestamp")
      }

      const service = createServiceClient()
      if (!service) throw new Error("Supabase service client is not configured")

      const { error } = await service.rpc("set_firebase_tokens_valid_after" as any, {
        p_firebase_uid: firebaseUid,
        p_tokens_valid_after: tokensValidAfter.toISOString(),
      } as any)
      if (error) throw error

      return { success: true }
    } catch (error) {
      console.error("[bower] Firebase global sign-out failed", error instanceof Error ? error.message : "unknown error")
      return { error: "Bower could not confirm that every device session was revoked. This device will still be signed out." }
    }
  }

  return {
    error: "No verified Firebase session was available to revoke. This device will still be signed out.",
  }
}
