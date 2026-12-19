import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
export const DOCUMENT_STORAGE_BUCKET = "documents"
export const DOCUMENT_SIGNED_URL_TTL_SECONDS = 300
export function toDocumentStoragePath(value: unknown): string | null {
  if (typeof value !== "string") return null
  const raw = value.trim()
  if (!raw) return null
  if (/^https?:\\/\\//i.test(raw)) {
    const markers = ["/storage/v1/object/public/documents/", "/storage/v1/object/sign/documents/"]
    const marker = markers.find((candidate) => raw.includes(candidate))
    if (!marker) return null
    try { return decodeURIComponent(raw.slice(raw.indexOf(marker) + marker.length).split("?")[0]).replace(/^\\/+/, "") }
    catch { return null }
  }
  return raw.replace(/^\\/+/, "")
}
export async function createDocumentSignedUrl(supabase: SupabaseClient, path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(DOCUMENT_STORAGE_BUCKET).createSignedUrl(path, DOCUMENT_SIGNED_URL_TTL_SECONDS)
  return error || !data?.signedUrl ? null : data.signedUrl
}
export function isSafeDocumentStoragePath(path: string): boolean {
  return path.length > 0 && !path.startsWith("/") && !path.includes("..") && !path.includes("\\\\") &&
    !path.split("/").some((segment) => !segment || segment === "." || segment === "..")
}
