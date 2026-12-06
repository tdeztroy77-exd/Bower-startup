# Firebase Authentication + Supabase Identity Bridge

**Status:** Architecture decision / implementation gate  
**Date:** 2026-12-05  
**Scope:** Bower web, API, Storage, Realtime and future Capacitor/Electron clients

## Decision

Firebase Authentication is the external identity provider. Supabase remains Bower's only application database, Data API, Storage and Realtime platform. Supabase RLS remains the authorization boundary.

Do not replace the existing UUID user identifiers with Firebase UIDs. The current database has UUID foreign keys to `auth.users`, 124 public RLS policies (119 reference `auth.uid()`), and populated property, tenant, profile and company records. Firebase UIDs are strings and cannot be passed to `auth.uid()`, which casts the JWT subject to UUID.

Use a private identity mapping:

- `firebase_uid` (text, unique) identifies the Firebase principal.
- `user_id` (uuid, unique, FK to `auth.users.id`) remains Bower's canonical internal user ID.
- A mapping may only be created by a trusted server-side linking flow after verifying the Firebase ID token and proving control of the existing Bower account.
- Email equality alone is never sufficient to link accounts. Do not auto-link based only on matching email addresses.
- Existing Supabase Auth remains available during migration; no bulk user recreation or destructive conversion.

### Canonical UUID provisioning for Firebase-only users

Supabase Third-Party Auth validates Firebase JWTs for Data API, Storage and Realtime, but it does not by itself guarantee a corresponding row in `auth.users`. Bower's current schema has 48 public-table foreign keys referencing `auth.users(id)`, so a Firebase-only signup cannot simply invent a UUID and insert it into application tables.

Preserve the existing UUID/FK model with a trusted server-side provisioning step:

- For an existing Bower account, link the verified Firebase identity to its already-existing canonical `auth.users.id` only after the user proves control of both identities.
- For a genuinely new Firebase account, create a minimal non-login identity record through the Supabase Auth Admin API (service-role credential server-side only), then create the one-to-one Firebase UID mapping in the same controlled workflow.
- Firebase remains the sole sign-in, sign-out, verification and recovery provider. The Supabase identity record is only the canonical UUID/FK anchor; do not issue Supabase Auth sessions or use Supabase Auth password flows for it.
- Keep email confirmation semantics owned by Firebase. Never mark an identity verified merely to make provisioning or invitation acceptance work.
- Make provisioning idempotent and race-safe; reject duplicate Firebase UIDs, conflicting mappings, and ambiguous email matches. Do not directly insert into or mutate managed `auth.users` internals with SQL.
- Define deprovisioning and recovery separately. Deleting a Firebase account must not cascade-delete Bower business data; disable/revoke the identity and retain ownership/audit records according to Bower's retention rules.


## Database authorization compatibility

Introduce a non-exposed schema helper (proposed name: `private.current_bower_user_id()`) that returns the canonical UUID for the current request:

1. For an existing Supabase Auth JWT from the configured project issuer, return `auth.uid()`.
2. For a Firebase JWT, require the exact Firebase issuer and audience, read `auth.jwt()->>'sub'`, resolve it through the private Firebase mapping table under its own RLS policy, and return the mapped UUID.
3. Return NULL for missing, malformed, untrusted or unmapped identities.

The helper must be a `SECURITY INVOKER` SQL function with a fixed safe `search_path`, no dynamic SQL and no ability to expose mapping-table data. Grant authenticated users SELECT on the mapping table only, then enforce a table RLS policy that permits only the row whose Firebase UID equals the request JWT subject and whose issuer and audience exactly match the configured Firebase project. The helper also has narrowly scoped EXECUTE/SELECT grants for anon and service_role because legacy public SECURITY DEFINER functions have default-argument expressions that may call it before entering their bodies; anon has no matching mapping-table RLS policy and therefore cannot read mapping rows. Do not grant anon or authenticated INSERT, UPDATE or DELETE. Keep the private schema out of PostgREST exposed schemas. Service-role writes must occur only in trusted server-side account-linking code after verifying the Firebase ID token and proving control of the existing Bower account. Never use Firebase-controlled user metadata as authorization data.

Only after the helper is proven in an isolated test and policy inventory generated, replace the 119 public-schema `auth.uid()` policy references and 7 Storage policy references with the helper. The live inventory currently shows 124 public policies (119 affected) and 8 Storage policies (7 affected). Preserve each policy's existing command, role, permissive/restrictive mode and predicate logic. Do not mass-rewrite policies by text substitution without a reviewed diff. Test both legacy Supabase JWTs and mapped Firebase JWTs, including unmapped Firebase users and cross-user access.

## Cost guardrails

Supabase's current Free plan includes **50,000 monthly active third-party users**. Third-party Auth overage is priced at $0.00325 per MAU on Pro/Team after the included quota; this project must remain on Free unless the user explicitly approves a plan change. Track third-party MAU usage and do not enable paid upgrades, branches or add-ons. On Free, do not assume over-quota usage will be billed as a paid-plan overage; check current plan restrictions before launch.

Reference: https://supabase.com/docs/guides/platform/billing-on-supabase

## Firebase token requirements

- Supabase Third-Party Auth integration is already enabled for Firebase project `bower-87b84`.
- Firebase ID tokens must carry the exact custom claim `role: "authenticated"` for Supabase Data API, Storage and Realtime requests.
- Apply the claim to existing Firebase users as well as newly created users. If using an asynchronous onCreate function, force-refresh the token after signup.
- Validate issuer and audience in trusted server-side verification. Hosted Supabase validates configured third-party integration; Bower's server-side linking/session endpoints must still verify the expected Firebase project.
- The browser Supabase client may use the Firebase ID token through the Supabase JS `accessToken` option. That client must not be used for Supabase Auth sign-in/sign-out/recovery APIs; those belong to Firebase Auth.

## Next.js session architecture

The existing application uses `@supabase/ssr` cookies and calls `supabase.auth.getUser()` throughout middleware and server routes. A Firebase-token-backed Supabase client is not a drop-in replacement for those Supabase Auth session methods.

Before switching middleware or server clients:

1. Add Firebase client SDK initialization and Firebase-owned sign-in, sign-up, sign-out, email verification and password recovery flows behind a feature flag.
2. Add a server-only Firebase Admin verifier. Never put service-account credentials or Admin SDK access in the browser.
3. Choose and implement a secure server session strategy (Firebase session cookies or short-lived ID-token forwarding) with HttpOnly, Secure, SameSite cookie settings, CSRF/origin protections and explicit revocation/expiry behavior.
4. Make middleware verify Firebase sessions using a supported server runtime. Do not assume Firebase Admin verification is safe in Edge middleware; if the deployment runtime is Edge, use a compatible verification strategy or keep verification in Node route handlers and middleware as a routing hint only.
5. Centralize request identity resolution so API routes obtain the canonical Bower UUID and verified email from a validated identity context, not from untrusted request fields.
6. Keep service-role clients server-only and use them only for narrowly scoped administrative operations.

## Account linking and migration

- Inventory existing `auth.users`, profile rows and all UUID ownership references before linking.
- Build an explicit account-link flow: user authenticates to the existing account, proves control of the Firebase account, then a server-side transaction creates the one-to-one mapping.
- Reject a Firebase UID already mapped to another internal user and reject an internal user already linked to a different Firebase UID unless an explicit audited recovery procedure is followed.
- Handle duplicate emails, changed emails, disabled/deleted Firebase users and orphaned mappings explicitly.
- Do not trust email as a permanent key. Store normalized email as an audit/snapshot attribute only.
- Preserve all current UUID foreign keys, ownership, company membership, invitations, subscriptions and audit actor references.

## RLS and Storage policy migration draft

A guarded draft now exists at `supabase-setup/31-firebase-rls-policy-compat.sql`. It was generated from the live policy catalog and is pinned to the reviewed inventory fingerprints captured on 2026-12-05:

- Public schema: 124 total policies; 119 policies reference `auth.uid()`.
- Storage schema: 8 total policies; 7 policies reference `auth.uid()`.
- The migration rewrites only those 126 affected policies to use `private.current_bower_user_id()`.
- It preserves each policy's name, table, command, role list, permissive/restrictive mode, USING predicate and WITH CHECK predicate.
- Before changing anything, it checks counts and a fingerprint of the complete affected policy definitions. If the live inventory has drifted, it aborts.
- It then verifies that no `auth.uid()` remains in public/Storage policies and that all 126 affected policies reference the canonical identity helper.
- The public avatar-read policy is intentionally unchanged because it does not use `auth.uid()`.

The companion `supabase-setup/31-firebase-rls-policy-compat-tests.sql` performs catalog checks only. Both files remain unexecuted drafts. Runtime tests must still prove legacy Supabase JWT compatibility, Firebase self-access, cross-user denial, anonymous denial, Storage folder isolation, and service-role administrative behavior.

## Function authorization hardening

The function compatibility draft now binds explicit `p_user` arguments in `company_role` and `company_member_id` to the caller's canonical identity. Only a verified `service_role` request may query another user's membership/role. This prevents direct RPC callers from probing another user's company role or member ID by supplying an arbitrary UUID. `is_company_admin` and the two-argument `is_company_member` inherit the guard through `company_role`.

The draft also revokes direct `anon` and `authenticated` execution of the trigger-only `guard_team_member_self_update()` and `sync_landlord_channel()` functions while retaining the existing triggers. This addresses two of the current anonymous-executable SECURITY DEFINER findings. The remaining RPC functions need their own call-site and behavior review; do not bulk-revoke them because RLS policies depend on some of them.

## Invitation and email ownership

Bower's company invitation is an application workflow, not a Firebase feature. Keep the invitation record, hashed single-use token, expiry, revocation, company scope, role/permission checks and transactional acceptance in Supabase. After Firebase signup/sign-in, the invitee must prove control of the invited address and the invitation acceptance must run in one database transaction. Do not create users as already email-verified merely to make invitation acceptance convenient.

Firebase owns supported authentication emails (verification and password recovery). Bower operational emails (company invites, notifications, receipts and product messages) remain an application email-delivery concern. Existing Resend integration can remain while templates, sender domain, retries and delivery events are reviewed.

## Implementation sequence and gates

### Phase A — documentation and inventory (this change)
- Record the identity decision and compatibility model.
- Inventory all auth entry points, server clients, middleware, API guards, invitation flows, Storage and Realtime usage.
- No database or production auth changes.

### Phase B — isolated identity bridge
- Add private mapping table and helper as a reviewed migration.
- Test helper behavior with Supabase Auth, mapped Firebase, unmapped Firebase and invalid/missing JWT claims.
- Snapshot all 124 public policies and 8 Storage policies; compare the reviewed 119-public-policy and 7-Storage-policy rewrite.
- Inventory functions and triggers that call `auth.uid()`; current inspection found identity-dependent helpers including `can_access_property`, `company_member_id`, `company_role`, `company_unread_counts`, `ensure_subscription`, `guard_team_member_self_update`, `is_company_admin` and both `is_company_member` overloads.
- Validate Storage policies and Realtime authorization separately.
- Run Supabase security/performance advisors.

### Phase C — Firebase identity service
- Add Firebase SDK and server verification dependencies, pinned in lockfile.
- Implement account-linking endpoints and a centralized auth context.
- Implement Firebase role claim provisioning for existing and new users.
- Add integration tests without changing the default production auth path.

### Phase D — parallel/staged app migration
- Migrate sign-in, sign-up, verification, password reset and sign-out.
- Migrate middleware and API guards only after server session verification is proven.
- Migrate invitations and email templates.
- Test desktop and mobile webviews, deep links, refresh, expired tokens and revocation.

### Phase E — controlled cutover
- Canary with test accounts first.
- Verify RLS, Storage, Realtime, billing, M-Pesa callbacks, scheduled jobs and company membership.
- Keep a documented rollback path to existing Supabase Auth.
- Production cutover requires explicit approval and passing acceptance tests.

## Acceptance criteria

- Existing UUID user IDs and all owned data remain unchanged.
- One Firebase UID maps to at most one canonical Bower user and vice versa.
- A Firebase user cannot access data until explicitly linked.
- Existing Supabase Auth remains functional during migration.
- All 119 existing `auth.uid()` policy references have a reviewed compatibility replacement before Firebase-only traffic is enabled.
- No service-role key or Firebase Admin credential reaches browser bundles.
- Email verification and recovery are provider-owned and tested.
- Invitations remain scoped, single-use, expiring, revocable and transaction-safe.
- Storage and Realtime are tested independently from ordinary table RLS.
- No production cutover, destructive migration or deployment occurs without explicit approval.

## Current known implementation constraints

- `lib/supabase/client.ts` uses `createBrowserClient` from `@supabase/ssr`.
- `lib/supabase/server.ts` uses `createServerClient` and Next.js cookies.
- `lib/supabase/middleware.ts` relies on `supabase.auth.getUser()`, email confirmation fields and the subscription status RPC.
- Login, signup, password recovery and callback pages are Supabase Auth flows today.
- Company invitation acceptance currently creates/signs in Supabase Auth users and passes the resulting UUID to `accept_company_invitation`.
- Therefore, replacing only the Supabase client token source would break authentication semantics and is explicitly not an acceptable migration.

## References

- Supabase Firebase Auth: https://supabase.com/docs/guides/auth/third-party/firebase-auth
- Supabase third-party auth overview: https://supabase.com/docs/guides/auth/third-party/overview
- Supabase JWT guide: https://supabase.com/docs/guides/auth/jwts


## Security review update — 2026-12-05

The first SQL draft used `SECURITY DEFINER` for the identity resolver. That implementation is superseded: the revised draft uses `SECURITY INVOKER` and a narrowly scoped SELECT-only RLS policy on the private mapping table. The test script now switches to the `authenticated` role so the mapping-table RLS policy is exercised rather than bypassed by the migration owner.

The live database was inspected using read-only catalog queries. Confirmed current policy counts: public 124 total / 119 containing `auth.uid()`; Storage 8 total / 7 containing `auth.uid()`. A function inventory also identified existing functions that must be reviewed for compatibility before enabling Firebase-only traffic. No live schema changes were made.

The revised SQL and tests remain drafts. They have not been executed against a database, and static review is not a substitute for a local PostgreSQL/Supabase test run.


## Existing database-function compatibility — 2026-12-05

A read-only catalog inspection confirmed the following existing public functions depend on `auth.uid()` and must resolve Firebase subjects to the canonical Bower UUID:

- `can_access_property(uuid)`
- `company_member_id(uuid, uuid)`
- `company_role(uuid, uuid)`
- `company_unread_counts(uuid)`
- `ensure_subscription(uuid)`
- `guard_team_member_self_update()`
- `is_company_admin(uuid, uuid)`
- `is_company_member(uuid)` and `is_company_member(uuid, uuid)`

The new draft `supabase-setup/30-firebase-identity-function-compat.sql` preserves the existing UUID model, business predicates, overloads, and function return types while replacing actor resolution with `private.current_bower_user_id()`. The subscription function explicitly rejects authenticated callers whose resolved canonical identity differs from the requested user. The team-member update trigger explicitly rejects authenticated but unlinked identities.

The migration remains a draft and has not been executed. Before considering it validated, compare its definitions against the current catalog, test the exact function signatures and trigger behavior in a disposable local database, and verify the existing function ACLs and trigger attachment are preserved. RLS policy rewriting is a separate subsequent migration.
