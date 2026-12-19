import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const source = await readFile(join(here, "../lib/documents/content-crypto.ts"), "utf8")

test("document content encryption is server-only and uses the shared AES-GCM field layer", () => {
  assert.match(source, /^import "server-only"/)
  assert.match(source, /encryptField/)
  assert.match(source, /decryptFieldStrict/)
  assert.match(source, /createHash\("sha256"\)/)
  assert.match(source, /document_versions\.content/)
  assert.match(source, /document_template_versions\.content/)
  assert.match(source, /workspace_document_settings\.esign_consent_text/)
})

test("document content and template content are encrypted with stable AAD contexts", () => {
  assert.match(source, /encryptDocumentContent/)
  assert.match(source, /decryptDocumentContent/)
  assert.match(source, /encryptDocumentTemplateContent/)
  assert.match(source, /decryptDocumentTemplateContent/)
  assert.match(source, /encryptWorkspaceEsignConsentText/)
  assert.match(source, /decryptWorkspaceEsignConsentText/)
  assert.match(source, /document_versions\.original_file_name/)
})

test("delivery and signature PII use dedicated authenticated-data contexts", () => {
  assert.match(source, /document_deliveries\." \+ field/)
  assert.match(source, /esign_requests\." \+ field/)
  assert.match(source, /esign_events\." \+ field/)
  assert.match(source, /encryptDocumentDeliveryField/)
  assert.match(source, /encryptSignatureRequestField/)
  assert.match(source, /encryptSignatureEventField/)
  assert.doesNotMatch(source, /console\.(log|debug|info)/)
})

test("editable content is JSON-serialised and hashed before encryption", () => {
  assert.match(source, /JSON\.stringify\(value\)/)
  assert.match(source, /sha256: createHash/)
  assert.match(source, /decryptJson/)
  assert.match(source, /JSON\.parse\(plaintext\)/)
})
