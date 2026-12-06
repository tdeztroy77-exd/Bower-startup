# Firebase Phase 2 — verified server session and middleware migration

> **Implementation status (2026-12-06):** The runtime described by this plan is implemented and merged to `main` in PR #16, including Firebase Admin verification, session/sign-out endpoints, Firebase-backed Supabase clients, Next.js Proxy auth, account linking, invitation flows, password management, and token revocation. PR #15 was squash-merged into `main` as `9938b147d3dc39e7e38bc4d6902a817c97093a06`. PR #16 was squash-merged into `main` as `041448face1f7501a1d2fc092ca600b0abcb1f0c`; the merged commit's CI run passed. The implementation sequence below is an execution record, not a list of pending code tasks. Supabase migrations 29, 30, 30c, 31 and 32 were applied on 2026-12-06 and their catalog/revocation checks passed. Firebase Web App configuration and the server-only Admin service-account credential remain outstanding.

**Implementation branch:** `feat/firebase-auth-runtime` (PR #16; merged).  
**Base:** `main`; PR #15 and PR #16 are both merged.  
**Identity provider:** Firebase Authentication (`bower-87b84`)  
**Data platform:** Supabase (`kgxyhvzimgybgpuvbcry`)  
**Status:** Firebase runtime and consumer migration are implemented on the feature branch. The earlier implementation CI run passed. Supabase identity/RLS migrations are applied and their database catalog/revocation checks passed. Production activation is blocked on Firebase configuration and end-to-end validation; the merged GitHub CI checks passed.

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
- `app/api/invitations/accept/route.ts` now requires a verified Firebase session and matches the signed-in Firebase email to the invitation. Firebase handles account creation/sign-in; Resend remains the transactional company-invitation email channel.
- Public tenant portal, signing and payment-provider callbacks must not become dependent on a browser Firebase session.

## Phase 2 implementation sequence

### 2.1 — Route-policy extraction (completed on this branch)

- Extracted path classification into `lib/auth/route-policy.ts`.
- Kept the external API allowlist explicit and fail-closed for unknown API routes.
- Updated `lib/supabase/middleware.ts` to consume the pure policy helper without changing the existing auth provider yet.
- Added `tests/auth-route-policy.test.mjs` covering dashboard paths, login/signup, protected APIs, each external callback class and unknown API routes.
- Added `pnpm test:auth-route-policy`.

This was the initial behavior-preserving preparation step in PR #15. PR #16 subsequently implements Firebase authentication and the middleware migration.

### 2.2 — Firebase Admin verifier (implemented in PR #16)

- Pinned `firebase` 13.4.0 and `firebase-admin` 14.5.1 with a regenerated pnpm lockfile.
- Added browser initialization in `lib/firebase/client.ts` and server-only Admin initialization in `lib/firebase/admin.ts`.
- Verify Firebase ID tokens cryptographically, check project/issuer/audience and revocation, require verified email, and enforce `role: authenticated`.
- Keep the service-account JSON server-only; no credentials are committed.

### 2.3 — Session bootstrap and sign-out (implemented in PR #16)

- Added `POST /api/auth/session` with exact-origin checks, token verification, claim refresh, canonical identity provisioning/linking, and no-store responses.
- Added `POST /api/auth/signout` with matching origin checks and cookie clearing.
- Added bounded HttpOnly Firebase ID-token cookies and browser `onIdTokenChanged` synchronization.
- Added refresh coalescing and a session-ready event for existing Supabase compatibility listeners.

### 2.4 — Request-scoped server client (implemented in PR #16)

- Added a server session reader that verifies the cookie and resolves Firebase UID to the canonical Bower UUID.
- Browser and server Supabase data clients forward verified Firebase ID tokens through `accessToken`.
- Kept the service-role client separate and server-only.
- Preserved a narrow legacy Supabase client only for proving ownership of existing accounts during migration.

### 2.5 — Middleware migration (implemented in PR #16)

- Replaced the old middleware entry point with Next.js 16 `proxy.ts` and Firebase-aware route enforcement.
- Preserved dashboard redirects, sanitized `next`, protected API 401 responses, email verification and subscription gates.
- Protected unknown API routes fail closed. Session bootstrap/sign-out and independent external callbacks are explicitly exempt because they authenticate at their own boundary.
- Invitation acceptance is no longer an exemption; it requires a verified Firebase session.
- Public routes skip unnecessary session lookups; protected routes verify the Firebase token and identity mapping.

### 2.6 — Consumer migration and compatibility (implemented in PR #16)

- Moved sign-in, sign-up, email verification, password reset, password change, and company invitation acceptance to Firebase.
- Added Firebase-aware sign-out controls and all-device refresh-token revocation.
- Added a database revocation cutoff so Firebase tokens issued before global sign-out fail user-scoped RLS checks after migration 32 is applied.
- Kept existing canonical UUIDs, user records, workspace membership and authorization boundaries.
- Existing Supabase Auth remains only for legacy account proof, the old PKCE callback, and legacy-session fallback. It is not the active sign-up/password-reset provider.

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

## Current activation gates

- Supabase migrations `firebase_identity_bridge_29`, `firebase_identity_function_compat_30`, `firebase_company_member_policy_helper_30c`, `firebase_rls_policy_compat_31` and `firebase_auth_provisioning_32` are applied. The corresponding catalog/revocation checks passed. The policy inventory remains 124 public and 8 Storage policies, with 119 public and 7 Storage policies using the canonical identity helper and no remaining `auth.uid()` references in those policies.
- Configure the Firebase public web settings and server-only `FIREBASE_SERVICE_ACCOUNT_JSON` in Vercel.
- `NEXT_PUBLIC_APP_URL` is set on the linked Vercel project `bower-startup-83` to the verified domain `https://v0-bower-startup.vercel.app` for production, preview and development.
- Add the deployed host to Firebase Auth authorized domains.
- Enable the Firebase Email/Password provider and configure Firebase email templates.
- Run end-to-end tests against the actual Supabase project for cross-user/cross-company RLS, Storage, Realtime, invitation acceptance, password reset, and all-device revocation.
- Do not disable legacy Supabase Auth until existing-account migration and rollback requirements are proven.

PR #16 is merged and its GitHub CI passed (frozen install, client-boundary check, four auth test suites, TypeScript and Next build). Vercel has `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID` and `FIREBASE_PROJECT_ID` configured on `bower-startup-83`. The Firebase Web App values (`NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_APP_ID`) and server-only `FIREBASE_SERVICE_ACCOUNT_JSON` are not configured yet. The automatic production deployment created by the merge was canceled before completion because those required Firebase credentials are missing; the previous production deployment remains active. Supabase migrations 29–32 plus helper 30c are applied as listed above.
