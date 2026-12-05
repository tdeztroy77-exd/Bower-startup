# Bower application authentication migration plan

Status: implementation audit completed; application migration not yet started.
Branch: `chore/platform-foundation-firebase-supabase`
Firebase project: `bower-87b84`
Supabase project: `kgxyhvzimgybgpuvbcry`

## Executive finding

The database identity bridge (migrations 29–31) is a draft, but the application still uses Supabase Auth as its sign-in provider. Firebase is not yet wired into the application package or auth flows. Replacing only the browser Supabase client with a Firebase-token client would leave server actions, server components, route handlers, middleware, password recovery and email verification using incompatible Supabase Auth sessions.

Do not deploy the database drafts or switch the application auth provider until the complete request/session path is implemented and tested.

## Current application audit

| Area | Current implementation | Required change |
|---|---|---|
| Dependencies | `@supabase/ssr`, `@supabase/supabase-js`; no Firebase client/Admin SDK dependency found in `package.json` | Add pinned Firebase SDK dependencies and update `pnpm-lock.yaml` in a real package-manager environment |
| Browser client | `lib/supabase/client.ts` uses `createBrowserClient` and Supabase-managed cookies | Use Firebase Auth for sign-in state; construct the Supabase data client with the Firebase ID-token `accessToken` callback |
| Server client | `lib/supabase/server.ts` reads Supabase Auth cookies | Add a server-only Firebase token verification/session adapter; create a per-request Supabase data client whose access token is the verified Firebase ID token |
| Middleware | `lib/supabase/middleware.ts` calls `supabase.auth.getUser()` and checks Supabase email confirmation | Replace this dependency only after selecting and testing a server-verifiable Firebase request credential; middleware must not trust decoded client claims |
| Login/signup | `lib/actions.ts` calls `signInWithPassword` and `signUp` | Move credential flows to Firebase Auth; force-refresh the ID token after role-claim provisioning |
| Password reset | Forgot/reset pages call Supabase Auth recovery/update APIs | Use Firebase password-reset and password-update flows; preserve generic responses to prevent account enumeration |
| Callback | `app/(marketing)/auth/callback/route.ts` exchanges Supabase PKCE codes | Replace with Firebase action-code handling for email verification and recovery; validate action codes with Firebase |
| Company invitations | Application-owned invitation records and token redemption already exist | Preserve this workflow; after Firebase authentication, bind the invite to the verified Firebase identity and canonical Bower UUID |
| API routes | Many routes call `createClient()` and assume `auth.getUser()` | Migrate shared server auth helper first, then route handlers; preserve route-specific service-role and external-callback protections |
| Company authorization | `lib/company/auth.ts` accepts a canonical UUID and relies on Supabase RLS | Keep canonical UUIDs; resolve Firebase UID to canonical UUID server-side and let RLS enforce row access |

## Required authentication contract

1. Firebase is the only interactive identity provider: registration, login, email verification, password reset, password changes, sign-out and provider linking are Firebase-owned.
2. Firebase ID tokens must contain `role: "authenticated"` before they are sent to Supabase Data API, Storage or Realtime. The Firebase role is a database API role, not a Bower workspace role.
3. The browser Supabase client uses `@supabase/supabase-js` with an `accessToken` callback that returns the current Firebase user's ID token or `null`. It must not call Supabase Auth sign-in, sign-up, password-reset or sign-out methods.
4. Server-side data access must use a verified Firebase ID token for the current request. Never trust a user ID, decoded JWT payload, email address or workspace role supplied by the browser.
5. Every Firebase identity resolves to one canonical Bower UUID through `private.firebase_identity_links`. Existing Supabase Auth users are linked only after proof of control of both identities. New canonical identity anchors are provisioned only by a trusted server-side Auth Admin workflow; never insert directly into managed `auth.users` tables.
6. Existing UUID foreign keys, ownership data, membership rows, financial records and RLS authorization predicates remain intact.
7. Firebase project issuer and audience must be checked. The token must have the `authenticated` role claim. Unknown or unlinked identities fail closed.
8. Workspace roles and permissions remain Bower database data and are never inferred from Firebase custom claims or user-editable profile metadata.

## Server session design gate

Before implementation, choose one coherent server credential strategy and test it end-to-end:

- The browser obtains a fresh Firebase ID token and sends it to same-origin server actions/API routes using a protected request header.
- Server handlers verify the token with Firebase Admin SDK, enforce issuer/project and revocation/expiry checks as appropriate, then create a request-scoped Supabase client using that verified ID token.
- Server-rendered pages and navigation must have a secure way to obtain a verified Firebase identity. Do not retain the current Supabase-cookie middleware checks as a temporary substitute.
- If an HttpOnly cookie is introduced, define how it is refreshed, rotated, cleared on sign-out, protected against CSRF, and kept synchronized with Firebase token revocation. A Firebase session cookie is not itself a Firebase ID token and must not be passed to Supabase as the access token.
- Keep Firebase Admin credentials server-only. Never expose service-role or Admin SDK credentials in browser bundles, Capacitor assets or Electron renderer code.

No server session implementation should be committed until the selected strategy is proven against Next.js server components, server actions, route handlers and the protected dashboard.

## Firebase role claim rollout

Supabase's current Firebase third-party-auth guide requires `role: "authenticated"` in Firebase ID tokens. The app must not assume that a newly created Firebase account has this claim immediately.

Before allowing Supabase requests:
- Provision the claim for existing Firebase users through a trusted Admin SDK process.
- Configure a supported Firebase identity hook/function for newly created users and sign-ins, or an equivalent trusted server-side provisioning path.
- Force-refresh the ID token after a claim is assigned.
- Fail closed when the claim is absent; do not fall back to anonymous Supabase access.

The Firebase/Supabase integration is already enabled in the Supabase Dashboard for `bower-87b84`. No Firebase Cloud Function has been deployed as part of this audit.

## Implementation phases

### Phase A — dependencies and identity primitives
- Pin Firebase client and Admin SDK versions and update the pnpm lockfile.
- Add isolated Firebase client initialization and server-only Admin initialization.
- Add typed Firebase token/identity interfaces and canonical UUID resolver.
- Add unit tests for missing config, missing role claim, wrong issuer/audience, expired token, revoked token, unlinked UID and conflicting identity mapping.
- Keep current auth flows active until the replacement is complete.

### Phase B — browser authentication
- Replace email/password login and signup with Firebase Auth.
- Implement email verification and password recovery/update with Firebase action codes.
- Handle role-claim refresh after signup/sign-in.
- Preserve safe `next` redirects and non-enumerating user-facing errors.
- Add sign-out and auth-state handling without calling Supabase Auth APIs.

### Phase C — server authentication and RLS
- Implement and test the server credential/session design gate above.
- Migrate `lib/supabase/server.ts`, middleware/proxy and shared API auth helpers.
- Migrate server actions and route handlers to verified Firebase identity + canonical UUID.
- Keep RLS as the authorization authority; test cross-user and cross-company denial.

### Phase D — account linking and workspace invitations
- Implement explicit existing-account linking with proof of both identities.
- Implement race-safe canonical UUID provisioning for new Firebase users through trusted Auth Admin APIs.
- Preserve invitation expiry, single-use redemption, revocation, audit trail and anti-enumeration.
- Ensure invitation acceptance binds to the authenticated Firebase identity and never trusts an email-only client assertion.

### Phase E — clients and release checks
- Verify browser, Capacitor Android/iOS and Electron sign-in, refresh, sign-out and deep links.
- Verify Supabase Storage and Realtime use Firebase ID tokens and canonical Bower authorization.
- Run typecheck, lint, unit/integration tests and web/mobile/desktop build checks.
- Only after disposable database tests pass, plan a separate reviewed production rollout.

## Security and compatibility tests

- Firebase ID token has correct issuer, audience, subject and `role: authenticated`.
- Missing, expired, revoked, wrong-project and malformed tokens are rejected.
- An unlinked Firebase UID receives no Bower data.
- A Firebase user cannot select another user's canonical UUID or call company helpers for another actor.
- Legacy Supabase sessions are not silently treated as Firebase sessions; the transition plan explicitly handles existing Bower users.
- Cross-user and cross-company reads/writes fail in Postgres RLS, Storage and Realtime.
- Invite acceptance is bound to the verified identity and is single-use under concurrency.
- Sign-out clears all Bower-managed session material; stale credentials cannot bypass server checks.
- Service-role/Admin credentials never enter browser, mobile or desktop renderer bundles.
- Existing M-Pesa callbacks, cron jobs, tenant portal tokens and signed-document routes retain their independent authentication contracts.

## Current status and limits

- This is an audit and implementation plan, not a completed Firebase application integration.
- No package dependencies or lockfile have been changed in this commit.
- No database migration has been executed or applied.
- No production settings, data, deployments, paid resources or Firebase functions have been changed.
- The current repository connection provides file-level GitHub edits but no checked-out package-manager runtime in this work session; therefore dependency installation, lockfile generation and full application tests remain outstanding.
