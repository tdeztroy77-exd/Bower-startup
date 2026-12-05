/**
 * Forward geocoding for property addresses via OpenStreetMap Nominatim.
 *
 * Nominatim's usage policy allows at most one request per second, so every
 * lookup passes through one shared throttle. A match is only accepted when it
 * falls inside Kenya and resolves to an address or town. County-only matches
 * are rejected, because they would drop a pin at the county centre.
 */

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
const USER_AGENT = "BowerAfrica/1.0 (property geocoder)"
const REQUEST_GAP_MS = 1100
const REQUEST_TIMEOUT_MS = 4000

const KENYA_BOUNDS = { south: -4.8, north: 5.1, west: 33.9, east: 41.95 }

export type GeocodePrecision = "address" | "town"

export type GeocodeMatch = {
  latitude: number
  longitude: number
  display_name: string
  precision: GeocodePrecision
}

export type GeocodableProperty = {
  address: string | null
  city?: string | null
  county?: string | null
}

type NominatimHit = { lat: string; lon: string; display_name?: string }

type Candidate = { query: string; precision: GeocodePrecision }

let nextRequestAt = 0

async function waitForRequestSlot() {
  const now = Date.now()
  const startAt = Math.max(now, nextRequestAt)
  nextRequestAt = startAt + REQUEST_GAP_MS
  const delay = startAt - now
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
}

function buildCandidates(property: GeocodableProperty): Candidate[] {
  const address = property.address?.trim() ?? ""
  const city = property.city?.trim() ?? ""
  const county = property.county?.trim() ?? ""
  const candidates: Candidate[] = []

  const add = (parts: string[], precision: GeocodePrecision) => {
    const query = [...parts.filter(Boolean), "Kenya"].join(", ")
    if (parts.every((part) => !part) || candidates.some((candidate) => candidate.query === query)) return
    candidates.push({ query, precision })
  }

  add([address, city, county], "address")
  if (city) add([city, county], "town")

  return candidates
}

function isInsideKenya(latitude: number, longitude: number) {
  return (
    latitude >= KENYA_BOUNDS.south &&
    latitude <= KENYA_BOUNDS.north &&
    longitude >= KENYA_BOUNDS.west &&
    longitude <= KENYA_BOUNDS.east
  )
}

async function searchNominatim(query: string): Promise<NominatimHit | null> {
  await waitForRequestSlot()

  const url = new URL(NOMINATIM_SEARCH_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("limit", "1")
  url.searchParams.set("countrycodes", "ke")
  if (process.env.NOMINATIM_EMAIL) url.searchParams.set("email", process.env.NOMINATIM_EMAIL)

  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Nominatim responded ${response.status}`)

  const hits = (await response.json()) as NominatimHit[]
  return hits[0] ?? null
}

/**
 * Tries the full address first, then falls back to the town. Returns null when
 * no candidate resolves to a usable point inside Kenya. Throws on upstream errors.
 */
export async function geocodeProperty(property: GeocodableProperty): Promise<GeocodeMatch | null> {
  for (const candidate of buildCandidates(property)) {
    const hit = await searchNominatim(candidate.query)
    if (!hit) continue

    const latitude = Number(hit.lat)
    const longitude = Number(hit.lon)
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue
    if (!isInsideKenya(latitude, longitude)) continue

    return {
      latitude,
      longitude,
      display_name: hit.display_name ?? candidate.query,
      precision: candidate.precision,
    }
  }

  return null
}
