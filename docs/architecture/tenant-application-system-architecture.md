# Bower tenant and rental-application architecture

Status: engineering baseline for tenant identity, households and rental applications.
Scope: migrations 63–80, tenant identity APIs, application onboarding APIs, document/reference/screening/offer flows, and payment/reconciliation integrations that consume tenant contact data.

## 1. Architecture goals
- Keep people, tenancy relationships, properties, units, legal ownership and management authority as distinct concepts.
- Make personal and company workspaces first-class. A user has a personal workspace and may belong to multiple company workspaces.
- Enforce authorization at the data boundary, not only in the UI or route handler.
- Keep personal identity and evidence payloads encrypted in storage; never put keys or plaintext PII in logs, URLs, analytics or raw provider payloads.
- Make lifecycle transitions auditable and transactional.
- Preserve existing tenant, emergency-contact, payment and document history during schema evolution.
- Make migrations additive and ordered, with destructive cleanup only after verified backfill and consumer migration.

## System context and trust boundaries

```mermaid
flowchart LR
  U[Owner / Tenant / Manager] --> UI[Bower Web or Mobile UI]
  UI --> AUTH[Firebase-backed Bower Session]
  UI --> API[Next.js API Layer]
  AUTH --> API
  API --> AUTHZ[Workspace + Role + Property Scope Checks]
  AUTHZ --> RPC[Postgres Transactional Commands]
  AUTHZ --> DB[(Supabase Postgres + RLS)]
  RPC --> DB
  API --> CRYPTO[Server-only AES-GCM + HMAC]
  CRYPTO --> DB
  API --> STORAGE[Private Supabase Storage]
  API --> MPESA[M-Pesa Daraja]
  API --> SMS[SMS Provider]
  MPESA --> CALLBACK[Authenticated Callback Routes]
  CALLBACK --> RPC
  SMS --> DB
  DB --> AUDIT[Append-only Events + Access Audit]
```

## Core domain relationship

```mermaid
erDiagram
  USER ||--|| PERSONAL_WORKSPACE : receives
  USER ||--o{ WORKSPACE_MEMBERSHIP : joins
  COMPANY_WORKSPACE ||--o{ WORKSPACE_MEMBERSHIP : has
  COMPANY_WORKSPACE ||--o{ MANAGEMENT_ARRANGEMENT : contracts
  PROPERTY ||--o{ PROPERTY_OWNERSHIP : owned_by
  PROPERTY ||--o{ UNIT : contains
  PROPERTY ||--o{ MANAGEMENT_ARRANGEMENT : managed_under
  UNIT ||--o{ TENANCY : occupied_under
  TENANT_PERSON ||--o{ HOUSEHOLD_MEMBERSHIP : belongs_to
  HOUSEHOLD ||--o{ HOUSEHOLD_MEMBERSHIP : groups
  TENANCY ||--o{ TENANT_PERSON : includes
  PROPERTY ||--o{ RENTAL_APPLICATION : receives
  UNIT ||--o{ RENTAL_APPLICATION : requested_for
  RENTAL_APPLICATION ||--o{ APPLICATION_APPLICANT : has
  RENTAL_APPLICATION ||--o{ APPLICATION_DOCUMENT : collects
  RENTAL_APPLICATION ||--o{ APPLICATION_REFERENCE : requests
  RENTAL_APPLICATION ||--o{ APPLICATION_SCREENING : records
  RENTAL_APPLICATION ||--o{ APPLICATION_OFFER : issues
  RENTAL_APPLICATION ||--o{ APPLICATION_EVENT : audits
```

## Application state and command flow

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> submitted
  submitted --> in_review
  in_review --> information_required
  information_required --> in_review
  in_review --> screening
  screening --> in_review
  in_review --> offer_pending
  offer_pending --> offer_accepted
  offer_pending --> offer_declined
  offer_pending --> expired
  in_review --> rejected
  draft --> withdrawn
  submitted --> withdrawn
  offer_accepted --> converted
  offer_declined --> [*]
  expired --> [*]
  rejected --> [*]
  withdrawn --> [*]
  converted --> [*]
```

## Household identity protection

Households use the canonical `tenant_households` and `household_members` tables. Household labels and occupant-only member identity/contact fields are encrypted with table-and-column-specific AES-GCM contexts. A member linked to a tenant stores only the tenant foreign key; the API resolves and decrypts that tenant relation for display. The database trigger validates workspace ownership but never copies ciphertext between columns with different authenticated-data contexts. This avoids an authentication-tag mismatch and prevents stale duplicate tenant identity data.

All household reads and mutations go through authenticated server APIs. Browser components do not query household or tenant PII tables directly. A partial unique index permits at most one pending or approved primary leaseholder per household, while a separate unique index prevents one tenant being primary in multiple active households.

## 2. Domain model
### Identity and workspace
- auth.users is the authentication identity; Bower user/workspace records are authorization and product context.
- Every identity receives one personal workspace; a user may belong to multiple company workspaces.
- Company membership, role, capability and property/service scope are separate authorization inputs.
- A tenant person is not automatically a Bower login identity. Tenant identity data may exist without an account.

### Property, unit, ownership and management
- A property is a physical/legal asset; units are separate rentable spaces.
- A property may have multiple legal owners. Ownership shares must total exactly 100%.
- Management arrangements are contractual authority, not ownership. Multiple arrangements and management companies may apply to different property, unit or service scopes.
- A tenant/application command must resolve the property, unit and management arrangement together and verify actor workspace and service scope.

### Tenant identity and household
- tenants holds tenancy/workspace linkage and the minimum operational projection.
- tenant_private_details holds encrypted profile-only fields as a single authenticated payload.
- tenant_contacts, tenant_emergency_contacts, tenant_addresses and tenant_identifiers hold separately permissioned contact/address/identifier records.
- A household groups tenant people for a tenancy; household membership and primary leaseholder are explicit, constrained relationships.
- Existing emergency-contact values are copied into history before legacy columns are retired. Never delete or overwrite the source until copy and encryption checks pass.

### Rental application
- rental_applications is the aggregate root and state machine.
- application_applicants holds applicant roles and encrypted identity payloads with explicit consent.
- application_references and application_reference_tokens separate applicant consent, referee consent, response payload and one-time token hashes.
- application_screenings records method, consent, status and encrypted result/reviewer payload.
- application_documents stores metadata and private storage object references; file bytes live in a private Storage bucket.
- application_offers and response-token records hold versioned financial terms, expiry, acceptance/decline and reservation linkage.
- application_events is append-only audit history. State-changing operations go through SQL commands, not direct table updates.

## 3. Trust boundaries and data flow
- Browser/mobile authenticates with the Firebase-backed Bower session and calls same-origin APIs.
- Next.js Node routes verify session, validate body, authorize workspace/property/service scope, and encrypt/decrypt using stable AAD contexts.
- Authenticated Supabase client handles RLS-protected metadata and scoped command RPCs.
- Service-role client is server-only and used only after route authorization; every child-resource query must constrain both child ID and parent ID.
- Postgres constraints, RLS and narrowly scoped SECURITY DEFINER commands enforce integrity and transactional lifecycle.
- Private Storage objects are accessed through short-lived signed URLs and audited download commands.

Security rules: never expose service-role credentials or encryption keys to the browser. SECURITY DEFINER functions use fixed search_path, schema-qualified objects, explicit authorization and explicit EXECUTE grants. Public/anonymous execution is revoked. Private responses are no-store. Logs contain sanitized diagnostics only.

## 4. PII protection
- AES-256-GCM with a fresh 96-bit IV and 128-bit authentication tag; bind ciphertext to a stable column context (AAD).
- Encryption keys and HMAC blind-index keys are independent 32-byte secrets held only in server environment configuration.
- Email and phone use deterministic HMAC blind indexes only where equality lookup is required. Source values remain randomized ciphertext.
- Do not use ILIKE, substring, ordering or grouping against encrypted phone/email values. Normalize, compute all supported blind-index candidates, then query the sibling index.
- Raw M-Pesa callback/request bodies are not retained. Persist an allowlisted set of settlement facts and redact MSISDN/name fields.
- Free-text notes, maintenance descriptions, contractor contact details and SMS recipient/message/error content are also encrypted; treat these operational fields as PII, not harmless metadata.
- Every writer encrypts before insert/update; every trusted reader decrypts after authorization. Corrupt ciphertext must never be returned as plaintext.
- Key rotation keeps old key IDs registered until all ciphertext is re-encrypted and verified. Losing a key means losing the ability to decrypt its data.

## 5. API command pattern
1. Authenticate the Firebase-backed Bower session.
2. Validate method, content type, request size, strict allowlist, identifiers, enums and numeric/date bounds.
3. Resolve the resource through RLS and verify workspace, company, property, unit and management scope.
4. For sensitive child resources, verify both child ID and parent ID before any service-role action.
5. Encrypt sensitive payloads before writes; compute blind indexes with the separate HMAC key.
6. Perform state transitions through a single transactional SQL command.
7. Map expected SQL errors to 400/403/404/409; log a correlation ID and sanitized diagnostics only.
8. Return only fields needed by the caller, with no-store for private data.
9. Test unauthorized actor, wrong workspace, wrong parent ID, invalid input, duplicate/idempotent command, revoked consent and missing encryption configuration.

## 6. Application lifecycle
draft -> submitted -> in_review -> information_required / screening -> offer_pending -> offer_accepted / offer_declined / expired -> rejected / withdrawn -> converted.
- SQL guards enforce allowed transitions and terminal states.
- Offers are versioned; issuing a new offer supersedes the prior live offer.
- Unit reservation and offer acceptance are one transaction with concurrency protection.
- Consent withdrawal immediately blocks future reads and removes or cryptographically erases response payloads according to retention policy.
- Document review and download actions write audit records; tokenized public responses are one-time and expiry checked.

## 7. Payment and M-Pesa integration
- C2B validation uses tenant account reference or phone blind-index lookup; it must not query encrypted phone with ILIKE.
- C2B confirmation is IP/secret authenticated, idempotent by provider transaction ID, and stores only a redacted provider payload.
- Reconciliation decrypts authorized tenant candidates in memory or queries blind indexes; it never depends on plaintext PII in SQL.
- STK Push stores encrypted payer phone plus blind index. Provider raw responses/callbacks are redacted.
- Settlement is idempotent and verifies the settled amount against the invoice before marking it paid.
- Reconciliation decisions remain auditable and unmatched payments remain reviewable.

## 8. Migration dependency order and release gates
| Order | Migration | Gate |
|---|---|---|
| 63–69 | Tenant identity, household, integrity and permission model | Schema diff, FK/RLS/grant audit; preserve existing rows |
| 70 | Private details and service-only data access | Verify keys and every reader/writer first |
| Backfill | Tenant private fields, contact/address/identifier values, tenant phone/email/name and provider PII | Dry-run, envelope validation, blind-index completeness, no raw PII |
| 71 | Validate PII backfill only; retain legacy columns | All source/destination counts, envelopes, blind indexes and provider redaction pass |
| 72–79 | Application foundation, evidence, references, screenings, documents, offers and lifecycle | Apply in sequence; RLS, FK, RPC, Storage and lifecycle tests |
| 80 | Atomic profile command and name-free lease-expiry scan | Function grants and endpoint integration |
| 81 | Retire legacy private columns | Only after complete code/SQL consumer audit and repeated preflight pass |

Never treat 71 as column retirement. Apply 81 only after code and SQL consumers stop reading dropped fields. Never merge/deploy while the live schema or required secrets are missing.

## 9. Endpoint review checklist
- Authenticated routes use withAuth; public routes have a documented provider/token trust boundary.
- Mutations use same-origin protection and strict JSON/multipart size limits.
- Authorization is checked against the target resource and parent resource.
- Company members are constrained by property/unit/service scope.
- Service-role queries are narrowly scoped and never trust caller-supplied IDs alone.
- PII fields use encryptRow/decryptRow or the documented payload envelope.
- Searchable PII uses blind-index candidates, never plaintext operators.
- Provider payloads are redacted before persistence.
- Public token actions are one-time, expiring, generic on failure and rate-limited.
- Writes are transactional/idempotent; partial external-storage writes are compensated.
- Private responses are no-store; logs never include raw request bodies or PII.
- Tests cover auth, RLS, wrong-parent ID, consent withdrawal, concurrency and key-missing behavior.