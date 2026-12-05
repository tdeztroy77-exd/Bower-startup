/**
 * The chat data access layer.
 *
 * The routes are deliberately thin: resolve the company, check a
 * permission, call a loader, shape the answer. The loaders live here
 * so that the API and the server-rendered page can never disagree
 * about what a channel or a message is.
 *
 * Server-side only. `lib/company/chat.ts` holds the pure policy and is
 * safe to import from a client component; this file talks to the
 * database, and is not.
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import type { CompanyChannel, CompanyMessage } from "./types"

/**
 * The columns a channel row carries.
 *
 * Written out rather than `select("*")` so that a column added to the
 * table later does not silently change the shape the API returns.
 */
export const CHANNEL_COLUMNS =
  "id, company_id, slug, name, description, kind, landlord_id, created_by, created_by_name, is_archived, created_at"

/** The columns a message row carries. */
export const MESSAGE_COLUMNS =
  "id, company_id, channel_id, author_member_id, author_user_id, author_name, body, mention_member_ids, edited_at, deleted_at, created_at"

/** How many messages one page of a conversation holds. */
export const DEFAULT_MESSAGE_LIMIT = 50

/** The most a page may hold. A conversation is not a table of contents. */
export const MAX_MESSAGE_LIMIT = 100

/**
 * Every channel of one company, oldest first.
 *
 * The company filter is not optional. Every loader here filters by
 * `company_id`: a channel id from another company must be a 404, not a
 * 403 — a 403 confirms that the id exists.
 */
export async function loadChannels(
  supabase: SupabaseClient,
  companyId: string,
): Promise<CompanyChannel[]> {
  const { data, error } = await supabase
    .from("company_channels")
    .select(CHANNEL_COLUMNS)
    .eq("company_id", companyId)
    .order("created_at", { ascending: true })

  if (error) throw error
  return (data as CompanyChannel[]) ?? []
}

/** One channel of one company, or null. */
export async function loadChannel(
  supabase: SupabaseClient,
  companyId: string,
  channelId: string,
): Promise<CompanyChannel | null> {
  const { data, error } = await supabase
    .from("company_channels")
    .select(CHANNEL_COLUMNS)
    .eq("id", channelId)
    .eq("company_id", companyId)
    .maybeSingle()

  if (error) throw error
  return (data as CompanyChannel) ?? null
}

/**
 * A page of a conversation, oldest first inside the page.
 *
 * The query runs newest-first — the direction the index serves and the
 * direction a page of history is cut from — and the page is reversed
 * afterwards, because a conversation is read top to bottom.
 *
 * One extra row is fetched to find out whether there is more history
 * above; it is dropped from the page.
 */
export async function listMessages(
  supabase: SupabaseClient,
  companyId: string,
  channelId: string,
  options: { before?: string | null; limit?: number } = {},
): Promise<{ messages: CompanyMessage[]; hasMore: boolean }> {
  const requested = options.limit ?? DEFAULT_MESSAGE_LIMIT
  const limit = Number.isFinite(requested)
    ? Math.min(Math.max(requested, 1), MAX_MESSAGE_LIMIT)
    : DEFAULT_MESSAGE_LIMIT

  let query = supabase
    .from("company_messages")
    .select(MESSAGE_COLUMNS)
    .eq("company_id", companyId)
    .eq("channel_id", channelId)
    .order("created_at", { ascending: false })
    .limit(limit + 1)

  if (options.before) query = query.lt("created_at", options.before)

  const { data, error } = await query
  if (error) throw error

  const rows = (data as CompanyMessage[]) ?? []
  const hasMore = rows.length > limit
  return { messages: (hasMore ? rows.slice(0, limit) : rows).reverse(), hasMore }
}

/**
 * Unread counts for every channel, keyed by channel id.
 *
 * The map comes from the company_unread_counts RPC, which does the
 * whole thing in one round trip; counting per channel in the client
 * would be a round trip per channel on every page load.
 *
 * The counts are a nicety. If the function is missing — a
 * half-patched database — the channels still load. A missing badge is
 * a smaller failure than a missing page.
 */
export async function loadUnreadCounts(
  supabase: SupabaseClient,
  companyId: string,
): Promise<Record<string, number>> {
  try {
    const { data, error } = await supabase.rpc("company_unread_counts", {
      p_company_id: companyId,
    })
    if (error || !data) return {}
    return (data as Record<string, number>) ?? {}
  } catch {
    return {}
  }
}

/**
 * A slug that is free inside this company.
 *
 * The suffix is short and boring. A person is never going to read a
 * channel slug.
 */
export async function uniqueChannelSlug(
  supabase: SupabaseClient,
  companyId: string,
  base: string,
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`
    const { data } = await supabase
      .from("company_channels")
      .select("id")
      .eq("company_id", companyId)
      .eq("slug", candidate)
      .maybeSingle()
    if (!data) return candidate
  }
  return `${base}-${Date.now().toString(36)}`
}
