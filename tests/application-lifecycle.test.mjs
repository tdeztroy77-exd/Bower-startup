import test from "node:test"
import assert from "node:assert/strict"
import {
  APPLICATION_STATUSES,
  APPLICATION_TRANSITIONS,
  canConvertApplication,
  evaluateApplicationTransition,
  isTerminalApplicationStatus,
} from "../lib/applications/lifecycle.ts"

test("application lifecycle contains the complete supported status vocabulary", () => {
  assert.deepEqual(APPLICATION_STATUSES, [
    "draft", "submitted", "in_review", "information_required", "screening",
    "offer_pending", "offer_accepted", "offer_declined", "rejected",
    "withdrawn", "expired", "converted",
  ])
})

test("normal review and offer transitions are explicitly allowed", () => {
  for (const [from, to] of [
    ["draft", "submitted"],
    ["submitted", "in_review"],
    ["in_review", "information_required"],
    ["information_required", "in_review"],
    ["in_review", "screening"],
    ["screening", "in_review"],
    ["screening", "offer_pending"],
    ["offer_pending", "offer_accepted"],
    ["offer_accepted", "converted"],
    ["offer_accepted", "expired"],
  ]) {
    assert.equal(evaluateApplicationTransition(from, to).allowed, true, `${from} -> ${to}`)
  }
})

test("rejection, withdrawal, decline and expiry are terminal", () => {
  for (const status of ["offer_declined", "rejected", "withdrawn", "expired", "converted"]) {
    assert.equal(isTerminalApplicationStatus(status), true, status)
    assert.deepEqual(APPLICATION_TRANSITIONS[status], [])
  }
})

test("terminal applications cannot be reopened or converted", () => {
  for (const status of ["offer_declined", "rejected", "withdrawn", "expired", "converted"]) {
    assert.equal(evaluateApplicationTransition(status, "in_review").allowed, false)
    assert.equal(canConvertApplication(status), false)
  }
})

test("only an accepted offer can enter the conversion command", () => {
  for (const status of APPLICATION_STATUSES) {
    assert.equal(canConvertApplication(status), status === "offer_accepted")
  }
  assert.equal(evaluateApplicationTransition("offer_accepted", "converted").allowed, true)
})

test("same-state and skipped-stage transitions are rejected", () => {
  assert.deepEqual(evaluateApplicationTransition("submitted", "submitted"), {
    allowed: false, from: "submitted", to: "submitted", reason: "same_status",
  })
  assert.equal(evaluateApplicationTransition("submitted", "offer_pending").allowed, false)
  assert.equal(evaluateApplicationTransition("draft", "converted").allowed, false)
})
