import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const documents = readFileSync(new URL("../app/api/applications/[id]/documents/route.ts", import.meta.url), "utf8")
const documentGet = documents.slice(documents.indexOf("export const GET"), documents.indexOf("export const POST"))
const download = readFileSync(new URL("../app/api/applications/[id]/documents/[documentId]/download/route.ts", import.meta.url), "utf8")
const review = readFileSync(new URL("../app/api/applications/[id]/documents/[documentId]/review/route.ts", import.meta.url), "utf8")
const migration = readFileSync(new URL("../supabase-setup/75-application-document-access-audit.sql", import.meta.url), "utf8")
const commands = readFileSync(new URL("../supabase-setup/74-application-reference-screening-document-commands.sql", import.meta.url), "utf8")

test("document uploads validate signatures and metadata before service-role storage writes", () => {
  assert.match(documents, /detectMime/)
  assert.match(documents, /application\/pdf/)
  assert.match(documents, /image\/webp/)
  assert.match(documents, /createServiceClient/)
  assert.match(documents, /application_documents\.original_filename_ciphertext/)
  assert.match(documents, /create_application_document_record/)
  assert.match(documents, /createHash\("sha256"\)/)
  assert.match(documents, /remove\(\[objectPath\]\)/)
})

test("document listing requires private-data permission and never returns object paths", () => {
  assert.match(documents, /view_private_data/)
  assert.match(documents, /decryptField/)
  assert.doesNotMatch(documentGet, /storage_object_path/)
})

test("document download returns a short-lived signed URL and records an audit event", () => {
  assert.match(download, /createSignedUrl\(document\.storage_object_path, 60, \{ download: true \}\)/)
  assert.match(download, /record_application_document_download/)
  assert.match(download, /expires_in: 60/)
})

test("document review is permission-scoped and encrypts reviewer notes", () => {
  assert.match(review, /manage_documents/)
  assert.match(review, /encryptField/)
  assert.match(review, /application_documents\.reviewer_note_ciphertext/)
  assert.match(review, /review_application_document/)
  assert.match(commands, /create_application_document_record/)
  assert.match(commands, /storage\.objects o/)
})

test("storage reads are forced through the audited download route", () => {
  assert.match(migration, /drop policy if exists application_documents_object_read on storage\.objects/)
  assert.match(migration, /record_application_document_download/)
  assert.match(migration, /document_downloaded/)
  assert.match(migration, /manage_documents/)
  assert.match(migration, /application_references_read_private/)
})
