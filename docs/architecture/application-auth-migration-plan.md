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

## Selected server request credential design

Decision: use a short-lived Firebase **ID token** in a Bower-managed, HttpOnly cookie so the same verified identity is available to Next.js server components, server actions, route handlers and middleware-adjacent request logic. This is not a Firebase session cookie.

### Session lifecycle

1. The browser signs in with Firebase Auth and obtains the current ID token.
2. The browser sends that token over HTTPS to a same-origin session-bootstrap endpoint.
3. The endpoint verifies the token with Firebase Admin SDK, including revocation checking, and rejects wrong-project, expired, malformed or unlinked identities. It then sets a host-only, HttpOnly, Secure-in-production, SameSite=Lax cookie. The cookie lifetime must not exceed the verified token's remaining lifetime.
4. Firebase `onIdTokenChanged` refreshes the cookie through the same endpoint whenever Firebase rotates the ID token. The endpoint re-verifies every token; it never trusts client-decoded claims.
5. Server code reads the cookie, verifies it again with Firebase Admin SDK (including revocation checking for protected operations), requires `role: "authenticated"`, resolves the Firebase UID to the canonical Bower UUID, and creates a request-scoped Supabase client that forwards the verified Firebase ID token as its access token.
6. Sign-out first signs out of Firebase, then calls a same-origin endpoint that clears the Bower cookie using the exact same cookie attributes. Missing, expired, revoked or invalid credentials fail closed.

### Security requirements

- Prefer a `__Host-` cookie name in production: Secure, Path=/, no Domain attribute. Use a clearly development-only cookie name on localhost if Secure-cookie behavior prevents local testing.
- Mutating session-bootstrap and sign-out endpoints must validate the request Origin against the configured Bower origin, reject cross-origin requests, and accept only the intended content type. SameSite is defense in depth, not the only CSRF control.
- Keep Next.js Server Action origin/host protections enabled and configure any additional trusted origins explicitly; do not weaken them to make the migration work.
- Middleware may use cookie presence for coarse routing only. It must not treat cookie presence or decoded JWT claims as proof of authentication. Protected server data access must pass through the verified server adapter.
- Do not convert this ID token into a Firebase session cookie and then forward that cookie to Supabase. Supabase must receive the Firebase ID token itself.
- Never place Firebase Admin credentials, Supabase service-role keys or verified identity secrets in browser bundles, Capacitor assets or Electron renderer code.
- Workspace membership and permissions remain in Bower's database and RLS, never in client-supplied claims.

This design is selected for implementation, but is not yet implemented. It must be proven against Next.js server components, server actions, route handlers, token refresh, sign-out, revocation and the protected dashboard before legacy Supabase Auth flows are removed.

## Concrete server adapter contract

The implementation should expose one server-only auth boundary rather than letting route handlers verify Firebase tokens independently.

### Modules and responsibilities

- `lib/firebase/admin.ts`: initialize Firebase Admin once on the server from the deployment's supported service-account/ADC configuration. Validate `FIREBASE_PROJECT_ID=b​​ower-87b84` at startup. Never import this module from client components.
- `lib/auth/server-session.ts`: read the Bower ID-token cookie, verify it with Admin SDK revocation checking, validate issuer/audience/subject and the `authenticated` role claim, and return a typed verified identity. Treat missing mapping and invalid credentials as unauthenticated; do not expose raw verifier errors to clients.
- `lib/supabase/server.ts`: create a request-scoped Supabase client using the verified ID token as `accessToken`. Do not use a service-role key for ordinary user requests and do not persist a Supabase Auth session.
- `app/api/auth/session/route.ts`: accept only same-origin POST requests with a Firebase ID token, verify before setting the cookie, and return a generic result. Never accept a UID, email, role or canonical UUID as authority from the browser.
- `app/api/auth/signout/route.ts`: enforce same-origin POST and clear the same cookie attributes used by the session endpoint.
- Browser auth provider: observe Firebase `onIdTokenChanged`, refresh the server cookie after sign-in and token rotation, and clear it after Firebase sign-out. Avoid loops by coalescing concurrent refresh requests.

### Identity resolution and error behavior

- The verified Firebase `sub` is the Firebase UID; it is not the canonical Bower UUID.
- Resolve the UID through the private identity bridge using a request-scoped Supabase client carrying that verified token. The resolver must return the existing canonical UUID only for a linked identity.
- New-user provisioning and existing-account linking are separate trusted workflows. Do not auto-link accounts solely because email strings match.
- Until the identity link and required role claim exist, the user may authenticate with Firebase but receives no Bower application data.
- Keep service-role access limited to narrowly scoped server-side provisioning/linking operations. Those operations must prove identity, be idempotent and audit the mapping change.

### Cookie and request requirements

- Production cookie: `__Host-bower_id_token`, HttpOnly, Secure, Path=/, SameSite=Lax, no Domain; Max-Age cannot exceed the verified token's remaining lifetime. Use a separate non-`__Host-` development cookie only on localhost.
- Session and sign-out POST handlers validate exact configured Origin and reject missing/untrusted origins. Do not enable wildcard origins or disable Next.js Server Action origin checks.
- Apply no-store/private cache headers to session responses and any response containing user-specific data.
- Cookie presence is only a routing hint. Every protected server data operation verifies the token and relies on RLS for row/object authorization.

### Required implementation order

1. Add pinned `firebase` and `firebase-admin` dependencies with the repository's exact pnpm version; regenerate the lockfile in a real checkout.
2. Add Admin initialization and unit tests with mocked verifier boundaries.
3. Add the session endpoint and cookie lifecycle tests.
4. Add the verified server-session adapter and request-scoped Supabase client.
5. Migrate one low-risk protected route and prove RLS identity mapping before migrating shared server clients, middleware and all server actions.
6. Only then migrate login/signup/recovery UI and retire legacy Supabase Auth flows.

Do not add an insecure placeholder verifier, decode JWTs without signature verification, or mark the migration complete based on typechecking alone.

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
