# Bower legal and privacy readiness review

**Status:** Internal working document — not a customer-facing policy, legal opinion, or assurance of compliance.  
**Review date:** 14 December 2026  
**Repository baseline:** `main` at `391dd0a988b19c2ddff6d009b51ec78cdb18e18f`  
**Production URL:** `https://v0-bower-startup.vercel.app/`

> Do not publish or treat the accompanying draft terms as final until the operator identity, live provider configuration, product behaviour, and Kenyan counsel review are complete. A policy cannot cure an unsafe product implementation or waive statutory rights.

## Executive assessment

The current legal pages are not safe to rely on as a complete customer contract. The most material problems are inaccurate operator identity, stale infrastructure references, inconsistent cookie/analytics statements, incomplete disclosure of data flows and cross-border transfers, and operational promises that have not been proven.

This is a fixable set of issues. The correct approach is to align the product and its notices, not simply add broad liability disclaimers.

## Confirmed facts from repository and connected infrastructure

- The current canonical product URL is `https://v0-bower-startup.vercel.app/`. The root layout uses this URL for metadata, but `lib/brand.ts` still declares `bower.africa` as the domain and site URL. The user has identified the Vercel URL as the only current canonical URL; do not present `bower.africa` as an active official domain unless separately verified.
- Supabase project `kgxyhvzimgybgpuvbcry` is hosted in AWS **US East (us-east-1)**. Privacy and DPA wording should disclose the known region and explain any other provider processing locations, rather than saying the location is unknown.
- Firebase is the configured identity provider in the application architecture. Supabase is used for PostgreSQL, row-level security and object storage. Vercel hosts and delivers the application.
- Application schema and code handle account identity/contact data, property and ownership details, tenant and lease records, payments/expenses, uploaded documents and identity materials, signatures, emergency contacts, location coordinates, and some IP/user-agent audit data.
- `components/property-map.tsx` loads OpenStreetMap tiles directly in the visitor's browser from `{s}.tile.openstreetmap.org`. The visitor's IP address and requested tile areas are therefore disclosed to the tile service. The page includes visible OpenStreetMap attribution.
- `lib/geocoding.ts` sends property/address search text from the Bower server to the public Nominatim service. Its in-process throttle is not a globally coordinated rate limiter across serverless instances, and requests use `cache: "no-store"`. Property addresses can identify people or reveal sensitive property details.
- `app/layout.tsx` uses Next.js `next/font/google` for Fraunces. The Google font is fetched at build time and self-hosted by Next.js; this is not the same as a visitor's browser requesting a Google Fonts CDN asset at runtime.
- Satoshi font files are committed locally under `app/fonts` and loaded with `next/font/local`. The repository has no corresponding font licence file in that directory. The Fontshare/ITF licence must be confirmed for this SaaS distribution use before continuing to ship it.
- `components/cookie-consent.tsx` tells visitors that analytics cookies are used and offers Reject/Accept. The cookie policy says no analytics or advertising cookies are shipped and that both choices behave the same. This is a direct, material inconsistency.
- `@vercel/analytics` exists in `package.json`; its presence alone does not prove that analytics is active. A complete code/config/runtime check is required before making a public statement.
- The DPA currently names **Bower Ltd** without verified company registration, says Neon is a database subprocessor, and says no special-category data is processed by default. Those statements must not remain as written.
- The current public subprocessor list includes Firebase, Supabase, Resend, Vercel, Daraja and Stripe. Code supports Resend, Daraja and Africa's Talking conditionally; provider credentials were not present in the Vercel environment inventory previously checked. Absence from Vercel environment variables does not rule out customer-specific credentials or another integration path. Do not label conditional providers active until verified.
- Current terms claim a monthly/annual billing model, no setup/cancellation/per-transaction rent fees, a 12-month liability cap, account deletion in Settings, and Nairobi courts. Each claim requires commercial, UI, payment and legal verification.
- No open PRs were returned by the current GitHub open-PR search. This legal work is being kept on a separate draft branch.

## Risk register and required remediation

### P0 — Must resolve before legal pages are published

1. **Identify the legal operator.** Confirm the exact registered entity (or the individual/sole proprietor currently operating Bower), registration number if any, physical/registered address, jurisdiction, and privacy/security contact. Remove the unsupported “Bower Ltd” reference. Do not invent a company.
2. **Fix the data-role analysis.** Bower is likely a controller for its own account administration, security, support, billing and product operations, and a processor for customer-directed tenant/property records. A customer may itself be a processor for an owner. The contract must map roles by processing activity, not declare every customer a controller.
3. **Correct the sensitive-data statement.** Kenya's Data Protection Act definition of sensitive personal data includes property details. The product processes property details and may process identity documents, signatures, financial and location data. Do not say “special categories: none by default.” Have Kenyan counsel classify each field and determine whether a DPIA is required.
4. **Document cross-border transfers.** The Supabase database is in US East. Establish the relevant transfer mechanism, provider contractual safeguards, any sensitive-data transfer requirements, data-subject notice and any consent/authorization required. A generic “ask us where data is stored” is not an adequate disclosure.
5. **Stop sending identifiable property addresses to public Nominatim until assessed.** Replace it with a contracted geocoding provider under appropriate terms and safeguards, or operate a suitable service. Add persistent caching, global rate limiting, provider switchability and a rule against submitting tenant/owner names or other personal details. Do not assume the current per-process throttle satisfies the public service's global one-request-per-second policy.
6. **Reconcile cookie consent and analytics.** Inspect every analytics import, runtime integration, tag manager, server-side analytics and cookie/local-storage write. Either remove analytics claims and controls if no non-essential analytics are used, or implement consent gating before any non-essential analytics executes. Make Accept/Reject meaningful and provide a way to change the choice.
7. **Verify the Satoshi licence.** Obtain written confirmation from the licensor that this use is permitted, or replace Satoshi with a font under a suitable open licence (for example SIL OFL) and include the full licence/attribution notice in the repository. Keep evidence of the licence version and source. Do not assume “free for commercial use” permits embedding in a SaaS used by third parties.
8. **Reconcile the subprocessor register.** Confirm provider activation, purpose, categories, region, transfer terms, DPA, retention and whether customer-specific credentials are supported. Include map tile/geocoding providers and any telemetry providers that receive personal data. Remove Neon.

### P1 — Must resolve before onboarding paying or enterprise customers

9. **Test data rights and deletion.** Verify export, access, correction, objection, restriction and deletion paths for users, landlords, tenants and other data subjects. Confirm that deletion cascades correctly, respects legal holds, and handles private files, backups, logs and provider copies. Do not promise a 7-day response or 90-day deletion unless operationally supported.
10. **Set a retention schedule.** Define retention by category: account/authentication, tenant/property records, contracts/signatures, payment/audit records, support/security logs, uploaded files, backups and temporary imports. Identify the event that starts each retention clock and how backups expire.
11. **Verify the breach runbook.** Kenya's law imposes statutory notification duties and timelines on controllers and processors. Internal escalation must be faster than the external deadline. Define triage, containment, evidence preservation, customer notification, ODPC assessment and communications.
12. **Classify payment flows.** Map STK Push, Paybill/Till, C2B callbacks, settlement account ownership, refunds, reversals, reconciliation and any subscription payments. Confirm whether Bower ever receives, controls, holds, pools or transfers funds. Obtain Kenyan payments counsel/CBK classification before stating Bower is or is not a payment service provider.
13. **Classify property/agency activity.** Confirm whether Bower is strictly software or whether staff/platform features introduce tenants/landlords, advertise property, negotiate rent/lease terms, arrange viewings, collect rent as intermediary or manage property. Obtain EARB/estate-agency counsel classification before asserting that registration is not required.
14. **Fix the public claims.** Validate “encrypted fields”, backup encryption, access isolation, export/delete controls, short-lived signed links, security incident response and any service availability statements against code and tests.
15. **Add a tenant/data-subject notice.** B2B terms between Bower and a landlord do not replace the landlord's notice to tenants. Provide a customer-facing template and require customers to give it before entering tenant data.
16. **E-signature notice.** Explain the signing workflow, identity/authentication evidence, event records, IP/user-agent collection, timestamping, consent to electronic records, and how a signer can request a copy. Do not promise a signature is valid in every jurisdiction or context.
17. **Commercial terms.** Confirm plans, trials, taxes, renewals, refunds, cancellation, payment collection, failed payments, price changes and whether Bower ever charges rent transaction fees. Do not state a 12-month liability cap without counsel review and carve-outs.
18. **Security contact and privacy contact.** Confirm that the support email is monitored and that requests are assigned and tracked. Publish a separate security reporting route if possible.

## Current public-page defects

| Page | Defect to correct |
|---|---|
| Terms | Repeated section headings; unsupported billing promises; broad liability clause; “Bower” presented as operator without legal identity; account deletion claim; governing-law/forum clause requires counsel review. |
| Privacy | Incorrect operator identity; incomplete categories; missing clear US East disclosure; inaccurate analytics statement; inaccurate/incomplete provider list; unsupported 7-business-day response promise; no useful explanation of IP/referrer/map/geocoding flows. |
| Cookies | Contradicts banner and privacy policy; no actual preference management after initial choice; storage inventory is incomplete. |
| DPA | Incorrect “Bower Ltd”; stale Neon reference; incorrect “no special categories”; vague transfer terms; unsupported fixed deletion window; subprocessor list incomplete; processor obligations and audit/assistance terms too thin. |
| Subprocessors | Missing OpenStreetMap tile and Nominatim services; region and activation status need verification; Resend/Daraja/Stripe need activation checks; Africa's Talking is missing if enabled. |
| Security | Data location wording is vague despite known Supabase region; claims need technical evidence; security reporting workflow needs operational owner. |

## Suggested legal document set

1. Terms of Service / Customer Agreement (personal landlord and company workspace schedules; tenant-facing use addressed separately).
2. Privacy Notice (Bower's controller activities, data categories, lawful purposes/bases, recipients, international transfers, rights and contacts).
3. Data Processing Agreement (customer-specific processing instructions, scope, security, subprocessors, assistance, breach, deletion/return, audit, transfers).
4. Subprocessor Register (provider, role, service, data, region, transfer mechanism, activation status, notice date).
5. Cookie and Local Storage Notice (actual browser storage inventory and consent mechanism).
6. Acceptable Use Policy.
7. Retention and Deletion Schedule.
8. Tenant / Property Data Subject Notice template for customers.
9. Electronic Signature Notice and Consent.
10. Payment Services / M-Pesa Disclosure.
11. Open-source and third-party notices, including font and map attribution.
12. Security Incident and Vulnerability Disclosure process.

## Legal and technical sources to give Kenyan counsel

- Kenya Data Protection Act, 2019: https://www.odpc.go.ke/dpa-act/
- Data Protection (General) Regulations, 2021: https://www.odpc.go.ke/
- ODPC registration regulations and guidance: https://www.odpc.go.ke/
- Estate Agents Act, Cap. 533: https://new.kenyalaw.org/
- National Payment System Act, 2011: https://new.kenyalaw.org/
- OpenStreetMap Tile Usage Policy: https://operations.osmfoundation.org/policies/tiles/
- Nominatim Usage Policy: https://operations.osmfoundation.org/policies/nominatim/
- Fontshare licence information: https://www.fontshare.com/

## Release gate

Legal pages remain **DRAFT / NOT APPROVED FOR PUBLICATION** until all of the following are complete:

- [ ] Operator legal identity and contact details confirmed.
- [ ] Provider inventory, regions, contracts and transfer safeguards verified.
- [ ] Analytics and cookie behaviour tested in a clean browser.
- [ ] Geocoding and map data flow remediated or explicitly approved by counsel.
- [ ] Font licence resolved and evidence stored.
- [ ] Retention, export, deletion and backup expiry tested.
- [ ] M-Pesa and estate-agency regulatory classifications reviewed by Kenyan counsel.
- [ ] DPA and customer/tenant notices reviewed by Kenyan privacy counsel.
- [ ] All legal claims cross-checked against the production build.
- [ ] User approval obtained before production deployment.
