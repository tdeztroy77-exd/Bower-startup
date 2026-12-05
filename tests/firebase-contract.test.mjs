import test from "node:test"
import assert from "node:assert/strict"
import {
  BOWER_FIREBASE_PROJECT_ID,
  BOWER_FIREBASE_TOKEN_AUDIENCE,
  BOWER_FIREBASE_TOKEN_ISSUER,
  FIREBASE_AUTHENTICATED_ROLE,
  getFirebasePublicConfig,
  hasExpectedFirebaseTokenClaims,
  isFirebasePublicConfigComplete,
} from "../lib/auth/firebase-contract.ts"

const publicKeys = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
  "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
  "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
]

function withFirebaseEnv(values, callback) {
  const previous = Object.fromEntries(publicKeys.map((key) => [key, process.env[key]]))
  for (const key of publicKeys) {
    if (values[key] === undefined) delete process.env[key]
    else process.env[key] = values[key]
  }
  try {
    return callback()
  } finally {
    for (const key of publicKeys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
}

function validClaims(overrides = {}) {
  return {
    iss: BOWER_FIREBASE_TOKEN_ISSUER,
    aud: BOWER_FIREBASE_TOKEN_AUDIENCE,
    sub: "firebase-user-123",
    exp: 2_000_000_000,
    iat: 1_999_999_000,
    auth_time: 1_999_998_000,
    role: FIREBASE_AUTHENTICATED_ROLE,
    ...overrides,
  }
}

test("Firebase project contract is pinned to Bower's configured project", () => {
  assert.equal(BOWER_FIREBASE_PROJECT_ID, "bower-87b84")
  assert.equal(BOWER_FIREBASE_TOKEN_ISSUER, "https://securetoken.google.com/bower-87b84")
  assert.equal(BOWER_FIREBASE_TOKEN_AUDIENCE, "bower-87b84")
})

test("accepts a valid expected Firebase token claim envelope", () => {
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims(), 1_999_999_500), true)
})

test("rejects a token from a different Firebase issuer or audience", () => {
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims({ iss: "https://attacker.invalid" }), 1_999_999_500), false)
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims({ aud: "another-project" }), 1_999_999_500), false)
})

test("rejects missing role, subject, invalid timestamps and expired tokens", () => {
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims({ role: "anon" }), 1_999_999_500), false)
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims({ sub: "" }), 1_999_999_500), false)
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims({ exp: 1_999_999_500 }), 1_999_999_500), false)
  assert.equal(hasExpectedFirebaseTokenClaims(validClaims({ iat: 2_000_000_000 }), 1_999_999_500), false)
})

test("incomplete public configuration is reported without exposing secrets", () => {
  withFirebaseEnv({}, () => {
    assert.equal(isFirebasePublicConfigComplete(), false)
    assert.equal(getFirebasePublicConfig(), null)
  })
})

test("complete public configuration is returned for the pinned Firebase project", () => {
  withFirebaseEnv({
    NEXT_PUBLIC_FIREBASE_API_KEY: "public-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "bower-87b84.firebaseapp.com",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "bower-87b84",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:253336003828:web:example",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "253336003828",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "bower-87b84.appspot.com",
  }, () => {
    assert.equal(isFirebasePublicConfigComplete(), true)
    const config = getFirebasePublicConfig()
    assert.equal(config?.projectId, "bower-87b84")
    assert.equal(config?.messagingSenderId, "253336003828")
    assert.equal("privateKey" in (config ?? {}), false)
  })
})

test("rejects a complete public config pointed at a different Firebase project", () => {
  withFirebaseEnv({
    NEXT_PUBLIC_FIREBASE_API_KEY: "public-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "wrong-project.firebaseapp.com",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "wrong-project",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:example",
  }, () => {
    assert.throws(() => getFirebasePublicConfig(), /Firebase project mismatch/)
  })
})
