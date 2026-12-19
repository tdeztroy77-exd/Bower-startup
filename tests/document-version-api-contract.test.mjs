import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const route = await readFile(join(here, "../app/api/documents/[id]/versions/route.ts"), "utf8")

test("document revision reads are workspace-scoped and expose signed file URLs", () => {
  assert.match(route, /resolveDocumentWorkspaceForDocument/)
  assert.match(route, /from\("document_versions"\)/)
  assert.match(route, /createDocumentSignedUrl/)
  assert.match(route, /is_current/)
})

test("document revision writes append encrypted content with an integrity hash", () => {
  assert.match(route, /encryptDocumentContent\(body\.content\)/)
  assert.match(route, /content_ciphertext: encrypted\.ciphertext/)
  assert.match(route, /content_sha256: encrypted\.sha256/)
  assert.match(route, /version_number: Number\(latest/)
  assert.match(route, /created_by: userId/)
})

test("revision route never updates or deletes immutable versions", () => {
  assert.doesNotMatch(route, /\.from\("document_versions"\)\.(?:update|delete)\(/)
})
