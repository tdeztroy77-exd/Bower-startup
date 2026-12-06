import { NextResponse, type NextRequest } from "next/server"
import {
  getFirebaseSessionCookieName,
  isAllowedRequestOrigin,
} from "@/lib/auth/firebase-session"

export async function POST(request: NextRequest) {
  if (!isAllowedRequestOrigin(request.headers.get("origin"), request.url)) {
    return NextResponse.json({ error: "Untrusted request origin" }, { status: 403 })
  }

  const response = NextResponse.json({ ok: true })
  response.headers.set("Cache-Control", "no-store, max-age=0")
  response.cookies.set(getFirebaseSessionCookieName(), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  })
  return response
}
