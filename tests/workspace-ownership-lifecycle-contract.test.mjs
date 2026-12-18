import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const transfer = await readFile(join(here, "../supabase-setup/84-property-ownership-transfer-history.sql"), "utf8")
const legalOwner = await readFile(join(here, "../supabase-setup/85-legal-owner-read-access.sql"), "utf8")

test("ownership transfer history is append-only and access-scoped", () => {
  assert.match(transfer, /create table if not exists public\.property_ownership_transfers/)
  assert.match(transfer, /previous_owners jsonb not null/)
  assert.match(transfer, /new_owners jsonb not null/)
  assert.match(transfer, /evidence_document_id uuid references public\.documents\(id\) on delete restrict/)
  assert.match(transfer, /Ownership transfer history is append-only/)
  assert.match(transfer, /before update or delete on public\.property_ownership_transfers/)
  assert.match(transfer, /target_recorded_by = private\.current_bower_user_id\(\)/)
  assert.match(transfer, /private\.can_manage_property_ownership\(target_property_id\)/)
  assert.match(transfer, /private\.can_manage_workspace_properties\(p\.workspace_id\)/)
  assert.match(transfer, /revoke all on public\.property_ownership_transfers from public, anon, authenticated/)
  assert.match(transfer, /grant select on public\.property_ownership_transfers to authenticated/)
})

test("ownership transfer validates shares and safely handles invalid input", () => {
  assert.match(transfer, /jsonb_typeof\(p_new_owners\) is distinct from 'array' then/)
  assert.match(transfer, /jsonb_array_length\(p_new_owners\) < 1/)
  assert.match(transfer, /v_share_total <> 100/)
  assert.match(transfer, /ownership_percentage <> round\(x\.ownership_percentage, 2\)/)
  assert.match(transfer, /p_effective_date > current_date/)
  assert.match(transfer, /private\.can_manage_property_ownership\(p_property_id\)/)
  assert.doesNotMatch(transfer, /ownership_status = 'verified'/)
})

test("ownership transfer preserves non-owner and other-company relationships", () => {
  assert.match(transfer, /delete from public\.property_party_roles[\s\S]*?role = 'owner'/)
  assert.match(transfer, /delete from public\.managed_landlord_properties[\s\S]*?company_id = v_property\.company_id/)
  assert.match(transfer, /manager, agent and agency role IDs/)
  assert.match(transfer, /when v_property\.company_id is not null then v_primary_landlord_id[\s\S]*?else landlord_id/)
  assert.doesNotMatch(transfer, /update public\.(tenants|rent_payments|expenses|documents|property_management_arrangements|property_portfolio_properties)/)
})

test("legal-owner read access is limited to property metadata and workspace-scoped portfolio links", () => {
  assert.match(legalOwner, /private\.can_view_legal_owner_property/)
  assert.match(legalOwner, /properties_select_legal_owner/)
  assert.match(legalOwner, /contacts_select_linked_owner_identity/)
  assert.match(legalOwner, /property_party_roles_select_legal_owner/)
  assert.match(legalOwner, /property_units_select_legal_owner/)
  assert.match(legalOwner, /property_management_arrangements_select_legal_owner/)
  assert.match(legalOwner, /private\.is_workspace_member\(p\.workspace_id\)/)
  assert.match(legalOwner, /private\.can_manage_workspace_properties\(p\.workspace_id\)/)
  assert.doesNotMatch(legalOwner, /public\.company_role\(p\.company_id/)
  assert.doesNotMatch(legalOwner, /create policy .* on public\.(tenants|rent_payments|expenses|documents)/)
})
