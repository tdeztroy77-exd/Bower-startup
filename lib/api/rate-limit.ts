/**
 * Fixed-window rate limiter backed by a shared Upstash Redis store.
 *
 * Uses the Upstash REST API directly (plain `fetch`, no extra dependency) so
 * the counter is shared by every serverless instance. When Redis is not
 * configured or is unreachable, it falls back to the previous in-memory
 * counter (per instance) so endpoints keep working during an outage.
 *
 * Env vars (either pair works):
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 *   KV_REST_API_URL / KV_REST_API_TOKEN
 */

type Bucket = {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

/** How often to sweep expired buckets. */
const SWEEP_INTERVAL_MS = 60_000

let lastSweep = Date.now()

function sweep(now: number) {
  if (now - lastSweep < SWEEP_INTERVAL_MS) return
  lastSweep = now
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

function inMemoryCheck(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  sweep(now)

  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { ok: true, limit, remaining: limit - 1, resetInSeconds: Math.ceil(windowMs / 1000) }
  }

  existing.count += 1
  const remaining = Math.max(0, limit - existing.count)
  return {
    ok: existing.count <= limit,
    limit,
    remaining,
    resetInSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  }
}

// INCR the counter; set the window expiry when the counter is created.
// Returns [count, ttlMs].
const LUA_SCRIPT = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("PTTL", KEYS[1])
return {current, ttl}
`

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN
  if (!url || !token) return null
  return { url: url.replace(/\/$/, ""), token }
}

let warnedAboutFallback = false
function warnFallback(error: unknown) {
  if (warnedAboutFallback) return
  warnedAboutFallback = true
  console.warn("[rate-limit] Shared Redis store unavailable; using in-memory fallback", error)
}

async function redisCheck(
  config: { url: string; token: string },
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["EVAL", LUA_SCRIPT, "1", `bower:ratelimit:${key}`, String(windowMs)]),
      signal: controller.signal,
      cache: "no-store",
    })
    if (!response.ok) {
      warnFallback(new Error(`Upstash HTTP ${response.status}`))
      return null
    }
    const payload = (await response.json()) as { result?: [number, number]; error?: string }
    if (payload.error || !Array.isArray(payload.result)) {
      warnFallback(new Error(payload.error || "Unexpected Upstash response"))
      return null
    }
    const count = Number(payload.result[0])
    const ttlMs = Number(payload.result[1])
    if (!Number.isFinite(count)) {
      warnFallback(new Error("Unexpected Upstash count"))
      return null
    }
    const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : windowMs
    return {
      ok: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetInSeconds: Math.max(1, Math.ceil(ttl / 1000)),
    }
  } catch (error) {
    warnFallback(error)
    return null
  } finally {
    clearTimeout(timeout)
  }
}

export interface RateLimitResult {
  ok: boolean
  limit: number
  remaining: number
  /** Seconds until the current window resets. */
  resetInSeconds: number
}

/**
 * Count one request against `key` and report whether it is allowed.
 *
 * @param key      an opaque identity for the caller (usually IP + purpose)
 * @param limit    max requests allowed per window
 * @param windowMs window length in milliseconds
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs = 60_000,
): Promise<RateLimitResult> {
  const config = redisConfig()
  if (config) {
    const result = await redisCheck(config, key, limit, windowMs)
    if (result) return result
  } else {
    warnFallback(new Error("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are not set"))
  }
  return inMemoryCheck(key, limit, windowMs)
}

/**
 * Best-effort client IP for rate-limiting purposes.
 *
 * Reads the platform-provided header when available and falls back to the
 * first `x-forwarded-for` entry. NOTE: a forwarded header is client
 * controllable, so it is only ever used to make abuse *harder*, never to
 * authorise anything.
 */
export function clientIdentifier(request: {
  headers: { get(name: string): string | null }
}): string {
  const headers = request.headers
  const direct =
    headers.get("x-vercel-forwarded-for") ||
    headers.get("x-real-ip") ||
    headers.get("cf-connecting-ip")
  if (direct) return direct.trim()

  const forwarded = headers.get("x-forwarded-for")
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim()
    if (first) return first
  }
  return "unknown"
}

/** Test helper — clears all in-memory counters. */
export function resetRateLimits(): void {
  buckets.clear()
}
