# Firebase Phase 1 — foundation plan and execution record

**Target branch:** feat/firebase-auth-application-migration  
**Base:** main at 93d3e772d98be37ae25785514dda57890bd192bf  
**Provider:** Firebase Authentication  
**Data platform:** Supabase  
**Firebase project:** bower-87b84  
**Supabase project ref:** kgxyhvzimgybgpuvbcry

## Objective

Prepare a real, secure Firebase foundation for Bower without switching any existing authentication path prematurely. Phase 1 ends with working SDK initialization, server-only Admin initialization, explicit environment validation, identity contracts and automated tests. Phase 2 implements request/session verification and replaces middleware behavior.

## Fixed architecture decisions

1. Firebase owns interactive identity: sign-up, sign-in, sign-out, verification, password recovery and password changes.
2. Supabase remains the data platform: PostgreSQL, Data API, Storage, Realtime and RLS.
3. Every Firebase token sent to Supabase must contain role: authenticated. This is a database API role, not a Bower workspace role.
4. Firebase UID is a string. Bower's canonical identity remains the existing UUID referenced by application foreign keys.
5. Existing users are linked only after proving control of both identities. Matching email addresses alone are insufficient.
6. Firebase Admin credentials are server-only. No service-account JSON, private key or Admin credential may be committed or exposed through NEXT_PUBLIC variables.
7. Existing Supabase Auth clients and pages remain operational until the replacement is complete and validated.
8. No live database migration, production setting change, paid infrastructure or deployment is part of Phase 1.

## Work breakdown

### 1. Dependency and package-manager preparation

- Add compatible firebase client SDK and firebase-admin server SDK dependencies.
- Keep versions explicit and compatible with Node 22 and the repository's Next.js runtime.
- Regenerate pnpm-lock.yaml using pinned pnpm@10.34.6.
- Run frozen-lockfile installation to prove manifest and lockfile agree.
- Do not hand-edit the lockfile or commit a package manifest that breaks CI.

### 2. Browser Firebase initialization

Create a client-only singleton adapter that:
- validates public Firebase config;
- verifies configured project ID is exactly bower-87b84;
- reuses an existing Firebase app instance rather than initializing duplicates;
- exports Firebase Auth;
- does not initialize Firebase Admin or expose privileged credentials;
- does not change Supabase data-client wiring in this phase.

### 3. Server-only Firebase Admin initialization

Create a server-only adapter that:
- imports Firebase Admin only from server modules;
- initializes/reuses the Admin app safely across Next.js hot reloads and warm server instances;
- pins expected project ID to bower-87b84;
- supports the hosting environment's approved Application Default Credentials or explicit server-only service-account environment configuration;
- validates required credentials without logging secret values;
- never constructs a privileged client in a browser-importable module.

Do not invent or commit service-account secrets. The credential format must match the Vercel runtime configuration selected for Bower.

### 4. Identity and token contracts

Retain and refine lib/auth/firebase-contract.ts as the dependency-light shared boundary:
- fixed Firebase issuer and audience;
- required role: authenticated claim;
- Firebase UID and verified email fields;
- token issue/expiry metadata;
- explicit distinction between untrusted decoded claims and server-verified identity;
- typed public configuration and server configuration status.

A TypeScript interface alone is not proof of identity. Only Firebase Admin verification can produce a trusted server identity.

### 5. Environment contract

Keep public web config separate from Admin configuration:
- public: NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, NEXT_PUBLIC_FIREBASE_PROJECT_ID, NEXT_PUBLIC_FIREBASE_APP_ID, optional sender/storage fields;
- server: FIREBASE_PROJECT_ID and selected server credential mechanism;
- Supabase public URL/key remain available for data clients;
- SUPABASE_SERVICE_ROLE_KEY remains server-only and is not a substitute for Firebase Admin credentials.

Missing Firebase config must fail closed for Firebase-authenticated operations. Do not silently fall back to Supabase password authentication after migration.

### 6. Tests and validation

Add tests for:
- complete and incomplete public Firebase configuration;
- wrong Firebase project ID;
- missing Admin configuration;
- safe repeated initialization behavior where testable;
- required role/issuer/audience contract;
- absence of secrets from public config.

Run:
- frozen-lockfile dependency install;
- pnpm check:client;
- pnpm exec tsc --noEmit;
- focused Firebase contract/config tests;
- pnpm build.

Record actual command output. A successful Next build is not a substitute for TypeScript or auth behavior tests.

## Phase 1 exit criteria

Phase 1 is complete only when:
- Firebase SDK packages are in the manifest and pnpm lockfile;
- browser and server initialization modules are implemented and correctly separated;
- project/claim/config contracts are enforced;
- focused tests and repository checks pass;
- no existing auth flow has been switched or removed;
- no production database or hosting configuration has been mutated;
- architecture and environment documentation match implementation.

## Execution record — 2026-12-05

### Completed during this execution

- Re-opened and integrity-checked the uploaded repository ZIP (1,015 archive entries; 667 project files).
- Cross-checked the foundation branch and key auth/data files against GitHub main.
- Created docs/architecture/bower-system-architecture.md.
- Added fixed Firebase issuer and audience constants plus a post-verification claim-envelope guard in lib/auth/firebase-contract.ts. The guard requires the expected issuer, audience, non-empty UID, valid time claims and role: authenticated; its documentation explicitly states it does not verify JWT signatures and must only run after Firebase Admin verification.
- Added tests/firebase-contract.test.mjs and the test:firebase-contract package script.
- Ran the focused contract tests under Node v22.16.0: 7 tests passed, 0 failed.
- Confirmed package-manager contract is pnpm@10.34.6, Node 22 in CI and frozen-lockfile installation.
- Confirmed current auth boundary: browser Supabase SSR client, server Supabase SSR client, Supabase-driven middleware, Supabase Auth server actions, and a separate Firebase-token Supabase browser client not yet used by the application.
- Confirmed middleware also enforces dashboard redirects, API 401 responses, email verification and subscription status; these are Phase 2 migration requirements.
- Confirmed company authorization consumes canonical Bower UUIDs and service-role access is a separate privileged server boundary.
- Confirmed Neon database coexistence is a separate migration workstream and must not be mixed into Firebase Phase 1.

### Blocker — SDK dependency installation not yet executed

The available isolated repository runtime has Node v22.16.0 and Corepack 0.32.0, but does not have pnpm cached. Attempting to obtain pinned pnpm@10.34.6 failed because this runtime cannot reach registry.npmjs.org (EAI_AGAIN). No reusable free package-manager runner or existing Vercel sandbox is available in the connected project environment.

Therefore:
- Firebase SDK packages have not been added to package.json.
- pnpm-lock.yaml has not been changed.
- Firebase client/Admin initialization code has not been added, because imports without a matching lockfile/dependency install would break the frozen-lockfile CI contract.
- The focused Firebase contract suite passed (7/7). No TypeScript project check or production build is claimed because dependencies are not installed in this isolated runtime.
- No paid sandbox, production setting, database migration or deployment was created or changed.

This is a tooling/network constraint, not a Firebase/Supabase compatibility problem.

### Next executable action

Run dependency preparation in a package-manager-enabled environment with network access using pinned pnpm, then complete the Phase 1 SDK initialization and validation gates. Phase 2 route-policy preparation may proceed on a separate branch by explicit project direction, but do not implement the Firebase session runtime, switch middleware authentication, or remove legacy Supabase Auth until the Phase 1 SDK/dependency gates and Phase 2 security tests are satisfied.

## Continuation note — Phase 2 started by explicit project direction

After the Phase 1 foundation checkpoint was merged, work continued on the server-session/middleware track at the user's direction, while the Firebase SDK dependency gate remains open. This is a parallel continuation, not a claim that the Phase 1 SDK exit criteria were met. See `docs/architecture/firebase-phase-2-server-session.md` for the Phase 2 execution record and remaining gates.
