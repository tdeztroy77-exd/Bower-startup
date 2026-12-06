# Bower system architecture map

**Reviewed against:** uploaded Bower-startup-main.zip and GitHub main  
**Foundation commit:** 93d3e772d98be37ae25785514dda57890bd192bf  
**Review date:** 2026-12-05

## 1. System overview

Bower is a Next.js App Router property-management application with a shared web application surface, Supabase-backed data access, external payment and messaging integrations, and Capacitor/Electron shells.

Request path:
- Browser, Capacitor iOS/Android and Electron reach the hosted Next.js application.
- Next.js middleware runs before most application routes.
- App Router pages/layouts render server and client components.
- Server actions and API route handlers perform server-side operations.
- Supabase provides PostgreSQL, Data API, Storage, Realtime and RLS.
- Stripe, M-Pesa/Daraja, email and SMS integrations are called from server-side feature modules and route handlers.
- Firebase is the selected future identity provider; it is not yet wired into the application authentication path.

## 2. Repository structure observed

The uploaded archive passed ZIP integrity verification and contains 667 repository files (1,015 archive entries).

| Area | Files | Responsibility |
|---|---:|---|
| app/ | 229 | Next.js pages, layouts, route handlers and metadata |
| components/ | 158 | UI and feature components |
| lib/ | 66 | Shared domain logic, data access, integrations and auth helpers |
| supabase-setup/ | 41 | Ordered SQL setup, feature and hardening scripts, Firebase bridge drafts |
| .github/workflows/ | 3 | CI, Android build and desktop release |
| android/, ios/, electron/ | Native shells | Mobile and desktop wrappers |

Important root files include middleware.ts, next.config.mjs, capacitor.config.ts, package.json, pnpm-lock.yaml, package-lock.json and vercel.json.

## 3. Runtime and presentation architecture

- Framework: Next.js App Router, Next.js 16.4.x.
- UI runtime: React 19.2.
- TypeScript is used across application code.
- Root middleware.ts delegates to lib/supabase/middleware.ts.
- Marketing pages live primarily under app/(marketing)/.
- Current auth pages live under app/(marketing)/auth/.
- Signed-in property-management workspace lives under app/dashboard/.
- Tenant token portal pages live under app/portal/[token]/.
- Public document-signing pages live under app/sign/[token]/.
- API endpoints are App Router route handlers under app/api/**/route.ts.

The middleware matcher runs broadly across application paths while excluding Next static/image assets and common static file extensions. Public callbacks and opaque-token routes have explicit exceptions and must not accidentally become dependent on ordinary browser sessions.

## 4. Current authentication architecture

### Browser client

lib/supabase/client.ts uses createBrowserClient from @supabase/ssr with Supabase-managed cookie/session behavior. It exports a module-level Supabase instance and a fallback client for missing configuration. The fallback also exposes legacy Auth methods.

lib/supabase/firebase-client.ts is a separate Firebase-token Supabase data-client primitive. It uses @supabase/supabase-js and the accessToken callback, with Supabase Auth persistence and URL-session detection disabled. It is not yet wired into the application.

### Server components and actions

lib/supabase/server.ts uses Next cookies() and createServerClient from @supabase/ssr. Existing call sites rely on supabase.auth.getUser() to validate Supabase sessions.

lib/actions.ts currently performs Supabase password sign-in, sign-up and sign-out. Auth pages also contain Supabase password recovery and PKCE callback behavior.

### Middleware

lib/supabase/middleware.ts currently:
- refreshes Supabase session cookies;
- calls supabase.auth.getUser();
- redirects unauthenticated dashboard requests to login;
- returns 401 for protected API requests;
- exempts selected external callbacks and token-protected routes;
- requires confirmed Supabase email for dashboard access;
- checks subscription status through the Supabase RPC.

These are application behaviors, not merely session-refresh details. The Firebase replacement must preserve them deliberately.

### Privileged data access

lib/supabase/service.ts creates a Supabase client with SUPABASE_SERVICE_ROLE_KEY. It bypasses RLS and is intended only for narrowly scoped trusted server work. It must remain server-only and must not replace caller-scoped Firebase-token clients.

### Company authorization

lib/company/auth.ts accepts a Supabase client and canonical Bower UUID, then loads company ownership and active team membership. Workspace roles and membership are application/database authorization—not Firebase custom claims.

## 5. Planned Firebase identity and Supabase data architecture

The existing Phase A contracts establish:
- Firebase project ID: bower-87b84.
- Supabase project ref: kgxyhvzimgybgpuvbcry.
- Firebase issuer: https://securetoken.google.com/bower-87b84.
- Firebase audience: bower-87b84.
- Firebase token custom claim: role: authenticated.
- Firebase UID remains a string; Bower's canonical user ID remains a UUID.

The server path must verify Firebase ID tokens using Firebase Admin, validate project/issuer/audience/expiry/revocation and required role, resolve the Firebase UID through the private identity mapping, and create a request-scoped Supabase data client that forwards the verified Firebase token. Decoded browser claims and client-supplied user IDs must never establish identity.

The existing private.firebase_identity_links migration drafts map Firebase UID to the existing canonical auth.users.id UUID. The map preserves existing foreign keys and RLS identity semantics. Account linking requires proof of control of the existing Bower account; email equality alone is insufficient.

## 6. Data and domain architecture

### Supabase

Supabase is the intended source of truth for Bower application data, RLS authorization, Storage and Realtime. SQL setup files cover core property operations and progressively added capabilities including payments, subscriptions, tenant portal, e-signatures, late fees, SMS reminders, company directory/chat and Firebase identity bridge drafts.

Company/property domain authorization is separate from identity:
- a user identity is shared across workspaces;
- personal and company workspaces are distinct contexts;
- ownership, management and company membership are separate concepts;
- permissions are enforced through database policies and domain authorization helpers.

### Current Neon coexistence

The repository still contains @neondatabase/serverless, lib/db/neon.ts and lib/db/migrate.ts. The current DB helper selects a Neon connection when DATABASE_URL or Postgres URL variables are present and documents a Supabase fallback. Several API domains have Neon-specific SQL paths.

This is a separate database-consolidation workstream. Do not remove Neon during Firebase Phase 1 or confuse Firebase authentication with database migration. Port Neon-only behavior before retiring Neon.

## 7. External integrations and operational surfaces

Observed feature domains include:
- Stripe billing and subscription lifecycle;
- M-Pesa/Daraja callbacks, STK push, paybill and reconciliation;
- Resend email delivery for Bower invitation messages;
- SMS reminders;
- document generation, e-signature and tenant portal flows;
- backup/export and encryption utilities;
- geocoding and property media;
- scheduled cron and maintenance routes.

Payment provider callbacks, cron endpoints, public tenant portal tokens, invitation tokens and document-signing tokens are not ordinary browser-session routes. Their route-specific trust models must be preserved during auth migration.

## 8. Mobile and desktop shells

- Capacitor config uses app ID africa.bower.app, app name Bower and a remote hosted application URL by default.
- Electron config uses app ID africa.bower.desktop; its main process is under electron/main.cjs.
- Shared web auth must not assume browser-only localStorage. Native shells and future native SDK use must be considered for token persistence, redirect origins and session bootstrap.

## 9. CI and package-manager contract

The repository pins pnpm@10.34.6. CI uses Node 22, pnpm install --frozen-lockfile, pnpm check:client, pnpm exec tsc --noEmit and pnpm build.

Both pnpm-lock.yaml and package-lock.json are present, but pnpm is the declared package manager and the CI lockfile contract. Any dependency change must update pnpm-lock.yaml with the exact pinned pnpm version. A hand-edited package manifest without a matching lockfile is not merge-ready.

## 10. Architecture risks

1. Middleware combines session refresh, route protection, email verification and subscription gating. Preserve each behavior explicitly.
2. Many route handlers and server actions create their own Supabase clients. Migrate the shared request identity boundary before mass-editing consumers.
3. A Firebase ID token is not the same as a Firebase session cookie. The token forwarded to Supabase must be the Firebase ID token.
4. Firebase role: authenticated is a Postgres API role claim only; never put Bower company roles or workspace permissions in it.
5. Service-role clients bypass RLS and must stay confined to trusted server workflows.
6. Existing auth.users UUID foreign keys and application records must survive the provider transition.
7. Public callbacks and opaque-token routes require route-specific security and must remain accessible without a Firebase browser session where designed.
8. Do not remove Supabase Auth records, old auth pages or old session code until the Firebase replacement is proven end to end.

## 11. Verification boundary

This map records repository code and configuration inspected in the uploaded ZIP and cross-checked against GitHub foundation files. It does not claim that all external service dashboards, deployed secrets, production routes or live database contents were re-verified during this architecture review. Those require separate read-only checks and explicit approval before production mutation.
