import { NextResponse, type NextRequest } from "next/server"
import { createClient } from "@/lib/supabase/server"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const format = new URL(request.url).searchParams.get("format") || "json"
  const { data, error } = await supabase.from("chat_messages").select("id, body, created_at").eq("user_id", user.id).is("deleted_at", null).order("created_at", { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = data ?? []
  if (format === "csv") {
    const header = "id,body,created_at"
    const lines = rows.map((r: any) => [r.id, r.body, r.created_at].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    const csv = [header, ...lines].join("\n")
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": "attachment; filename=chat-messages.csv" } })
  }
  return NextResponse.json({ messages: rows })
}
