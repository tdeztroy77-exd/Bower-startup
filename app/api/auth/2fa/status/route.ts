import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { data } = await supabase.from("user_two_factor").select("enabled").eq("user_id", user.id).maybeSingle()
  return NextResponse.json({ enabled: Boolean(data?.enabled) })
}
