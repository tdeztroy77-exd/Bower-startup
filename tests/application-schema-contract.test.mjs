import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

const migration = await readFile(
  new URL("../supabase-setup/72-applications-onboarding-foundation.sql", import.meta.url),
  "utf8",
)
const evidenceMigration = await readFile(
  new URL("../supabase-setup/73-application-evidence-consent-and-mime-hardening.sql", import.meta.url),
  "utf8",
)

test("Part 3 foundation creates separate application and tenancy aggregates", () => {
  for (const table of [
    "rental_applications",
    "application_applicants",
    "application_references",
    "application_screenings",
    "application_documents",
    "application_offers",
    "application_events",
    "application_access_grants",
    "application_intake_tokens",
    "unit_reservations",
    "tenancies",
    "tenancy_occupants",
  ]) {
    assert.match(migration, new RegExp(`create table if not exists public\\.${table}\\b`, "i"))
  }
})

test("applicant identity, references, screening and document evidence are not stored as plaintext payloads", () => {
  for (const column of [
    "identity_payload_ciphertext",
    "contact_payload_ciphertext",
    "response_payload_ciphertext",
    "result_payload_ciphertext",
    "reviewer_note_ciphertext",
  ]) {
    assert.match(migration, new RegExp(column, "i"))
  }
  assert.match(migration, /storage_object_path text not null/i)
  assert.doesNotMatch(migration, /public_url|document_bytes|identity_payload jsonb/i)
})

test("application access uses Bower identity and property-service authorization", () => {
  assert.match(migration, /private\.current_bower_user_id\(\)/i)
  assert.match(migration, /private\.can_access_property_service\(/i)
  assert.match(migration, /private\.can_manage_property_service\(/i)
  assert.match(migration, /application_access_grants/i)
  assert.match(migration, /review_screening/i)
  assert.match(migration, /manage_offers/i)
  assert.match(migration, /view_private_data/i)
  assert.doesNotMatch(migration, /auth\.uid\(\)/i)
})

test("intake tokens are server-only and events are append-only", () => {
  assert.match(migration, /revoke all on public\.application_intake_tokens from public, anon, authenticated/i)
  assert.match(migration, /application_events_are_append_only/i)
  assert.match(migration, /grant select on public\.rental_applications,[\s\S]*public\.application_events,[\s\S]*to authenticated/i)
  assert.doesNotMatch(migration, /grant .*application_events.*insert.*authenticated/i)
})

test("unit reservations serialize by unit and preserve occupancy semantics", () => {
  assert.match(migration, /select status into v_unit_status[\s\S]*for update/i)
  assert.match(migration, /unit_reservations_one_held_per_unit_idx/i)
  assert.match(migration, /expires_at <= now\(\)/i)
  assert.match(migration, /unit_not_available_for_reservation/i)
  assert.doesNotMatch(migration, /drop trigger[^;]*tenants_refresh_unit_occupancy/i)
  assert.doesNotMatch(migration, /update public\.property_units[\s\S]{0,300}set status/i)
})

test("accepted applications convert only to pending activation without touching legacy tenant/payment systems", () => {
  assert.match(migration, /status text not null default 'pending_activation'/i)
  assert.match(migration, /'pending_activation','active','ended','cancelled'/i)
  assert.doesNotMatch(migration, /insert into public\.tenants/i)
  assert.doesNotMatch(migration, /insert into public\.(rent_payments|mpesa_transactions|tenant_portal_tokens|esign_requests)/i)
  assert.match(migration, /server-written and remain[\s\S]*pending_activation until part 4/i)
})

test("all application and tenancy foundation tables have row-level security enabled", () => {
  for (const table of [
    "rental_applications",
    "application_applicants",
    "application_references",
    "application_screenings",
    "application_documents",
    "application_offers",
    "application_events",
    "application_access_grants",
    "application_intake_tokens",
    "unit_reservations",
    "tenancies",
    "tenancy_occupants",
  ]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`, "i"))
  }
})

test("application and offer lifecycle state is server-command controlled", () => {
  assert.match(migration, /application_lifecycle_requires_server_command/i)
  assert.match(migration, /offer_lifecycle_requires_server_command/i)
  assert.match(migration, /tenant_identity_link_requires_conversion_command/i)
  assert.match(migration, /before insert or update on public\.application_applicants/i)
  assert.match(migration, /application_events_are_append_only/i)
})

test("application evidence uses a dedicated private bucket and application-scoped object policy", () => {
  assert.match(migration, /'application-documents',[\s\S]*false,[\s\S]*10485760/i)
  assert.match(migration, /application_documents_object_read/i)
  assert.doesNotMatch(migration, /application_documents_object_upload/i)
  assert.match(migration, /private\.has_application_permission\(/i)
  assert.ok(migration.includes("storage_object_path = application_id::text || '/' || id::text"))
})

test("reservation state changes are server-only and release remains possible after occupancy changes", () => {
  assert.match(migration, /reservation creation and lifecycle changes are server-only/i)
  assert.match(migration, /if new\.status <> 'held' then[\s\S]*return new/i)
  assert.doesNotMatch(migration, /grant select, insert, update, delete on public\.unit_reservations to authenticated/i)
})

test("application data writes are server-only behind explicit command authorization", () => {
  assert.match(migration, /authenticated clients receive read-only access/i)
  assert.match(migration, /grant select on public\.rental_applications,[\s\S]*to authenticated/i)
  assert.doesNotMatch(migration, /grant (select, )?insert[^;]*public\.rental_applications[^;]*authenticated/i)
  assert.doesNotMatch(migration, /create policy rental_applications_(create|update)/i)
  assert.doesNotMatch(migration, /create policy application_(applicants|references|screenings|documents|offers)_(create|update|manage)/i)
})

test("tenancy occupants link to the Parts 1–2 household-member identity model", () => {
  assert.match(migration, /household_id uuid references public\.tenant_households\(id\)/i)
  assert.match(migration, /household_member_id uuid not null references public\.household_members\(id\)/i)
  assert.match(migration, /tenancy_primary_leaseholder_must_match_primary_tenant/i)
  assert.match(migration, /tenancy_occupant_must_be_approved_member_of_selected_household/i)
  assert.doesNotMatch(migration, /household_member_id uuid not null references public\.tenants\(id\)/i)
})

test("tenancy conversion requires an accepted unexpired offer and explicit applicant identity link", () => {
  assert.match(migration, /tenancy_requires_offer_accepted_application/i)
  assert.match(migration, /tenancy_requires_current_accepted_unexpired_offer/i)
  assert.match(migration, /tenancy_requires_explicit_primary_applicant_identity_link/i)
  assert.match(migration, /tenancy_terms_must_match_accepted_offer/i)
  assert.match(migration, /new_tenancy_must_start_pending_activation/i)
  assert.match(migration, /tenancy_lifecycle_requires_server_command/i)
})

test("application access enforces both management-arrangement and assigned-reviewer scope", () => {
  assert.match(migration, /\(coalesce\(ma\.assigned_member_id, ma\.lead_member_id\) is null[\s\S]*and[\s\S]*a\.assigned_reviewer_id is null/i)
  assert.match(migration, /private\.can_manage_rental_application\(target_application_id uuid\)/i)
})

test("tenancy household scope matches active household, property, company and primary tenant", () => {
  assert.match(migration, /v_household_status <> 'active'/i)
  assert.match(migration, /v_household_property_id is distinct from new\.property_id/i)
  assert.match(migration, /v_household_company_id is distinct from new\.company_id/i)
  assert.match(migration, /v_household_primary_tenant_id is distinct from new\.primary_tenant_id/i)
})

test("SECURITY DEFINER application functions pin search_path to pg_catalog", () => {
  const definitions = [...migration.matchAll(/create or replace function[\s\S]*?\$function\$/gi)]
    .map((match) => match[0])
    .filter((definition) => /security definer/i.test(definition))
  assert.ok(definitions.length >= 1)
  for (const definition of definitions) {
    assert.ok(definition.includes("set search_path = pg_catalog\nas $function$"))
  }
  assert.doesNotMatch(migration, /set search_path = pg_catalog,\s*(public|private)/i)
})

test("offer and tenancy financial terms require explicit financial permission", () => {
  assert.ok(migration.includes("'view_financial_terms'"))
  assert.ok(migration.includes("create policy application_offers_read on public.application_offers\n  for select to authenticated using (private.has_application_permission(application_id, 'view_financial_terms'));"))
  assert.ok(migration.includes("create policy tenancies_read on public.tenancies\n  for select to authenticated using (private.has_application_permission(application_id, 'view_financial_terms'));"))
  assert.ok(!migration.includes("create policy application_offers_read on public.application_offers\n  for select to authenticated using (private.can_access_rental_application(application_id));"))
  assert.ok(!migration.includes("create policy tenancies_read on public.tenancies\n  for select to authenticated using (private.can_access_rental_application(application_id));"))
})

test("draft creation rejects a null source explicitly", () => {
  assert.ok(migration.includes("if p_source is null or p_source not in ('staff','public_link','property_listing','referral','other') then"))
})

test("accountants can read financial terms only within rent-collection or accounting service scope", () => {
  assert.ok(migration.includes("public.company_role(a.company_id, private.current_bower_user_id()) = 'accountant'"))
  assert.ok(migration.includes("array['rent_collection','accounting']::text[]"))
  assert.ok(migration.includes("required_permission = 'view_financial_terms'"))
})

test("held reservations must be future-dated and cannot outlive their offer", () => {
  assert.ok(migration.includes("if new.expires_at <= now() then"))
  assert.ok(migration.includes("new.expires_at > v_offer_expires_at"))
  assert.ok(migration.includes("reservation_expiry_must_be_future"))
})

test("document upload is server-validated and permission checks are callable for the current actor", () => {
  assert.ok(!migration.includes("create policy application_documents_object_upload"))
  assert.ok(migration.includes("Direct authenticated uploads are intentionally not enabled"))
  assert.ok(migration.includes("create or replace function public.application_has_permission("))
  assert.ok(migration.includes("private.has_application_permission(p_application_id, p_permission)"))
  assert.ok(migration.includes("grant execute on function public.application_has_permission(uuid, text) to authenticated"))
})

test("reference requests require applicant consent and use service-only hashed response tokens", () => {
  assert.ok(migration.includes("applicant_consent_version text not null"))
  assert.ok(migration.includes("referee_consent_status text not null"))
  assert.ok(migration.includes("create table if not exists public.application_reference_tokens"))
  assert.ok(migration.includes("token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$')"))
  assert.ok(migration.includes("revoke all on public.application_reference_tokens from public, anon, authenticated"))
  assert.ok(migration.includes("grant all on public.application_reference_tokens to service_role"))
  assert.ok(migration.includes("manage_references"))
})

test("screening records require consent and encrypt results and reviewer notes", () => {
  assert.ok(migration.includes("consent_version text not null"))
  assert.ok(migration.includes("consented_at timestamptz not null"))
  assert.ok(migration.includes("reviewer_note_ciphertext text"))
  assert.ok(migration.includes("result_payload_ciphertext text"))
})

test("application documents encrypt original filenames and enforce digest, MIME and opaque path", () => {
  assert.ok(migration.includes("original_filename_ciphertext text not null"))
  assert.ok(migration.includes("sha256_digest text not null check (sha256_digest ~ '^[a-f0-9]{64}$')"))
  assert.ok(migration.includes("storage_object_path = application_id::text || '/' || id::text"))
  assert.ok(migration.includes("storage_bucket text not null default 'application-documents'"))
  assert.ok(migration.includes("manage_documents"))
})

test("migration 73 hardens evidence consent, encrypted metadata and supported MIME types", () => {
  assert.ok(evidenceMigration.includes("applicant_consent_withdrawn_at"))
  assert.ok(evidenceMigration.includes("referee_consent_withdrawn_at"))
  assert.ok(evidenceMigration.includes("application_documents_supported_mime_check"))
  assert.ok(evidenceMigration.includes("allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp']"))
  assert.ok(evidenceMigration.includes("allowed_mime_types = array['application/pdf','image/jpeg','image/png','image/webp']"))
  assert.ok(!evidenceMigration.includes("'application/msword'"))
})
