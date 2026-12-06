import { updateFirebaseSession } from "@/lib/auth/firebase-proxy"
import type { NextRequest } from "next/server"

/**
 * Next.js 16 Proxy runs on Node.js. Firebase Admin verification therefore
 * stays server-side and is never attempted in an Edge runtime.
 */
export async function proxy(request: NextRequest) {
  return updateFirebaseSession(request)
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)",
  ],
}
