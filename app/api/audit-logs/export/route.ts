import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const format = new URL(request.url).searchParams.get("format") || "json"
  const { data, error } = await supabase.from("audit_log").select("action, target_type, target_id, created_at").eq("user_id", user.id).order("created_at", { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = data ?? []
  if (format === "csv") {
    const header = "action,target_type,target_id,created_at"
    const lines = rows.map((r: any) => [r.action, r.target_type, r.target_id, r.created_at].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    const csv = [header, ...lines].join("\n")
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": "attachment; filename=audit-logs.csv" } })
  }
  return NextResponse.json({ logs: rows })
}
