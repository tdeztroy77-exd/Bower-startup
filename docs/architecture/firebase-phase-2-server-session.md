# Firebase Phase 2 — verified server session and middleware migration

**Branch:** `feat/firebase-server-session-phase-2`  
**Base:** `main` after Phase 1 checkpoint PR #14  
**Identity provider:** Firebase Authentication (`bower-87b84`)  
**Data platform:** Supabase (`kgxyhvzimgybgpuvbcry`)  
**Status:** in progress; route-policy extraction completed, Firebase Admin/session runtime pending SDK dependency gate.

## Objective

Establish one verified server identity boundary shared by Next.js middleware, Server Components, Server Actions and Route Handlers. Keep Supabase as the data platform and forward the verified Firebase ID token to Supabase so existing RLS and the canonical UUID identity bridge remain authoritative.

Phase 2 must not remove or bypass the current Supabase Auth flow until the Firebase path is fully verified end to end.

## What Phase 1 merged

PR #14 was squash-merged to `main` as commit `a8a41807c372f324132bd03262c3811a05b83adb`.

It includes:
- a repository architecture map;
- a Phase 1 execution record and explicit package-manager blocker;
- Firebase project issuer/audience and claim-envelope contracts;
- seven focused contract tests and a test command.

It does not include Firebase SDK dependencies, browser/Admin initialization, a Firebase session endpoint, or a production auth switch. The package-manager environment could not reach npm's registry to install pinned pnpm 10.34.6. The lockfile was intentionally left unchanged.

## Phase 2 architecture

### Trust boundaries

1. Browser Firebase Auth establishes the interactive identity and obtains a Firebase ID token.
2. A same-origin session endpoint accepts that token over HTTPS and verifies it cryptographically with Firebase Admin before issuing a Bower-managed HttpOnly cookie.
3. Server requests read the cookie and verify the Firebase ID token with Firebase Admin. Cookie presence and decoded JWT claims are never proof of identity.
4. The verified Firebase UID is resolved to the canonical Bower UUID through the private identity bridge.
5. A request-scoped Supabase client forwards the verified Firebase ID token using the Supabase client's `accessToken` option. It must not create a Supabase Auth session.
6. Supabase RLS, Storage policies and Realtime authorization remain the data authorization boundary.
7. Service-role access is reserved for narrow, trusted provisioning/linking operations and never substitutes for a caller-scoped client.

### Cookie contract

Production cookie: `__Host-bower_id_token`.

- HttpOnly
- Secure
- Path=/
- SameSite=Lax
- no Domain attribute
- Max-Age no longer than the verified ID token's remaining lifetime
- host-only cookie; use a distinct development-only cookie name on localhost if necessary

The session endpoint and sign-out endpoint must validate the exact configured Origin, reject missing/untrusted origins, accept only the intended content type, and return no-store responses. SameSite is defense in depth, not the only CSRF control.

The cookie contains the Firebase ID token, not a Firebase session cookie. Supabase must receive the Firebase ID token itself.

### Session lifecycle

- On Firebase sign-in and every `onIdTokenChanged` event, the browser sends the current ID token to the same-origin session endpoint.
- The endpoint verifies signature, project, expiry and revocation, requires `role: authenticated`, then sets the cookie.
- Server requests independently verify the cookie token with Firebase Admin, including revocation checking for protected operations.
- On sign-out, the browser signs out of Firebase and calls the same-origin sign-out endpoint, which clears the cookie with matching attributes.
- Missing, expired, revoked, wrong-project, malformed, unlinked or role-deficient tokens fail closed.
- Concurrent token refreshes should be coalesced to avoid request storms.

## Repository behavior that must be preserved

The current middleware in `lib/supabase/middleware.ts` does more than refresh sessions. It:
- redirects unauthenticated `/dashboard/**` requests to `/auth/login`, preserving a sanitized `next` path;
- returns 401 for protected `/api/**` routes;
- exempts selected external callbacks and opaque-token routes that authenticate independently;
- redirects authenticated users away from login/signup;
- gates dashboard access on verified email;
- checks `subscription_status` and redirects inactive users to billing, except billing pages themselves.

The subscription check is best-effort and only affects dashboard navigation. Do not silently change this behavior while replacing the identity provider.

External API exceptions include health and cron routes, Stripe webhooks, tenant portal token routes, invitation acceptance, document-signing routes, M-Pesa callbacks and C2B validation/confirmation. Each must retain its route-specific authentication. Do not widen these exceptions without a security review.

Other application dependencies:
- `lib/supabase/server.ts` is used by many Server Components, Server Actions and route handlers and currently creates a Supabase SSR cookie client.
- `lib/supabase/service.ts` is a separate service-role client and must remain server-only.
- `lib/company/auth.ts` expects canonical Bower UUIDs and enforces workspace membership/ownership.
- `app/api/invitations/accept/route.ts` currently creates/signs in Supabase Auth users and needs a dedicated Firebase invitation acceptance design; do not simply delete its existing flow.
- Public tenant portal, signing and payment-provider callbacks must not become dependent on a browser Firebase session.

## Phase 2 implementation sequence

### 2.1 — Route-policy extraction (completed on this branch)

- Extracted path classification into `lib/auth/route-policy.ts`.
- Kept the external API allowlist explicit and fail-closed for unknown API routes.
- Updated `lib/supabase/middleware.ts` to consume the pure policy helper without changing the existing auth provider yet.
- Added `tests/auth-route-policy.test.mjs` covering dashboard paths, login/signup, protected APIs, each external callback class and unknown API routes.
- Added `pnpm test:auth-route-policy`.

This is a behavior-preserving preparation step. It does not authenticate Firebase users and does not claim to complete the middleware migration.

### 2.2 — Firebase Admin verifier

Pending Firebase SDK installation:
- Add pinned `firebase` and `firebase-admin` dependencies using pnpm 10.34.6 and regenerate `pnpm-lock.yaml`.
- Implement server-only Admin initialization with a supported Vercel credential mechanism; do not commit credentials or invent service-account values.
- Verify Firebase ID tokens cryptographically, validate project/issuer/audience, expiry and revocation, then enforce `role: authenticated`.
- Test missing config, wrong project, invalid signature, expiry, revocation, missing role and initialization reuse.

### 2.3 — Session bootstrap and sign-out

- Implement `POST /api/auth/session` with strict Origin/content-type checks, token verification, canonical identity-link check, HttpOnly cookie issuance and no-store response.
- Implement `POST /api/auth/signout` with matching Origin checks and cookie clearing.
- Add browser token observer integration for sign-in and token rotation.
- Test cookie flags, expiry bounds, malformed requests, CSRF rejection, refresh concurrency and sign-out clearing.

### 2.4 — Request-scoped server client

- Implement one server-only session reader that verifies the cookie for each request and returns a typed verified Firebase identity.
- Resolve Firebase UID to canonical UUID; unlinked identities get no application data.
- Construct a request-scoped Supabase data client using the verified Firebase ID token via `accessToken`.
- Do not use the service-role client for ordinary user requests.
- Migrate one low-risk protected route first and prove RLS isolation before broad migration.

### 2.5 — Middleware migration

- Replace Supabase Auth session lookup only after the verifier and session lifecycle pass tests.
- Preserve dashboard redirect, sanitized `next`, protected API 401, email verification and subscription gate semantics.
- Ensure middleware never accepts cookie presence or decoded JWT claims as authenticated identity.
- Keep public callback and opaque-token exceptions explicit and tested.
- Ensure missing Firebase configuration fails closed for protected paths.

### 2.6 — Consumer migration and compatibility

- Migrate shared Server Components, Server Actions and Route Handlers through the shared server adapter.
- Keep `lib/supabase/service.ts` isolated.
- Design Firebase invitation acceptance and account linking separately; email equality alone must not link accounts.
- Preserve existing canonical UUIDs, user records, workspace memberships, ownership, payments, financial records and RLS.
- Keep old Supabase Auth flows available until all existing-user migration and rollback requirements are proven.

## Tests and exit criteria

Required before Phase 2 can be called complete:
- Admin verifier cryptographic and revocation tests;
- session endpoint and cookie lifecycle tests;
- Origin/CSRF rejection tests;
- canonical identity-link and unlinked-user denial tests;
- request-scoped Supabase token-forwarding tests;
- middleware behavior regression tests for every route class;
- cross-user and cross-company RLS denial tests;
- invitation and public callback regression tests;
- `pnpm install --frozen-lockfile`, `pnpm check:client`, `pnpm exec tsc --noEmit`, focused tests and `pnpm build`.

## Current limits

- Phase 2 work has started with route-policy extraction and tests.
- Firebase Admin verification, cookie endpoints, request-scoped Firebase Supabase client and actual middleware provider switch are not implemented yet.
- The pinned pnpm environment must be available to add Firebase SDKs and generate the lockfile. Do not hand-edit `pnpm-lock.yaml`.
- No live SQL migration, Supabase production setting, Firebase function, Vercel production deployment, or paid resource is authorized or performed by this phase checkpoint.
