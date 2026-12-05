/**
 * Shared contracts for the Firebase -> Supabase identity bridge.
 *
 * This module intentionally has no Firebase SDK dependency. It defines the
 * boundary used by browser and server adapters while the SDK installation and
 * lockfile are prepared in the repository's package-manager environment.
 *
 * IMPORTANT: these TypeScript shapes are not proof of identity. Server code
 * must verify Firebase ID tokens with Firebase Admin before trusting claims.
 */

export const BOWER_FIREBASE_PROJECT_ID = "bower-87b84" as const
export const BOWER_FIREBASE_TOKEN_ISSUER =
  `https://securetoken.google.com/${BOWER_FIREBASE_PROJECT_ID}` as const
export const BOWER_FIREBASE_TOKEN_AUDIENCE = BOWER_FIREBASE_PROJECT_ID
export const FIREBASE_AUTHENTICATED_ROLE = "authenticated" as const

export interface FirebaseIdTokenClaims {
  iss: string
  aud: string
  sub: string
  exp: number
  iat: number
  auth_time: number
  email?: string
  email_verified?: boolean
  role?: string
}

export interface VerifiedFirebaseIdentity {
  firebaseUid: string
  email: string | null
  emailVerified: boolean
  issuedAt: number
  expiresAt: number
  role: typeof FIREBASE_AUTHENTICATED_ROLE
}

export type FirebaseIdTokenProvider = () => Promise<string | null>

export interface FirebasePublicConfig {
  apiKey: string
  authDomain: string
  projectId: string
  appId: string
  messagingSenderId?: string
  storageBucket?: string
}

/**
 * Read the Firebase web config without importing or initializing the SDK.
 * Firebase web config is public by design; Admin credentials are not.
 */
export function getFirebasePublicConfig(): FirebasePublicConfig | null {
  const values = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  }

  if (
    !values.apiKey ||
    !values.authDomain ||
    !values.projectId ||
    !values.appId
  ) {
    return null
  }

  // Prevent accidentally pointing a deployment at a different Firebase
  // project while its Supabase third-party integration trusts bower-87b84.
  if (values.projectId !== BOWER_FIREBASE_PROJECT_ID) {
    throw new Error(
      `Firebase project mismatch: expected ${BOWER_FIREBASE_PROJECT_ID}`,
    )
  }

  return {
    apiKey: values.apiKey,
    authDomain: values.authDomain,
    projectId: values.projectId,
    appId: values.appId,
    ...(values.messagingSenderId
      ? { messagingSenderId: values.messagingSenderId }
      : {}),
    ...(values.storageBucket ? { storageBucket: values.storageBucket } : {}),
  }
}

export function isFirebasePublicConfigComplete(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  )
}

/**
 * Check the expected Firebase token envelope and required Supabase Postgres
 * role after Firebase Admin has cryptographically verified the ID token.
 *
 * This function does NOT verify a JWT signature and MUST NOT be used on
 * browser-decoded token payloads as an authentication or authorization check.
 */
export function hasExpectedFirebaseTokenClaims(
  claims: Partial<FirebaseIdTokenClaims>,
  nowSeconds = Math.floor(Date.now() / 1000),
): claims is FirebaseIdTokenClaims & {
  role: typeof FIREBASE_AUTHENTICATED_ROLE
} {
  return (
    claims.iss === BOWER_FIREBASE_TOKEN_ISSUER &&
    claims.aud === BOWER_FIREBASE_TOKEN_AUDIENCE &&
    typeof claims.sub === "string" &&
    claims.sub.length > 0 &&
    Number.isFinite(claims.exp) &&
    Number.isFinite(claims.iat) &&
    Number.isFinite(claims.auth_time) &&
    (claims.exp as number) > nowSeconds &&
    (claims.iat as number) <= nowSeconds + 60 &&
    claims.role === FIREBASE_AUTHENTICATED_ROLE
  )
}
