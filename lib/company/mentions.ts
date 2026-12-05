/**
 * Mention resolution.
 *
 * A mention is typed as `@name` and resolved by the SERVER, never by the
 * client. A client that sent member ids could mention anybody, and a
 * mention produces a notification, so it has to be trustworthy.
 *
 * The resolution is deliberately conservative. A name that matches more
 * than one member mentions NOBODY: notifying the wrong Ada about a
 * maintenance problem is worse than not notifying Ada at all.
 */

export interface MentionCandidate {
  id: string
  name: string
}

export interface ResolvedMentions {
  /** The member ids that were mentioned, in the order they appear. */
  ids: string[]
  /** The tokens as they were typed, for highlighting in the client. */
  names: string[]
}

/**
 * A mention token.
 *
 * The `@` must start a word, so the `@` in an email address in the
 * middle of a sentence is not a mention attempt. The token is ONE word:
 * a mention syntax that swallows spaces cannot be parsed reliably, and
 * people type `@ada`, not `@Ada Kamau`.
 */
const TOKEN = /(?<!\S)@([\p{L}\p{N}][\p{L}\p{N}._-]*)/gu

function normalise(value: string): string {
  return value.trim().toLowerCase()
}

/** The member's full name with the spaces removed: `Ada Kamau` -> `adakamau`. */
function fullKey(name: string): string {
  return normalise(name).replace(/\s+/g, "")
}

/** The member's first name: `Ada Kamau` -> `ada`. */
function firstKey(name: string): string {
  return normalise(name).split(/\s+/)[0] ?? ""
}

/**
 * The one member a token names, or null.
 *
 * A full-name match wins, but only when it is unique. Otherwise a
 * first-name match wins, again only when it is unique. Two members at
 * the winning tier means the token is ambiguous, and an ambiguous token
 * mentions nobody.
 */
function resolveOne(token: string, members: MentionCandidate[]): MentionCandidate | null {
  const needle = normalise(token)
  if (!needle) return null

  const full = members.filter((member) => fullKey(member.name) === needle)
  if (full.length === 1) return full[0]
  if (full.length > 1) return null

  const first = members.filter((member) => firstKey(member.name) === needle)
  if (first.length === 1) return first[0]
  return null
}

export function resolveMentions(
  body: string,
  members: MentionCandidate[],
  options: { excludeId?: string | null } = {},
): ResolvedMentions {
  const ids: string[] = []
  const names: string[] = []
  if (!body || !members.length) return { ids, names }

  const seen = new Set<string>()
  for (const match of body.matchAll(TOKEN)) {
    const typed = match[1]
    if (!typed) continue
    const member = resolveOne(typed, members)
    if (!member) continue
    if (options.excludeId && member.id === options.excludeId) continue
    if (seen.has(member.id)) continue
    seen.add(member.id)
    ids.push(member.id)
    names.push(typed)
  }

  return { ids, names }
}
