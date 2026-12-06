import { NextResponse } from "next/server"
import { withAuth } from "@/lib/api"
import { geocodeProperty } from "@/lib/geocoding"

/**
 * POST /api/properties/[id]/geocode
 *
 * Forward-geocodes one property's address via OpenStreetMap Nominatim and
 * saves the coordinates. Matches are limited to the property's country and to
 * an address or town; see lib/geocoding.ts.
 */
export const runtime = "nodejs"

export const POST = withAuth(async (_request, { supabase, userId }, { id }) => {
  const { data: property, error: propertyError } = await supabase
    .from("properties")
    .select("id, address, city, county, country, name")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle()

  if (propertyError) {
    console.error("[geocode] property lookup failed", propertyError)
    return NextResponse.json({ error: "Unable to load property" }, { status: 500 })
  }
  if (!property) {
    return NextResponse.json({ error: "Property not found" }, { status: 404 })
  }
  if (!property.address?.trim()) {
    return NextResponse.json({ error: "Property has no address to geocode" }, { status: 400 })
  }

  let match
  try {
    match = await geocodeProperty(property)
  } catch (err) {
    console.error("[geocode] lookup failed", err)
    return NextResponse.json({ error: "Geocoding request failed" }, { status: 502 })
  }

  if (!match) {
    return NextResponse.json(
      { ok: false, message: `No address or town match found in ${property.country}` },
      { status: 200 },
    )
  }

  const { error: updateError } = await supabase
    .from("properties")
    .update({ latitude: match.latitude, longitude: match.longitude, geocoded_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)

  if (updateError) {
    console.error("[geocode] coordinate update failed", updateError)
    return NextResponse.json(
      { error: "Geocoding columns are not available. Run the property geocoding migration first." },
      { status: 503 },
    )
  }

  return NextResponse.json({
    ok: true,
    latitude: match.latitude,
    longitude: match.longitude,
    display_name: match.display_name,
    precision: match.precision,
  })
})
