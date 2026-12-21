import { NextResponse } from "next/server"
import { withAuth } from "@/lib/api"

export const runtime = "nodejs"

export const GET = withAuth(async (_req, { userId }) => {
  return NextResponse.json({ userId })
})
