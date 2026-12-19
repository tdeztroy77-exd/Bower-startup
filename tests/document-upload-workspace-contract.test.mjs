import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const route = await readFile(join(here, "../app/api/documents/upload/route.ts"), "utf8")

test("document uploads resolve access from the document's canonical workspace", () => {
  assert.match(route, /resolveDocumentWorkspaceForDocument/)
  assert.match(route, /workspace_document_settings/)
  assert.match(route, /max_upload_bytes/)
  assert.match(route, /allowed_mime_types/)
})

test("upload names are encrypted and never copied into Storage object paths", () => {
  assert.match(route, /encryptDocumentOriginalFileName\(file\.name\)/)
  assert.match(route, /\/file\." \+ storedExtension/)
  assert.doesNotMatch(route, /sanitiseFileName|baseName/)
})

test("uploaded revisions are immutable and have verified file hashes", () => {
  assert.match(route, /createHash\("sha256"\)/)
  assert.match(route, /from\("document_versions"\)\.insert/)
  assert.match(route, /checksum_sha256: checksum/)
  assert.match(route, /versionId/)
  assert.match(route, /remove\(\[path\]\)/)
})

test("upload size and format limits are database-configured", () => {
  assert.match(route, /file\.size > maxBytes/)
  assert.match(route, /settings\.allowed_mime_types/)
  assert.doesNotMatch(route, /10\s*\*\s*1024\s*\*\s*1024/)
})
