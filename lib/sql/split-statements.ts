/**
 * Split a SQL script into single statements.
 *
 * PostgREST cannot execute a multi-statement script: everything is sent
 * as one prepared statement, and Postgres refuses that with "cannot
 * insert multiple commands into a prepared statement". The patch files
 * in supabase-setup/ are scripts, so the patch runner has to split them
 * and send one statement at a time.
 *
 * The splitting has to understand the four places where a semicolon is
 * a lie:
 *
 *   - inside a single-quoted literal      (a;b)
 *   - inside a double-quoted identifier   (a;b)
 *   - inside a dollar-quoted body         ($body$ a;b $body$)
 *   - inside a comment                    (-- a;b)
 *
 * Getting this wrong is not cosmetic. A mis-split turns "create table"
 * into "create", and the patch fails halfway with the database in a
 * state that no longer matches the file.
 */

const WORD = /[A-Za-z0-9_$]/

/**
 * The dollar-quote tag at `index`, or null when there is none.
 *
 * A tag is a dollar sign, optionally an identifier, and another dollar
 * sign. `$1` is NOT a tag -- it is a placeholder, and treating it as one
 * would swallow the rest of the script.
 */
function readDollarTag(sql: string, index: number): string | null {
  if (sql[index] !== "$") return null
  let i = index + 1
  if (sql[i] === "$") return "$$"
  if (!sql[i] || !/[A-Za-z_]/.test(sql[i])) return null
  i += 1
  while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i])) i += 1
  if (sql[i] !== "$") return null
  return sql.slice(index, i + 1)
}

/** True when the quote that opened a literal was an E-string escape form. */
function isEscapeString(buffer: string): boolean {
  const last = buffer[buffer.length - 1]
  if (last !== "E" && last !== "e") return false
  const before = buffer[buffer.length - 2]
  return !before || !WORD.test(before)
}

/**
 * Split a script into statements, preserving every character of text.
 *
 * Comments are kept: they are attached to the statement that follows
 * them, so the statement that reaches the database still carries the
 * explanation, and the error message quotes the real statement.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = []
  let buffer = ""
  let i = 0
  const n = sql.length

  const flush = () => {
    const trimmed = buffer.trim()
    if (trimmed) statements.push(trimmed)
    buffer = ""
  }

  while (i < n) {
    const ch = sql[i]
    const next = sql[i + 1]

    // -- line comment
    if (ch === "-" && next === "-") {
      const nl = sql.indexOf("\n", i)
      const end = nl === -1 ? n : nl
      buffer += sql.slice(i, end)
      i = end
      continue
    }

    // /* block comment */ -- Postgres nests these
    if (ch === "/" && next === "*") {
      let depth = 1
      let j = i + 2
      while (j < n && depth > 0) {
        if (sql[j] === "/" && sql[j + 1] === "*") { depth += 1; j += 2; continue }
        if (sql[j] === "*" && sql[j + 1] === "/") { depth -= 1; j += 2; continue }
        j += 1
      }
      buffer += sql.slice(i, j)
      i = j
      continue
    }

    // single-quoted literal
    if (ch === String.fromCharCode(39)) {
      const quote = String.fromCharCode(39)
      const escapeString = isEscapeString(buffer)
      let j = i + 1
      while (j < n) {
        const c = sql[j]
        if (escapeString && c === String.fromCharCode(92)) { j += 2; continue }
        if (c === quote) {
          if (sql[j + 1] === quote) { j += 2; continue }
          j += 1
          break
        }
        j += 1
      }
      buffer += sql.slice(i, j)
      i = j
      continue
    }

    // double-quoted identifier
    if (ch === String.fromCharCode(34)) {
      const quote = String.fromCharCode(34)
      let j = i + 1
      while (j < n) {
        if (sql[j] === quote) {
          if (sql[j + 1] === quote) { j += 2; continue }
          j += 1
          break
        }
        j += 1
      }
      buffer += sql.slice(i, j)
      i = j
      continue
    }

    // $tag$ ... $tag$
    if (ch === "$") {
      const tag = readDollarTag(sql, i)
      if (tag) {
        const close = sql.indexOf(tag, i + tag.length)
        const stop = close === -1 ? n : close + tag.length
        buffer += sql.slice(i, stop)
        i = stop
        continue
      }
    }

    // statement boundary
    if (ch === ";") {
      flush()
      i += 1
      continue
    }

    buffer += ch
    i += 1
  }

  flush()
  return statements
}
