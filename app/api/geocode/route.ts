import { NextResponse } from "next/server"
import { searchPlace } from "@/lib/geocoding"

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim()
  if (!query || query.length < 2) return NextResponse.json({ error: "Enter a place, town or address" }, { status: 400 })

  let hit
  try {
    hit = await searchPlace(query)
  } catch (err) {
    console.error("[geocode search] lookup failed", err)
    return NextResponse.json({ error: "Location search is temporarily unavailable" }, { status: 502 })
  }

  if (!hit) return NextResponse.json({ error: "We could not find that location" }, { status: 404 })
  return NextResponse.json({ result: { display_name: hit.display_name ?? query, lat: hit.lat, lon: hit.lon } })
}
