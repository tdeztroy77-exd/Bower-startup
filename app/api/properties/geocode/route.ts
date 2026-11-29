import { NextResponse } from "next/server"
import { withAuth } from "@/lib/api"

export const runtime = "nodejs"

const BATCH_SIZE = 2
const COORDINATE_GAP_MS = 1100
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => ({})) as { afterId?: unknown }
  const afterId = typeof body.afterId === "string" && UUID_PATTERN.test(body.afterId) ? body.afterId : null
  const missingCoordinates = supabase
    .from("properties")
    .select("id, address, city, county, name")
    .eq("user_id", userId)
    .or("latitude.is.null,longitude.is.null")
  const propertiesQuery = afterId ? missingCoordinates.gt("id", afterId) : missingCoordinates
  const { data: properties, error } = await propertiesQuery
    .order("id", { ascending: true })
    .limit(BATCH_SIZE)

  if (error) return NextResponse.json({ error: "Unable to load properties" }, { status: 500 })

  let updated = 0
  let unmatched = 0
  const batch = properties ?? []
  for (const [index, property] of batch.entries()) {
    const locationQuery = [property.address, property.city, property.county, "Kenya"].filter(Boolean).join(", ")
    if (!locationQuery) {
      unmatched += 1
      continue
    }

    try {
      const url = new URL("https://nominatim.openstreetmap.org/search")
      url.searchParams.set("q", locationQuery)
      url.searchParams.set("format", "jsonv2")
      url.searchParams.set("limit", "1")
      const response = await fetch(url, {
        headers: { "User-Agent": "BowerAfrica/1.0 (property geocoder)" },
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      })

      if (response.ok) {
        const results = await response.json() as Array<{ lat: string; lon: string }>
        const result = results[0]
        const latitude = Number(result?.lat)
        const longitude = Number(result?.lon)

        if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
          const update = await supabase
            .from("properties")
            .update({ latitude, longitude, geocoded_at: new Date().toISOString() })
            .eq("id", property.id)
            .eq("user_id", userId)

          if (!update.error) updated += 1
          else unmatched += 1
        } else {
          unmatched += 1
        }
      } else {
        unmatched += 1
      }
    } catch (error) {
      unmatched += 1
      console.warn("[properties geocode] unable to match one address", error)
    }

    if (index < batch.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, COORDINATE_GAP_MS))
    }
  }

  const { count: remaining, error: countError } = await supabase
    .from("properties")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .or("latitude.is.null,longitude.is.null")

  if (countError) return NextResponse.json({ error: "Unable to check remaining locations" }, { status: 500 })

  return NextResponse.json({
    ok: true,
    updated,
    unmatched,
    remaining: remaining ?? 0,
    batchSize: properties?.length ?? 0,
    nextCursor: properties?.at(-1)?.id ?? null,
  })
})
