import test from "node:test"
import assert from "node:assert/strict"
import {
  getFirebaseSessionCookieName,
  getFirebaseSessionCookieOptions,
  isAllowedRequestOrigin,
} from "../lib/auth/firebase-session.ts"

test("production Firebase session cookie uses the __Host contract", () => {
  assert.equal(getFirebaseSessionCookieName(true), "__Host-bower_id_token")
  assert.deepEqual(
    getFirebaseSessionCookieOptions(1_700_000_100, 1_700_000_000, true),
    {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 100,
    },
  )
})

test("development cookie is not prefixed with __Host", () => {
  assert.equal(getFirebaseSessionCookieName(false), "bower_id_token")
  const options = getFirebaseSessionCookieOptions(1_700_000_100, 1_700_000_000, false)
  assert.equal(options.secure, false)
  assert.equal(options.httpOnly, true)
})

test("cookie lifetime never exceeds Firebase ID token lifetime or one hour", () => {
  assert.equal(getFirebaseSessionCookieOptions(1_700_010_000, 1_700_000_000, true).maxAge, 3600)
  assert.equal(getFirebaseSessionCookieOptions(1_699_999_999, 1_700_000_000, true).maxAge, 0)
})

test("origin validation requires an exact configured origin", () => {
  assert.equal(
    isAllowedRequestOrigin("https://bower.example", "https://bower.example/api/auth/session", "https://bower.example", true),
    true,
  )
  assert.equal(
    isAllowedRequestOrigin("https://attacker.example", "https://bower.example/api/auth/session", "https://bower.example", true),
    false,
  )
  assert.equal(
    isAllowedRequestOrigin("https://bower.example/path", "https://bower.example/api/auth/session", "https://bower.example", true),
    false,
  )
  assert.equal(
    isAllowedRequestOrigin(null, "https://bower.example/api/auth/session", "https://bower.example", true),
    false,
  )
})

test("development may use its own same-origin URL when no app URL is configured", () => {
  assert.equal(
    isAllowedRequestOrigin("http://localhost:3000", "http://localhost:3000/api/auth/session", undefined, false),
    true,
  )
})
