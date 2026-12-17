import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const migration = readFileSync(new URL("../supabase-setup/79-application-offers-and-lifecycle-commands.sql", import.meta.url), "utf8")
const lifecycle = readFileSync(new URL("../lib/applications/lifecycle.ts", import.meta.url), "utf8")
const statusRoute = readFileSync(new URL("../app/api/applications/[id]/status/route.ts", import.meta.url), "utf8")
const offersRoute = readFileSync(new URL("../app/api/applications/[id]/offers/route.ts", import.meta.url), "utf8")
const detailsRoute = readFileSync(new URL("../app/api/public/application-offers/details/route.ts", import.meta.url), "utf8")
const responseRoute = readFileSync(new URL("../app/api/public/application-offers/respond/route.ts", import.meta.url), "utf8")
const offerPage = readFileSync(new URL("../app/offer/respond/page.tsx", import.meta.url), "utf8")
const offerForm = readFileSync(new URL("../app/offer/respond/offer-response-form.tsx", import.meta.url), "utf8")
const expiryCron = readFileSync(new URL("../app/api/cron/expire-application-offers/route.ts", import.meta.url), "utf8")

test("database status transitions follow the shared application lifecycle", () => {
  assert.ok(lifecycle.includes('draft: ["submitted", "withdrawn"]'))
  assert.ok(migration.includes("when 'draft' then p_to_status in ('submitted','withdrawn')"))
  assert.ok(migration.includes("when 'in_review' then p_to_status in ('information_required','screening','rejected','withdrawn')"))
  assert.ok(migration.includes("when 'screening' then p_to_status in ('in_review','rejected','withdrawn')"))
  assert.ok(statusRoute.includes("make_decisions"))
  assert.ok(migration.includes("private.has_application_permission(p_application_id, 'make_decisions')"))
})

test("submission requires a primary applicant and recorded consent", () => {
  assert.ok(migration.includes("primary_applicant_and_consent_required_before_submission"))
  assert.ok(migration.includes("a.consent_withdrawn_at is null"))
  assert.ok(migration.includes("decision_reason_code = case when p_to_status in ('rejected','withdrawn') then p_reason_code"))
  assert.ok(migration.includes("p_reason_code is null or p_reason_code not in"))
  assert.ok(migration.includes("application_status_changed"))
})

test("offer issuance requires manage_offers and encrypted terms", () => {
  assert.ok(offersRoute.includes("encryptField"))
  assert.ok(offersRoute.includes("manage_offers"))
  assert.ok(offersRoute.includes("application_offers.terms_ciphertext"))
  assert.ok(migration.includes("private.has_application_permission(p_application_id, 'manage_offers')"))
  assert.ok(migration.includes("p_terms_ciphertext !~"))
  assert.ok(migration.includes("application_offer_terms_or_dates_invalid"))
  assert.ok(migration.includes("case when coalesce(fee.value ->> 'amount','') ~"))
  assert.ok(migration.includes("status = 'issued'"))
  assert.ok(migration.includes("offer_issued"))
})

test("offer response tokens are hashed, single-use and service-role-only", () => {
  assert.ok(migration.includes("token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$')"))
  assert.ok(migration.includes("application_offer_response_tokens_one_live_per_offer_idx"))
  assert.ok(migration.includes("revoke all on public.application_offer_response_tokens from public, anon, authenticated"))
  assert.ok(migration.includes("grant execute on function public.respond_to_application_offer(text, text, text) to service_role"))
  assert.ok(migration.includes("used_at = now()"))
  assert.ok(migration.includes("p_acceptance_consent_version is distinct from 'rental-offer-acceptance-v1'"))
  assert.ok(migration.includes("offer_acceptance_consent_version_required"))
})

test("unit reservations serialize on the unit and protect pending tenancies", () => {
  assert.ok(migration.includes("from public.property_units where id = new.unit_id for update"))
  assert.ok(migration.includes("tenancies_one_pending_or_active_per_unit_idx"))
  assert.ok(migration.includes("unit_has_pending_or_active_tenancy"))
  assert.ok(migration.includes("interval '48 hours'"))
  assert.ok(migration.includes("get diagnostics v_reservation_rows = row_count"))
  assert.ok(migration.includes("unit_reservations"))
})

test("offer metadata access is separated from financial-term access", () => {
  assert.ok(migration.includes("list_application_offer_metadata"))
  assert.ok(offersRoute.includes("financial_terms_visible: false"))
  assert.ok(offersRoute.includes("financial_terms_visible: true"))
})

test("public offer response protects and removes the bearer token from the URL", () => {
  assert.ok(detailsRoute.includes("isSameOrigin"))
  assert.ok(detailsRoute.includes("get_application_offer_public_details"))
  assert.ok(responseRoute.includes("isSameOrigin"))
  assert.ok(responseRoute.includes("respond_to_application_offer"))
  assert.ok(responseRoute.includes("Cache-Control"))
  assert.ok(offerForm.includes("window.history.replaceState"))
  assert.ok(offerForm.includes('setToken("")'))
  assert.ok(offerPage.includes("index: false"))
  assert.ok(offerPage.includes("no-referrer"))
})

test("service-only offer expiry command is available for scheduled maintenance", () => {
  assert.ok(migration.includes("expire_stale_application_offers"))
  assert.ok(migration.includes("conversion_window_expired"))
  assert.ok(migration.includes("a.status = 'offer_accepted'"))
  assert.ok(migration.includes("t.status in ('pending_activation','active')"))
  assert.ok(migration.includes("grant execute on function public.expire_stale_application_offers() to service_role"))
  assert.ok(expiryCron.includes("process.env.CRON_SECRET"))
  assert.ok(expiryCron.includes("timingSafeEqual"))
  assert.ok(expiryCron.includes("expire_stale_application_offers"))
})

test("migration 79 has one definition per lifecycle command and balanced function bodies", () => {
  for (const name of ["transition_rental_application", "create_and_issue_application_offer", "list_application_offer_metadata", "get_application_offer_public_details", "respond_to_application_offer", "expire_stale_application_offers"]) {
    assert.equal(migration.split("create or replace function public." + name + "(").length - 1, 1)
  }
  assert.equal((migration.match(/\$function\$/g) ?? []).length % 2, 0)
})
