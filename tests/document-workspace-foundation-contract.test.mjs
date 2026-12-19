import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/89-workspace-document-foundation.sql"), "utf8")

test("documents are assigned to a canonical workspace without inventing ownership", () => {
  assert.match(migration, /Canonical workspace migration 82 must be applied/)
  assert.match(migration, /add column if not exists workspace_id uuid/)
  assert.match(migration, /alter column workspace_id set not null/)
  assert.match(migration, /alter column file_url drop not null/)
  assert.match(migration, /p\.workspace_id from public\.properties/)
  assert.match(migration, /public\.property_units/)
  assert.match(migration, /public\.property_management_arrangements/)
  assert.match(migration, /public\.tenants/)
  assert.match(migration, /workspace_type = 'personal'/)
  assert.match(migration, /Document workspace backfill incomplete/)
  assert.match(migration, /A document creator is not an active member/)
  assert.doesNotMatch(migration, /delete from public\.(documents|properties|tenants)/i)
})

test("document categories are workspace data, not a Bower preset catalogue", () => {
  assert.match(migration, /create table if not exists public\.document_categories/)
  assert.match(migration, /document_categories_workspace_name_uidx/)
  assert.doesNotMatch(migration, /documents_category_or_legacy_type_check/)
  assert.match(migration, /drop constraint if exists documents_type_check/)
  assert.match(migration, /Retain customer-defined legacy labels/)
  assert.doesNotMatch(migration, /insert into public\.document_categories\s*\([^;]*values\s*\(/i)
  assert.doesNotMatch(migration, /insert into public\.document_templates/i)
})

test("document revisions are immutable, sequential and workspace-bound", () => {
  assert.match(migration, /create table if not exists public\.document_versions/)
  assert.match(migration, /document_versions_document_workspace_fk/)
  assert.match(migration, /document_versions_storage_object_unique/)
  assert.match(migration, /document_versions_immutable/)
  assert.match(migration, /guard_document_version_append_before_insert/)
  assert.match(migration, /document_version_must_be_next_sequential_revision/)
  assert.match(migration, /set_document_current_version_after_insert/)
  assert.match(migration, /current_document_version_must_belong_to_document/)
  assert.match(migration, /checksum_sha256/)
  assert.match(migration, /content_sha256/)
  assert.match(migration, /content_sha256 text not null/)
  assert.match(migration, /document_versions_content_hash_required/)
  assert.match(migration, /original_file_name_ciphertext/)
  assert.match(migration, /content_ciphertext/)
  assert.match(migration, /content_schema_version/)
  assert.match(migration, /document_versions_content_or_file_check/)
  assert.match(migration, /document_id::text \|\| '\/' \|\| id::text/)
})

test("customer-created templates have immutable saved revisions and no seeded content", () => {
  assert.match(migration, /create table if not exists public\.document_templates/)
  assert.match(migration, /create table if not exists public\.document_template_versions/)
  assert.match(migration, /content_ciphertext text not null/)
  assert.match(migration, /variable_schema jsonb/)
  assert.match(migration, /document_template_versions_immutable/)
  assert.match(migration, /guard_document_template_version_append_before_insert/)
  assert.match(migration, /set_document_template_current_version_after_insert/)
  assert.match(migration, /customer-created templates/)
})

test("delivery records bind to the exact document version sent", () => {
  assert.match(migration, /create table if not exists public\.document_deliveries/)
  assert.match(migration, /document_deliveries_version_workspace_fk/)
  assert.match(migration, /recipient_email/)
  assert.match(migration, /provider_message_id/)
  assert.match(migration, /delivered_at/)
  assert.match(migration, /failed_at/)
  assert.match(migration, /delivery_format text/)
  assert.match(migration, /recipient_email_ciphertext/)
  assert.match(migration, /subject_ciphertext/)
  assert.doesNotMatch(migration, /recipient_email text|recipient_name text|subject text|message text/i)
})

test("workspace document settings and Storage policies preserve existing objects", () => {
  assert.match(migration, /create table if not exists public\.workspace_document_settings/)
  assert.match(migration, /provision_workspace_document_settings_after_insert/)
  assert.match(migration, /allowed_mime_types/)
  assert.match(migration, /file_size_limit is not null/)
  assert.doesNotMatch(migration, /10485760/)
  assert.match(migration, /workspaces\/\{workspace_id\}\/members\/\{user_id\}\/documents/)
  assert.match(migration, /workspace_documents_select_member/)
  assert.match(migration, /workspace_documents_insert_member/)
  assert.match(migration, /where v\.storage_bucket = 'documents'[\s\S]*?and v\.storage_path = name/)
  assert.match(migration, /Existing user-folder Storage policies remain in place/)
  assert.doesNotMatch(migration, /delete from storage\.objects/i)
})

test("document tables expose only workspace-scoped operations", () => {
  assert.match(migration, /documents_select_workspace_member/)
  assert.match(migration, /documents_insert_workspace_member/)
  assert.match(migration, /documents_update_workspace_member/)
  assert.match(migration, /document_versions_select_workspace_member/)
  assert.match(migration, /document_templates_select_workspace_member/)
  assert.match(migration, /document_deliveries_select_workspace_member/)
  assert.match(migration, /revoke all on public\.documents/)
  assert.match(migration, /from public, anon, authenticated/)
  assert.doesNotMatch(migration, /grant .*delete on public\.documents/i)
})
