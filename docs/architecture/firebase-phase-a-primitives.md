# Firebase Phase A — identity primitives

Status: initial dependency-free contracts committed; Firebase SDK installation and server verification are not yet implemented.

## Fixed project contract

- Firebase project ID: `bower-87b84`
- Supabase project ref: `kgxyhvzimgybgpuvbcry`
- Firebase ID token issuer: `https://securetoken.google.com/bower-87b84`
- Firebase ID token audience: `bower-87b84`
- Required Supabase database API role claim: `role: "authenticated"`
- Firebase UID is a string. Bower's canonical user identity remains a UUID.

## Added primitives

- `lib/auth/firebase-contract.ts` defines the shared token provider, verified identity contract, required role/project constants and public Firebase web-config validation.
- `lib/supabase/firebase-client.ts` creates a Supabase data client whose access token comes from a Firebase ID-token provider. Supabase Auth persistence and URL session detection are disabled for this client.
- The new client is isolated from the current cookie-based `@supabase/ssr` client. Existing app paths are not switched until the server identity adapter and all auth call sites are migrated together.

## Important security boundary

The browser token provider is only a transport mechanism. It does not authenticate a user to Bower by itself. Every server request must verify the Firebase ID token using Firebase Admin SDK before relying on identity or claims. Never authorize from a decoded JWT payload, client-provided UID, email or workspace role.

The server-side adapter must:
1. Extract the Firebase ID token from the selected request credential.
2. Verify signature, issuer, audience, expiry and revocation policy with Firebase Admin.
3. Require `role: "authenticated"`.
4. Resolve the verified Firebase UID to the canonical Bower UUID.
5. Create a request-scoped Supabase client that forwards the verified Firebase ID token to Postgres RLS.
6. Fail closed for missing, malformed, wrong-project, expired, revoked or unlinked identities.

## Dependency installation gate

The current GitHub editing integration does not provide a checked-out package-manager runtime. Do not edit `package.json` without regenerating `pnpm-lock.yaml` using the repository's pinned `pnpm@10.34.6`; CI uses frozen lockfile installation. The next runtime-enabled step must add compatible pinned `firebase` and `firebase-admin` dependencies, regenerate the lockfile, and run typecheck/build before merging.

No Firebase Admin credential format is prescribed here. Production credentials must be server-only, least-privileged and provisioned through the hosting environment's supported secret mechanism. Never commit service-account JSON or expose it through a `NEXT_PUBLIC_` variable.

## Not changed

- Existing Supabase Auth browser/server clients and middleware remain active.
- Login, signup, password recovery, email verification and callback flows remain unchanged.
- No Firebase functions were deployed.
- No database migration was applied.
- No user/session records, workspace permissions or production settings were changed.
