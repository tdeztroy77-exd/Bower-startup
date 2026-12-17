# Part 3 Architecture — Applications & Tenant Onboarding

Status: architecture baseline for implementation. This document is normative for Part 3.

## 1. Bounded contexts and record ownership

Part 3 introduces a leasing-intake bounded context. It integrates with, but does not collapse into, the existing property, unit, tenant-identity, household, document and tenancy-adjacent systems.

| Concept | Canonical record | Owns |
|---|---|---|
| Property | `properties` | Asset and workspace relationship |
| Unit | `property_units` | Lettable space and availability state |
| Applicant | `application_applicants` | A person or organisation applying |
| Application | `rental_applications` | The request to rent a particular property/unit |
| Reference | `application_references` | Referee and reference workflow |
| Screening | `application_screenings` | Screening task/result metadata |
| Document | `application_documents` + existing private storage | Application evidence and review state |
| Offer | `application_offers` | Versioned proposed commercial terms |
| Tenant identity | existing `tenants` | Long-lived person/organisation identity |
| Household | Parts 1–2 tenant identity/household model (deployment pending) | Occupants/co-tenants living together |
| Tenancy | Part 4 canonical tenancy model (minimum conversion foundation only) | Contractual right to occupy a unit |

An application is not a tenant. A co-applicant is not automatically a household member. An offer is not a lease. A tenant identity may exist before an application and may have multiple applications over time.

## 2. Relationship map

```mermaid
erDiagram
  properties ||--o{ property_units : contains
  properties ||--o{ rental_applications : receives
  property_units ||--o{ rental_applications : requested_for
  rental_applications ||--|{ application_applicants : includes
  rental_applications ||--o{ application_references : requests
  application_applicants ||--o{ application_references : supplies
  rental_applications ||--o{ application_screenings : screens
  application_applicants ||--o{ application_screenings : subject
  rental_applications ||--o{ application_documents : attaches
  application_applicants ||--o{ application_documents : provides
  rental_applications ||--o{ application_offers : receives
  rental_applications ||--o{ application_events : records
  tenants o|--o{ application_applicants : explicit_identity_link
  rental_applications o|--o| tenancies : converts_to
  tenancies ||--o{ tenancy_occupants : includes
  tenants ||--o{ tenancy_occupants : occupies
```

The tenancy entities in this diagram describe the Part 4 target. Live database inspection confirmed there is currently no `tenant_households` or canonical tenancy table in the deployed public schema. Part 3 introduces the minimum `tenancies` and `tenancy_occupants` conversion seam, linked to `tenant_households` and `household_members` from migrations 63–71. Tenancy writes remain server-only until the Part 4 activation workflow is implemented.

## 3. Application lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> submitted
  submitted --> in_review
  in_review --> information_required
  information_required --> in_review
  in_review --> screening
  screening --> in_review
  in_review --> rejected
  screening --> rejected
  in_review --> offer_pending
  screening --> offer_pending
  offer_pending --> offer_accepted
  offer_pending --> offer_declined
  offer_pending --> expired
  offer_accepted --> converted
  draft --> withdrawn
  submitted --> withdrawn
  in_review --> withdrawn
  information_required --> withdrawn
  screening --> withdrawn
  offer_declined --> [*]
  rejected --> [*]
  withdrawn --> [*]
  expired --> [*]
  converted --> [*]
```

Rules:
- Status changes are server-side commands, never arbitrary client updates.
- Every transition appends an immutable event with actor, time, previous state, next state and reason.
- Only an authorized reviewer can request information, start/complete screening, reject or issue an offer.
- Applicant-facing actions are limited to submission, requested-information response, consent and acceptance/decline of their own current offer.
- Rejected, withdrawn, declined and expired applications remain retained and cannot convert.
- A new offer revision supersedes the prior revision; only the current unexpired revision may be accepted.

## 4. Data model and tenant/workspace boundaries

All application-owned tables carry immutable `user_id` and nullable `company_id` workspace ownership consistent with the selected property. Child rows also carry `application_id`; where they reference an applicant, they carry `applicant_id`. Composite foreign keys or equivalent trigger guards must ensure child workspace/application consistency.

### rental_applications
- id, user_id, company_id, property_id, nullable unit_id
- application_reference (unique within workspace)
- status, source, received_at, submitted_at
- assigned_reviewer_id, requested_move_in_date
- decision, decision_reason_code, decided_by, decided_at
- expires_at, converted_at, converted_tenancy_id
- idempotency/conversion key, created_at, updated_at

### application_applicants
- id, application_id, user_id, company_id
- applicant_role (primary, co_applicant, guarantor where applicable)
- applicant_kind (individual, organisation)
- encrypted identity/contact payload reference; minimal non-sensitive display label only where policy allows
- explicit tenant_id link nullable; linked_by, linked_at, link_method
- consent_version, consented_at, submitted_at
- unique primary applicant per application

### application_references
- id, application_id, applicant_id, relationship
- encrypted referee contact payload; consent status
- request status, requested_at, responded_at, restricted response payload reference

### application_screenings
- id, application_id, applicant_id, screening_type, method
- status, requested_by/at, completed_by/at
- result_classification, restricted encrypted payload reference
- applicant consent reference and audit metadata

### application_documents
- id, application_id, applicant_id nullable
- existing private storage object key, category, original filename metadata
- uploaded_by/at, review_state, reviewed_by/at, expires_at
- never store public URLs or document bytes in application rows

### application_offers
- id, application_id, version, status
- property_id, unit_id, rent_amount, deposit_amount, fees, currency
- lease_start_date, lease_end_date or term
- issued_by/at, expires_at, applicant_accepted_at, applicant_declined_at
- accepted consent/version and supersedes_offer_id
- unique (application_id, version); one current offer enforced transactionally

### application_events
- id, application_id, actor identity/type, event_type
- from_status, to_status, reason_code, safe metadata, created_at
- append-only; no update/delete from application clients

## 5. Unit availability and reservation model

Do not overload `property_units.status` with an application pipeline state. Unit status continues to describe operational availability/occupancy (vacant, occupied, maintenance, inactive). Application reservations are a separate concept.

A unit can have many historical applications, but at most one live reservation/accepted offer at a time. Implement a dedicated reservation/hold record or an equivalent locked invariant with:
- unit_id, application_id, offer_id, hold_status, starts_at, expires_at
- unique active hold per unit (partial unique index or equivalent transactional enforcement)
- explicit release on decline, expiry, withdrawal or rejection
- automatic expiry evaluated on server/database time, not browser clock

An offer can be drafted against a vacant unit, but issuance must re-check the unit and active holds. Acceptance and conversion must re-check again under row lock. A reservation does not mark the unit occupied. Only the Part 4 tenancy activation flow changes occupancy.

## 6. Conversion boundary

Conversion is a single database transaction or one tightly controlled server operation backed by a transactional database function. It must:
1. Lock the application, current offer, target property/unit and active reservation.
2. Return the prior result if the same application has already converted (idempotent retry).
3. Verify current status, offer version, expiry, applicant acceptance, property/workspace ownership, leasing scope and unit availability.
4. Require an explicit operator choice to link each applicant to an existing tenant identity or create a new identity. Never infer a merge from matching contact/name/ID.
5. Create or link the primary tenant identity and persist its encrypted `tenant_private_details` payload using the Part 1–2 contract. This happens only at conversion, not during application intake or offer acceptance.
6. Require an explicit household choice. For a new household, create it with no primary tenant, add the approved primary-leaseholder `household_members` row, then set `tenant_households.primary_tenant_id`. Validate the household property, company and primary tenant before proceeding.
7. Create the `pending_activation` tenancy from the accepted offer terms and link approved occupants through `tenancy_occupants.household_member_id`. Occupant-only household members remain without a `tenants` row.
8. Record the applicant-to-tenant link, converted tenancy ID, event and conversion timestamp; release the hold into a converted state.
9. Commit all changes together.

Migration 68's household workspace triggers require `private.current_bower_user_id()` to resolve the signed-in Bower actor. The conversion transaction must therefore execute through an authenticated, permission-checked server/RPC boundary under the Firebase-backed user context; a bare service-role batch insert cannot create household rows. Encryption is prepared server-side, and all identity, household, tenancy, occupant and event writes must roll back together.

If any step fails, no partial tenant/household/tenancy/occupancy data is left behind. A repeated request returns the same conversion result.

## 7. Authorization matrix

Authorization is evaluated against both company membership role and property management arrangement service scope. A role label alone is insufficient.

| Action | Personal owner | Company admin/manager | Agent | Accountant | Viewer |
|---|---|---|---|---|---|
| View application | Own property | leasing scope | assigned leasing scope | no by default | scoped read |
| Create/edit draft | Own property | leasing scope | assigned leasing scope | no | no |
| Request information | Own property | leasing scope | assigned leasing scope | no | no |
| View applicant private details | Own property | leasing scope + private-data policy | only explicitly granted | no | no |
| Review screening/docs | Own property | leasing scope + screening permission | explicit screening permission | no | no |
| Issue/revise offer | Own property | leasing scope | explicit offer permission | no | no |
| Decide/reject | Own property | leasing scope | only if delegated | no | no |
| Accept own offer | applicant only | not as staff action | not as staff action | no | no |
| Convert | Own property | leasing scope | explicit conversion permission | no | no |
| View accepted financial terms | Own property | leasing scope | explicit financial permission | finance scope, minimum fields | no direct table access; redacted projection only |

The actual Bower role and service-scope helper functions must be discovered from migrations and reused. Do not guess helper names or bypass RLS with broad authenticated grants. Server service-role access must be preceded by the same explicit authorization checks.

## 8. API command/query surface

Queries:
- GET /api/applications — implemented paginated inbox; safe application metadata only, with RLS scope applied server-side.
- GET /api/applications/:id — implemented safe application workspace summary under RLS.
- GET /api/applications/:id/events — implemented paginated safe audit timeline, chronological and append-only.
- GET /api/applications/:id/applicants — implemented applicant register metadata only; encrypted identity payload is never selected or returned.
- GET /api/applications/:id/documents — metadata only; download via short-lived authorized route.
- Applicant self-service endpoints return only the caller's own application.

Commands:
- POST /api/applications — implemented draft creation through `public.create_rental_application_draft`; the command derives the actor from the Firebase-backed Bower identity bridge, validates property leasing scope and reviewer assignment, and appends the creation event in the same transaction.
- PATCH /api/applications/:id — edit draft only.
- POST /api/applications/:id/submit
- POST /api/applications/:id/request-information
- POST /api/applications/:id/start-screening
- POST /api/applications/:id/complete-screening
- POST /api/applications/:id/decision
- POST /api/applications/:id/offers — issue a new version.
- POST /api/applications/:id/offers/:offerId/respond — applicant acceptance/decline.
- POST /api/applications/:id/convert — explicit authorized conversion with idempotency key.

Never expose a generic PATCH status field. Every command validates the allowed transition and appends an event.

## 9. User experience architecture

### Navigation
- Applications inbox
- Applicant intake (staff entry / shareable intake link)
- Screening & references
- Offers (only if useful as a cross-application queue)
- Application workspace contextual sections

### Inbox
Row-first register with applicant, property/unit, received date, requested move-in, current stage, assigned reviewer, outstanding action and last activity. Filters include stage, property, unit, reviewer, received range and attention-needed. Bulk operations are limited to safe assignment/export; never bulk reject or convert.

### Workspace
Overview; Applicants; Property & unit; References; Screening; Documents; Communications; Offer & decision; Activity. Private fields are loaded only on the authorized detail screen and never in inbox list payloads. Offer and tenancy financial columns require `view_financial_terms`; company accountants receive that read scope only when their property arrangement includes `rent_collection` or `accounting`, while other delegated access requires an explicit grant. Broad application visibility does not grant direct access to those columns.

### Applicant intake
Progressive form, save/resume using secure token, clear privacy/consent language, per-applicant sections, references and document upload. No portfolio enumeration, tenant directory search, or public UUID-based access. Public tokens are high entropy, hashed at rest, revocable and rate-limited. CAPTCHA/bot protection can be added behind provider-neutral integration.

### Visual language
Use existing Bower dashboard shell, dense rows, clear table hierarchy, compact side navigation and inline detail sections. No generic card grid, decorative skeleton/blur, or fake metrics. Empty states must explain the next real action.

## 10. Implementation sequence and gates

A. Schema discovery: completed against the live Bower database. See `part-3-live-database-compatibility.md`. The live schema has no tenant-household or tenancy aggregate yet; the Part 1–2 database rollout remains a prerequisite for conversion implementation.

B. Database foundation: additive schema authored in `supabase-setup/72-applications-onboarding-foundation.sql`, sequenced after Parts 1–2 migrations 63–71. It adds scoped RLS, encrypted payload columns, private evidence bucket, append-only events, server-only lifecycle commands, reservation locks, tenancy/household-member links and the authenticated draft-creation RPC. Static contract tests are wired into CI. SQL syntax/runtime validation on an isolated database is still required; no live migration has been applied.

C. Server domain layer: `GET/POST /api/applications`, `GET /api/applications/:id`, `GET /api/applications/:id/events`, `GET/POST /api/applications/:id/applicants` are implemented. Applicant intake uses strict individual/organisation field allowlists, explicit consent version, Node-only AES-256-GCM encryption with stable AAD (`application_applicants.identity_payload`), and a draft-only authenticated SQL command. The RPC rejects plaintext-shaped payloads even when called directly, locks the parent application, checks leasing scope, and appends a PII-free event. Missing encryption keys fail closed; no applicant data is written. Email/phone blind indexes are intentionally deferred until canonical normalisation rules are established. Remaining work: authorized detail and event queries, lifecycle commands, idempotency and applicant token service.

D. Read APIs and UI: inbox, workspace, intake and detail sections.

E. Screening/references/documents: consent, privacy, access logs and secure storage.

F. Offers/reservations/conversion: transaction, row locks, idempotency and rollback tests.

G. Acceptance: role matrix, cross-workspace denial, concurrency, expiry, duplicate conversion, no premature occupancy, regression tests for Parts 1–2, tenant portal, rent, M-Pesa, documents and signatures; TypeScript/build; actual browser review.

## 11. Non-negotiable acceptance tests

- Application never appears as tenant before explicit conversion.
- Submission never changes unit occupancy or creates rent/payment records.
- A second active hold for the same unit is rejected under concurrency.
- Expired or superseded offer cannot be accepted or converted.
- Rejected/withdrawn/declined/expired application cannot convert.
- Two concurrent conversion requests produce one tenancy and one result.
- Conversion rollback leaves no orphan tenant, household member, tenancy or event.
- Cross-workspace property/unit/applicant/document references are rejected.
- Each company role is tested against each command and private data path.
- Applicant token cannot enumerate or access another applicant's application.
- Screening and identity payloads never appear in inbox/list responses or logs.
- Existing tenant, household, occupancy, payments, M-Pesa, portal, documents and e-signatures regression tests remain green.


## Document upload security boundary

The application document bucket is private and capped at 10 MB with a narrow MIME allowlist. Direct authenticated uploads are intentionally disabled: the document-upload API must verify the caller's current `view_private_data` permission, validate file signatures rather than trusting the supplied MIME type, generate an opaque application-scoped object path, and write through the service role. A current-actor permission-check RPC is available to the Node route. Downloads remain permission-checked and should be short-lived.


## References, screening and supporting documents

Reference requests distinguish the applicant's consent to contact a referee from the referee's own consent to provide a response. Contact and response payloads are encrypted. Response links use high-entropy bearer tokens whose SHA-256 hashes are held in a service-role-only table, with expiry, revocation, one-use state and bounded attempt counters.

Screening records require a recorded consent version and timestamp. Screening results and reviewer notes are encrypted; only users with the screening permission can read them. The schema supports manual, provider and document-review methods without assuming a third-party screening provider is configured.

Application documents use an opaque object path of `application_id/document_id`, encrypted original filenames, SHA-256 digests, a strict MIME/category allowlist and the existing 10 MB private bucket limit. Direct authenticated uploads remain disabled; the Node route must validate file signatures and permission before writing with the service role.


Migration 73 completes the evidence boundary: applicant and referee consent withdrawals are recorded independently; encrypted payload sizes are bounded; and the private storage bucket and document table share one supported MIME allowlist (PDF, JPEG, PNG and WebP). The unused tenant identifier blind-index index is removed until canonical normalization is designed.


## Reference, screening and document APIs

- `GET/POST /api/applications/:id/references`: authorized reference register and applicant-consent-backed request creation.
- `POST /api/applications/:id/references/:referenceId/withdraw`: records applicant/referee consent withdrawal and revokes unused response tokens. The raw response token is returned once in the URL fragment of a canonical Bower link; it is never sent in the page request, removed from the address bar on load, and only its SHA-256 hash is stored.
- `POST /api/public/application-references/respond`: same-origin public response endpoint. It accepts a single-use token, records the referee's consent decision and encrypts the response before persistence.
- `GET/POST /api/applications/:id/screenings` and `PATCH /api/applications/:id/screenings/:screeningId`: consent-aware screening creation and encrypted outcomes/notes.
- `GET/POST /api/applications/:id/documents`: private document register and server-side upload. File signatures, extensions, size, category and MIME are checked; the filename is encrypted.
- `GET /api/applications/:id/documents/:documentId/download`: checks access, records an audit event and issues a 60-second signed download URL.
- `PATCH /api/applications/:id/documents/:documentId/review`: scoped accept/reject command with encrypted reviewer notes.

The application-documents bucket has no authenticated direct-read policy after migration 75. Storage reads flow through the permission-checked, audited server route. The upload and download paths use the service role only on the server.


## Consent timestamp integrity

Applicant consent to contact a referee and applicant consent to screening are explicit user actions, but the recorded timestamps are assigned by PostgreSQL at command execution. Clients cannot backdate consent or submit a fabricated timestamp. The consent version is retained alongside the database timestamp.


Operational security limits: document upload currently performs MIME/signature, extension, size and category validation, but no antivirus or content-disarm/reconstruction provider is integrated yet. New files remain in `pending` review status; this is not a malware scan. Add a scanning provider before treating uploaded files as trusted. Screening classifications are restricted to `review_screening` users; detailed screening payloads and reviewer notes are encrypted.

Migration 76 records reference consent withdrawal through a server command. Applicant withdrawal revokes unused bearer links; referee withdrawal suppresses the previously submitted response from normal API reads.

Consent withdrawal is an erasure boundary, not just a status change. Applicant withdrawal revokes unused links and clears encrypted contact and response payloads. Referee withdrawal clears the response payload. The reference row and append-only event metadata remain for operational audit.




## Consent withdrawal and revocation

Reference consent withdrawal is implemented in migration 76. Applicant withdrawal revokes unused response tokens and clears encrypted contact and response payloads; referee withdrawal clears the response payload. Migration 77 installs the nullable-column and erasure constraints before those commands run. Screening consent withdrawal is implemented separately in migration 78; pending or in-progress screening is cancelled, and withdrawn classifications are hidden from normal reads. These are permission-checked, audited staff commands, not public referee self-service.

## Application review, offers and reservations

Migration 79 adds database-enforced status transitions aligned with the application lifecycle module. Drafts can be submitted only after a primary applicant and recorded consent exist; review, information-required, screening, rejection and withdrawal decisions use allowlisted reason codes and append-only events.

Offer issuance requires `manage_offers`, encrypted offer terms and valid financial/date inputs. Issuing an offer moves the application to `offer_pending`, supersedes any prior unaccepted offer, creates a held unit reservation and stores only a SHA-256 hash of the one-time response token. Applicants receive the response token in a URL fragment; the public page removes it from browser history before loading details. Accept/decline responses are processed by service-role-only commands.

Unit reservations lock the unit row, require a vacant unit and a current offer, and are blocked by pending-activation or active tenancies. An accepted offer extends its reservation for 48 hours so the pending tenancy can be created and activated in Part 4. This does not itself mark the unit occupied or create rent schedules, payments, M-Pesa records or tenant portal credentials. Offer expiry is exposed as a service-only command. A bearer-protected Vercel Cron endpoint is staged at `/api/cron/expire-application-offers`; it requires `CRON_SECRET` and is not scheduled until deployment configuration is approved.
