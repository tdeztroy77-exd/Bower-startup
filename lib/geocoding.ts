/**
 * Forward geocoding for property addresses via OpenStreetMap Nominatim.
 *
 * Nominatim's usage policy allows at most one request per second, so every
 * lookup passes through one shared throttle. A match is only accepted when it
 * falls inside the property's own country and resolves to an address or town.
 * County-only matches are rejected, because they would drop a pin at the
 * county centre. Properties in countries not listed below are not searched.
 */

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
const USER_AGENT = "BowerAfrica/1.0 (property geocoder)"
const REQUEST_GAP_MS = 1100
const REQUEST_TIMEOUT_MS = 4000

type Bounds = { south: number; north: number; west: number; east: number }

type CountryRule = {
  name: string
  code: string
  bounds: Bounds
}

const COUNTRY_RULES: CountryRule[] = [
  { name: "Kenya", code: "ke", bounds: { south: -4.8, north: 5.1, west: 33.9, east: 41.95 } },
  { name: "Uganda", code: "ug", bounds: { south: -1.5, north: 4.25, west: 29.5, east: 35.05 } },
  { name: "Rwanda", code: "rw", bounds: { south: -2.85, north: -1.0, west: 28.85, east: 30.9 } },
  { name: "Tanzania", code: "tz", bounds: { south: -11.8, north: -0.9, west: 29.3, east: 40.5 } },
  { name: "South Africa", code: "za", bounds: { south: -35.0, north: -22.1, west: 16.4, east: 32.9 } },
  { name: "United Kingdom", code: "gb", bounds: { south: 49.8, north: 60.9, west: -8.7, east: 1.8 } },
  { name: "Australia", code: "au", bounds: { south: -44.0, north: -10.0, west: 112.9, east: 154.0 } },
  { name: "Canada", code: "ca", bounds: { south: 41.6, north: 83.2, west: -141.1, east: -52.6 } },
  { name: "United Arab Emirates", code: "ae", bounds: { south: 22.6, north: 26.2, west: 51.5, east: 56.5 } },
]

const COUNTRY_ALIASES: Record<string, string> = {
  uk: "United Kingdom",
  "great britain": "United Kingdom",
  uae: "United Arab Emirates",
  "south africa (za)": "South Africa",
}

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
  country?: string | null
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

function resolveCountryRule(country: string | null | undefined): CountryRule | null {
  const trimmed = country?.trim() ?? ""
  if (!trimmed) return COUNTRY_RULES[0]

  const key = trimmed.toLowerCase()
  const canonicalName = COUNTRY_ALIASES[key] ?? trimmed
  return COUNTRY_RULES.find((rule) => rule.name.toLowerCase() === canonicalName.toLowerCase()) ?? null
}

function buildCandidates(property: GeocodableProperty, countryName: string): Candidate[] {
  const address = property.address?.trim() ?? ""
  const city = property.city?.trim() ?? ""
  const county = property.county?.trim() ?? ""
  const candidates: Candidate[] = []

  const add = (parts: string[], precision: GeocodePrecision) => {
    const query = [...parts.filter(Boolean), countryName].join(", ")
    if (parts.every((part) => !part) || candidates.some((candidate) => candidate.query === query)) return
    candidates.push({ query, precision })
  }

  add([address, city, county], "address")
  if (city) add([city, county], "town")

  return candidates
}

function isInsideBounds(latitude: number, longitude: number, bounds: Bounds) {
  return (
    latitude >= bounds.south &&
    latitude <= bounds.north &&
    longitude >= bounds.west &&
    longitude <= bounds.east
  )
}

async function searchNominatim(query: string, countryCode: string): Promise<NominatimHit | null> {
  await waitForRequestSlot()

  const url = new URL(NOMINATIM_SEARCH_URL)
  url.searchParams.set("q", query)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("limit", "1")
  url.searchParams.set("countrycodes", countryCode)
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
 * the country is not supported or no candidate resolves to a usable point inside
 * that country. Throws on upstream errors.
 */
export async function geocodeProperty(property: GeocodableProperty): Promise<GeocodeMatch | null> {
  const rule = resolveCountryRule(property.country)
  if (!rule) return null

  for (const candidate of buildCandidates(property, rule.name)) {
    const hit = await searchNominatim(candidate.query, rule.code)
    if (!hit) continue

    const latitude = Number(hit.lat)
    const longitude = Number(hit.lon)
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue
    if (!isInsideBounds(latitude, longitude, rule.bounds)) continue

    return {
      latitude,
      longitude,
      display_name: hit.display_name ?? candidate.query,
      precision: candidate.precision,
    }
  }

  return null
}
