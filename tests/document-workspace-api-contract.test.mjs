import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(import.meta.url))
const read = (path) => readFile(join(root, path), "utf8")
const [listRoute, detailRoute, uploadRoute, form] = await Promise.all([
  read("../app/api/documents/route.ts"),
  read("../app/api/documents/[id]/route.ts"),
  read("../app/api/documents/upload/route.ts"),
  read("../components/document-upload-form.tsx"),
])

test("document list and create routes resolve the active canonical workspace", () => {
  assert.match(listRoute, /resolveDocumentWorkspace/)
  assert.match(listRoute, /\.eq\("workspace_id", workspace\.workspaceId\)/)
  assert.match(listRoute, /\.is\("deleted_at", null\)/)
  assert.match(listRoute, /workspace_id: workspace\.workspaceId/)
  assert.doesNotMatch(listRoute, /\.eq\("user_id", userId\)/)
})

test("new document drafts are created before a file revision is uploaded", () => {
  assert.match(listRoute, /file_url: null/)
  assert.match(listRoute, /file_size: null/)
  assert.match(uploadRoute, /Create the document before uploading a revision/)
  assert.match(form, /method: "POST"[\s\S]*?\/api\/documents/)
  assert.match(form, /fd\.append\("document_id", currentDocumentId\)/)
  assert.match(form, /\/api\/documents\/upload/)
})

test("uploaded revisions are workspace-scoped, immutable and integrity checked", () => {
  assert.match(uploadRoute, /workspace_document_settings/)
  assert.match(uploadRoute, /max_upload_bytes/)
  assert.match(uploadRoute, /allowed_mime_types/)
  assert.match(uploadRoute, /workspaces\//)
  assert.match(uploadRoute, /document_versions/)
  assert.match(uploadRoute, /checksum_sha256/)
  assert.match(uploadRoute, /encryptDocumentOriginalFileName/)
  assert.match(uploadRoute, /version_number/)
  assert.doesNotMatch(uploadRoute, /10 \* 1024 \* 1024/)
})

test("document deletion archives records and preserves revision files", () => {
  assert.match(detailRoute, /deleted_at: new Date\(\)\.toISOString\(\)/)
  assert.doesNotMatch(detailRoute, /\.delete\(/)
  assert.doesNotMatch(detailRoute, /storage\.from\([^)]*\)\.remove/)
})

test("document labels are user-entered instead of Bower presets", () => {
  assert.match(form, /Custom label \(optional\)/)
  assert.doesNotMatch(form, /documentTypes/)
  assert.doesNotMatch(form, /MAX_FILE_SIZE/)
  assert.doesNotMatch(form, /Lease Agreement|Insurance Document|Inspection Report/)
})
