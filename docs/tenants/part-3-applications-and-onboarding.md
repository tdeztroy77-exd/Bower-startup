# Tenants Part 3 — Applications & Tenant Onboarding

## Purpose

Build an end-to-end rental application and onboarding workflow that turns prospective renters into tenant identities and, only after an accepted offer, a tenancy. Applications are not tenants and must never create rent, occupancy, or lease records merely because an application was submitted.

This part follows Parts 1–2 (tenant identity and households/occupants). It must reuse their identity model and preserve the separation between a person, an application, a tenancy, and a household.

## Product surfaces

- **Applications inbox**: dense, row-based register with search, filters, saved views, sorting, bulk-safe actions, and clear status/attention indicators. No card grid.
- **Application workspace**: contextual navigation and a compact applicant header; sections for overview, applicant details, property/unit, co-applicants, references, screening, documents, communications, offer, decision, and activity.
- **Pipeline**: Draft → Submitted → Review → Information required → Screening → Decision → Offer → Acceptance → Converted to tenancy. Terminal paths: Withdrawn, Rejected, Expired. Every transition is timestamped and attributed.
- **Applicant intake**: staff-created applications and a shareable/public intake route can use the same validated server workflow. Public intake must be rate-limited, spam-resistant, and must not expose portfolio or existing tenant data.
- **Onboarding handoff**: after offer acceptance, convert through one transactional, idempotent server operation. Link an existing tenant identity when confidently matched and explicitly selected; otherwise create a new identity. Do not silently merge people by name, email, or phone.

## Domain model

Keep these concepts separate:

1. `rental_applications`: workspace/property/unit, application reference, status, source, submitted/received timestamps, assigned reviewer, requested move-in date, decision and expiry metadata, conversion metadata, created/updated audit.
2. `application_applicants`: one or more people per application, applicant role (primary/co-applicant), identity link when deliberately matched, contact details and consent metadata. Multiple applicants remain distinct records even when they share a household.
3. `application_references`: referee details, relationship, contact channel, consent, request/response state, response timestamps and restricted notes.
4. `application_screenings`: screening type, provider/manual method, status, requested/completed timestamps, reviewer, result classification, restricted result payload reference and audit. Never place raw identity documents or sensitive screening content in list rows.
5. `application_documents`: private document metadata and storage references, uploader, category, review state, expiry, access audit. Reuse the existing private document/storage conventions.
6. `application_events`: append-only lifecycle and audit events; record actor, prior/new status, timestamp, reason and safe metadata.
7. `application_offers`: proposed property/unit, rent, deposit, fees, lease dates/term, expiry, version, sent/accepted/declined timestamps and actor. Offer revisions create versions; do not overwrite history.

Use existing companies, workspace ownership, property/unit relationships, role helpers, service scopes, Firebase identity resolver and encryption utilities. Do not invent a parallel workspace or auth system.

## Lifecycle and invariants

- Draft may be edited or deleted by an authorized workspace user; submitted applications are retained as auditable records.
- Submitted → Review; Review may request information or enter screening; screening completion leads to a recorded decision.
- Rejected, withdrawn and expired applications remain searchable and retain their history. They cannot be converted.
- An offer is versioned. Only the current, unexpired offer can be accepted.
- Acceptance is explicit and recorded against the offer version and applicant consent.
- Conversion is one database transaction: lock the application and target unit; verify accepted/unexpired offer, workspace/property scope and unit availability; create or link tenant identities; create the tenancy/lease record using the accepted offer terms; link co-applicants/household members as appropriate; update application conversion references; append event; commit.
- Conversion must be idempotent. Repeated requests return the existing conversion result and must never create duplicate tenants, leases, tenancies, household memberships, or occupancy.
- A unit that is occupied, inactive, under maintenance, already reserved by another active offer, or outside the actor's scope cannot be offered/converted.
- Never mark a unit occupied or create rent schedules from an application alone. Occupancy changes only through the tenancy activation workflow.
- Do not auto-link or merge applicant identities based only on matching names, email addresses, phone numbers, or national identifiers.
- Preserve rejected/withdrawn/expired applications and all screening, offer, and decision history.

## Permissions and privacy

- Resolve the actor through Bower's Firebase-to-Supabase identity bridge; do not introduce raw `auth.uid()` assumptions in new policy logic.
- Apply company role and property service-scope checks consistently to reads, writes, downloads, screening, offers, and conversion.
- Admins/managers with the relevant leasing scope can manage applications and make decisions/offers.
- Agents may process applications only within their assigned property/service scope and only for explicitly granted actions.
- Accountants receive only the minimum financial offer/accepted-conversion information needed for their finance scope; no screening or identity-document access by default.
- Viewers are read-only and only within their assigned scope; sensitive screening payloads and identity documents remain restricted.
- Personal-workspace landlords retain equivalent owner control over their own properties and applications.
- Applicant-facing endpoints expose only the current applicant's own application, required status, requested information, and their own offer/consent actions.
- Sensitive identity, address, reference, and screening data use existing server-side encryption and permission-checked APIs. Never return private payloads in broad list queries or log them.

## UI and interaction requirements

- Use Bower's existing dashboard visual language, compact typography, clear row hierarchy, and side navigation.
- Keep the inbox table/rows as the primary browsing experience; avoid card-heavy layouts, tabs used as data containers, fake loading skeletons, blur, or ghost placeholders.
- Show clear empty, error, permission-denied, and no-results states.
- Provide accessible labels, keyboard-operable controls, confirmation for irreversible decisions, and optimistic updates only where rollback is safe.
- Keep application activity and status history visible in chronological order.
- Add navigation destinations only when their pages and permissions exist; no dead links.

## Migration and integration plan

1. Audit current properties, units, company roles/scopes, tenant identity, private document storage, tenancy/lease tables, and occupancy triggers before designing foreign keys.
2. Add additive, idempotent application tables, indexes, constraints, append-only event protections, and RLS using the established Bower identity and scope helpers.
3. Add transactional RPC/server operation for offer acceptance and conversion, with row locks and idempotency key/unique conversion constraints.
4. Add authenticated APIs and applicant-facing endpoints; validate workspace and property ownership on the server.
5. Add inbox, application workspace, intake, screening, offer and conversion UI.
6. Add contract tests, migration assertions, permission matrix tests, conversion concurrency/idempotency tests, and regression tests for existing tenant, payment, portal, M-Pesa, document and signature flows.

No migration is applied to the live Bower database as part of branch implementation.

## Acceptance criteria

- Independent landlords can create, review, offer, accept and convert applications for their own properties.
- Company users can perform only the actions granted by their company role and property service scope.
- An application can contain multiple distinct applicants and can link an existing tenant identity only through an explicit, audited choice.
- Information requests, references, screening, decisions, offer revisions, acceptance, rejection, withdrawal and expiry are auditable.
- Rejected, withdrawn and expired applications remain available as history and cannot convert.
- Unit availability is checked when creating an offer and again during conversion under lock; stale availability cannot produce a duplicate or invalid tenancy.
- Conversion is transactional and idempotent under retries and concurrent requests.
- Conversion preserves applicant identity, household relationships, accepted offer terms and full application history.
- No application submission creates a tenant, tenancy, rent schedule, payment, or occupied-unit state prematurely.
- Private screening and identity data are encrypted, server-only where required, and inaccessible to unauthorized roles.
- Existing tenant identity, household, rent, M-Pesa, portal, documents, signatures and occupancy workflows continue to pass regression tests.
- TypeScript, production build, contract tests, migration tests and role-specific tests pass.
- All inbox/workspace/intake navigation paths render correctly with no dead ends or misleading controls.

## Explicitly out of scope for Part 3

- Full lease lifecycle and renewals (Part 4).
- Rent schedules, deposits accounting, arrears and payment allocation beyond the accepted offer handoff.
- Full tenant portal redesign.
- Third-party credit bureau or background-check integrations unless separately approved; Part 3 supports a secure manual/provider-neutral screening record.


Part 3 migration sequence currently prepared through `supabase-setup/76-application-reference-consent-withdrawal.sql`. Migrations 63–76 are still pending application to the live Supabase project; apply them only after isolated PostgreSQL/Supabase validation and explicit release approval.
