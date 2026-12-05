import "server-only"

import { cert, getApp, getApps, initializeApp } from "firebase-admin/app"
import { getAuth, type DecodedIdToken } from "firebase-admin/auth"
import { BOWER_FIREBASE_PROJECT_ID } from "@/lib/auth/firebase-contract"

const APP_NAME = "bower-admin-auth"

function getFirebaseAdminApp() {
  const existing = getApps().find((app) => app.name === APP_NAME)
  if (existing) return getApp(APP_NAME)

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  if (!raw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured")
  }

  let serviceAccount: {
    project_id?: string
    client_email?: string
    private_key?: string
  }

  try {
    serviceAccount = JSON.parse(raw)
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON")
  }

  if (serviceAccount.project_id !== BOWER_FIREBASE_PROJECT_ID) {
    throw new Error("Firebase Admin credentials belong to the wrong project")
  }
  if (!serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("Firebase Admin credentials are incomplete")
  }

  return initializeApp(
    {
      credential: cert({
        projectId: serviceAccount.project_id,
        clientEmail: serviceAccount.client_email,
        privateKey: serviceAccount.private_key.replace(/\\n/g, "\n"),
      }),
      projectId: BOWER_FIREBASE_PROJECT_ID,
    },
    APP_NAME,
  )
}

export function getFirebaseAdminAuth() {
  return getAuth(getFirebaseAdminApp())
}

export async function verifyFirebaseIdToken(
  idToken: string,
  checkRevoked = true,
): Promise<DecodedIdToken> {
  if (!idToken || idToken.length > 16_384) {
    throw new Error("Invalid Firebase ID token")
  }
  return getFirebaseAdminAuth().verifyIdToken(idToken, checkRevoked)
}

/**
 * Supabase requires the Firebase JWT role claim to be "authenticated".
 * Preserve all other custom claims when repairing a missing/wrong role.
 */
export async function ensureFirebaseAuthenticatedRole(uid: string) {
  const auth = getFirebaseAdminAuth()
  const user = await auth.getUser(uid)
  if (user.customClaims?.role === "authenticated") return false

  await auth.setCustomUserClaims(uid, {
    ...user.customClaims,
    role: "authenticated",
  })
  return true
}
