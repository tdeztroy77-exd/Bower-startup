import { NextResponse } from "next/server"
import { withAuth } from "@/lib/api"
import { geocodeProperty } from "@/lib/geocoding"

export const runtime = "nodejs"
export const maxDuration = 30

const BATCH_SIZE = 2
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const POST = withAuth(async (request, { supabase, userId }) => {
  const body = await request.json().catch(() => ({})) as { afterId?: unknown }
  const afterId = typeof body.afterId === "string" && UUID_PATTERN.test(body.afterId) ? body.afterId : null
  const missingCoordinates = supabase
    .from("properties")
    .select("id, address, city, county, country, name")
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
  for (const property of batch) {
    try {
      const match = await geocodeProperty(property)
      if (!match) {
        unmatched += 1
        continue
      }

      const update = await supabase
        .from("properties")
        .update({ latitude: match.latitude, longitude: match.longitude, geocoded_at: new Date().toISOString() })
        .eq("id", property.id)
        .eq("user_id", userId)

      if (update.error) {
        unmatched += 1
        console.warn("[properties geocode] could not save coordinates", update.error.message)
      } else {
        updated += 1
      }
    } catch (error) {
      unmatched += 1
      console.warn("[properties geocode] lookup failed for one property", error)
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
    batchSize: batch.length,
    nextCursor: batch.at(-1)?.id ?? null,
  })
})
