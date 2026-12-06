/**
 * Worldwide forward geocoding for property addresses via OpenStreetMap Nominatim.
 *
 * Nominatim's usage policy allows at most one request per second, so every
 * lookup passes through one shared throttle. Searches are not limited to any
 * country. A match must be an address or a town: country, state and county
 * results are rejected, because they would drop a pin at a region's centre.
 */

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
const USER_AGENT = "BowerAfrica/1.0 (property geocoder)"
const REQUEST_GAP_MS = 1100
const REQUEST_TIMEOUT_MS = 8000
const REGION_ADDRESS_TYPES = new Set(["country", "state", "region", "province", "county"])

export type NominatimHit = {
  lat: string
  lon: string
  display_name?: string
  addresstype?: string
  address?: { country?: string }
}

export type GeocodePrecision = "address" | "town"

export type GeocodeMatch = {
  latitude: number
  longitude: number
  display_name: string
  precision: GeocodePrecision
  country: string | null
}

export type GeocodableProperty = {
  address: string | null
  city?: string | null
  county?: string | null
}

type Candidate = { query: string; precision: GeocodePrecision }

let nextRequestAt = 0

async function waitForRequestSlot() {
  const now = Date.now()
  const startAt = Math.max(now, nextRequestAt)
  nextRequestAt = startAt + REQUEST_GAP_MS
  const delay = startAt - now
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
}

/** Searches worldwide for a free-text place name or address. */
export async function searchPlace(query: string): Promise<NominatimHit | null> {
  await waitForRequestSlot()

  const url = new URL(NOMINATIM_SEARCH_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("addressdetails", "1")
  url.searchParams.set("limit", "1")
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

/** Full address first, then city and county. Without an address, only the town is tried. */
function buildCandidates(property: GeocodableProperty): Candidate[] {
  const address = property.address?.trim() ?? ""
  const city = property.city?.trim() ?? ""
  const county = property.county?.trim() ?? ""
  const candidates: Candidate[] = []

  const add = (parts: string[], precision: GeocodePrecision) => {
    const query = parts.filter(Boolean).join(", ")
    if (!query || candidates.some((candidate) => candidate.query === query)) return
    candidates.push({ query, precision })
  }

  if (address) add([address, city, county], "address")
  if (city) add([city, county], "town")

  return candidates
}

function isValidCoordinate(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  )
}

/**
 * Returns the best worldwide match for a property, or null when no candidate
 * resolves to an address or town. Throws on upstream errors.
 */
export async function geocodeProperty(property: GeocodableProperty): Promise<GeocodeMatch | null> {
  for (const candidate of buildCandidates(property)) {
    const hit = await searchPlace(candidate.query)
    if (!hit) continue
    if (REGION_ADDRESS_TYPES.has(hit.addresstype ?? "")) continue

    const latitude = Number(hit.lat)
    const longitude = Number(hit.lon)
    if (!isValidCoordinate(latitude, longitude)) continue

    return {
      latitude,
      longitude,
      display_name: hit.display_name ?? candidate.query,
      precision: candidate.precision,
      country: hit.address?.country ?? null,
    }
  }

  return null
}

/** Fields to save for a match. Country is only written when Nominatim returned one. */
export function coordinateUpdate(match: GeocodeMatch) {
  return {
    latitude: match.latitude,
    longitude: match.longitude,
    geocoded_at: new Date().toISOString(),
    ...(match.country ? { country: match.country } : {}),
  }
}
