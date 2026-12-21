import test from "node:test"
import assert from "node:assert/strict"
import { getRouteAccessPolicy } from "../lib/auth/route-policy.ts"

test("dashboard pages require the signed-in application session", () => {
  const policy = getRouteAccessPolicy("/dashboard/properties")
  assert.equal(policy.isDashboard, true)
  assert.equal(policy.isApi, false)
  assert.equal(policy.isAuthPage, false)
})

test("login and signup pages are identified for authenticated-user redirects", () => {
  assert.equal(getRouteAccessPolicy("/auth/login").isAuthPage, true)
  assert.equal(getRouteAccessPolicy("/auth/sign-up").isAuthPage, true)
  assert.equal(getRouteAccessPolicy("/auth/forgot-password").isAuthPage, false)
})

test("ordinary API routes require an application session", () => {
  const policy = getRouteAccessPolicy("/api/properties")
  assert.equal(policy.isApi, true)
  assert.equal(policy.requiresApiSession, true)
})

test("explicit external callbacks remain outside browser-session enforcement", () => {
  const paths = [
    "/api/health",
    "/api/plans",
    "/api/cron/run",
    "/api/cron/billing",
    "/api/cron/late-fees",
    "/api/cron/sms",
    "/api/auth/session",
    "/api/auth/signout",
    "/api/mpesa/callback",
    "/api/payments/callback",
    "/api/mpesa/c2b/validation",
    "/api/mpesa/c2b/confirmation",
    "/api/portal/opaque-token",
    "/api/sign/opaque-token",
  ]
  for (const path of paths) {
    const policy = getRouteAccessPolicy(path)
    assert.equal(policy.isExternalApi, true, path)
    assert.equal(policy.requiresApiSession, false, path)
  }
})

test("invitation acceptance now requires a verified Firebase application session", () => {
  const policy = getRouteAccessPolicy("/api/invitations/accept")
  assert.equal(policy.isExternalApi, false)
  assert.equal(policy.requiresApiSession, true)
})

test("unknown API routes fail closed and do not inherit external exceptions", () => {
  for (const path of ["/api/invitations", "/api/mpesa/c2b", "/api/portal", "/api/sign"]) {
    const policy = getRouteAccessPolicy(path)
    assert.equal(policy.isExternalApi, false, path)
    assert.equal(policy.requiresApiSession, true, path)
  }
})

test("ordinary public pages do not acquire an API or dashboard session requirement", () => {
  const policy = getRouteAccessPolicy("/pricing")
  assert.equal(policy.isDashboard, false)
  assert.equal(policy.isApi, false)
  assert.equal(policy.requiresApiSession, false)
})
