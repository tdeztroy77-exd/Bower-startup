// Thin adapter over the shared rate limiter (`lib/api/rate-limit`).
// Keeps the legacy `{ allowed, retryAfter }` shape for existing call sites.

import { checkRateLimit as sharedCheckRateLimit } from "@/lib/api/rate-limit"

export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const result = await sharedCheckRateLimit(key, limit, windowMs)
  return {
    allowed: result.ok,
    retryAfter: result.ok ? 0 : result.resetInSeconds,
  }
}
