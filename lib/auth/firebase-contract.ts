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

const requiredPublicFirebaseKeys = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
] as const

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
  return requiredPublicFirebaseKeys.every((key) => {
    const value = process.env[key]
    return typeof value === "string" && value.length > 0
  })
}
