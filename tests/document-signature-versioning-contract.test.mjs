import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/90-document-version-signatures.sql"), "utf8")

test("new signing requests bind to an exact immutable source version", () => {
  assert.match(migration, /document_version_id uuid/)
  assert.match(migration, /workspace_id uuid/)
  assert.match(migration, /document_id uuid/)
  assert.match(migration, /esign_requests_source_version_fk/)
  assert.match(migration, /esign_requests_workspace_document_fk/)
  assert.match(migration, /esign_source_version_must_match_document_workspace/)
  assert.match(migration, /esign_source_hash_must_match_immutable_document_version/)
  assert.match(migration, /v_source_hash is distinct from new.source_document_hash/)
  assert.match(migration, /document_binding_check/)
  assert.match(migration, /fields_ciphertext is not null/)
  assert.match(migration, /signer_email_ciphertext is not null/)
  assert.match(migration, /fields = '\{\}'::jsonb/)
  assert.match(migration, /version_bound_esign_events_must_encrypt_signer_data/)
})

test("signed output is a later immutable version of the same document", () => {
  assert.match(migration, /signed_document_version_id uuid/)
  assert.match(migration, /esign_requests_signed_version_fk/)
  assert.match(migration, /v_signed_number <= v_source_number/)
  assert.match(migration, /v_signed_checksum is distinct from new.signed_document_hash/)
  assert.match(migration, /esign_signed_version_must_be_a_later_version_of_same_document/)
  assert.match(migration, /signed_document_hash/)
  assert.match(migration, /source_document_hash/)
})

test("new signature evidence and consent are encrypted and retained", () => {
  assert.match(migration, /fields_ciphertext text/)
  assert.match(migration, /signer_name_ciphertext text/)
  assert.match(migration, /signer_email_ciphertext text/)
  assert.match(migration, /signer_ip_ciphertext text/)
  assert.match(migration, /signer_agent_ciphertext text/)
  assert.match(migration, /electronic_consent_at timestamptz/)
  assert.match(migration, /electronic_consent_version text/)
  assert.match(migration, /electronic_consent_text_hash/)
  assert.match(migration, /esign_consent_must_match_current_workspace_policy/)
  assert.match(migration, /signed_at is not null/)
  assert.match(migration, /esign_requests_new_signed_record_check/)
})

test("signing request identity is immutable and terminal states cannot change", () => {
  assert.match(migration, /guard_esign_document_version_binding_before_write/)
  assert.match(migration, /esign_request_identity_and_source_version_are_immutable/)
  assert.match(migration, /esign_signer_identity_consent_and_hashes_are_immutable/)
  assert.match(migration, /esign_terminal_status_is_immutable/)
  assert.match(migration, /esign_events_immutable/)
})

test("legacy signing records and token links are preserved", () => {
  assert.match(migration, /alter column tenant_id drop not null/)
  assert.match(migration, /alter column template_id drop not null/)
  assert.match(migration, /token_hash/)
  assert.match(migration, /foreign key \(tenant_id\) references public\.tenants\(id\) on delete set null/)
  assert.match(migration, /foreign key \(user_id\) references auth\.users\(id\) on delete set null/)
  assert.match(migration, /esign_requests_are_retained_and_must_be_voided_not_deleted/)
  assert.doesNotMatch(migration, /drop column.*(tenant_id|template_id|fields|signed_docx)/i)
  assert.doesNotMatch(migration, /delete from public\.esign_(requests|events)/i)
})

test("public signing data remains service-role-only", () => {
  assert.match(migration, /alter table public\.esign_requests enable row level security/)
  assert.match(migration, /alter table public\.esign_events enable row level security/)
  assert.match(migration, /revoke all on public\.esign_requests, public\.esign_events from public, anon, authenticated/)
  assert.match(migration, /grant all on public\.esign_requests, public\.esign_events to service_role/)
})
