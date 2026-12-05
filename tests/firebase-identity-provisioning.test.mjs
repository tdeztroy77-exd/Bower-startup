import test from "node:test"
import assert from "node:assert/strict"
import {
  decideFirebaseIdentityProvisioning,
  isFirebaseProvisionedUser,
} from "../lib/auth/identity-provisioning.ts"

const firebaseUid = "firebase-user-123"
const existingUserId = "8e9b5f0e-5b44-4d4a-a2a4-7e4b5f9e4b9a"

test("an existing identity link remains the canonical source of truth", () => {
  assert.deepEqual(
    decideFirebaseIdentityProvisioning({
      linkedUserId: existingUserId,
      existingUserId: "another-user",
      firebaseUid,
    }),
    { kind: "already-linked", userId: existingUserId },
  )
})

test("email equality without account proof never links an existing user", () => {
  assert.deepEqual(
    decideFirebaseIdentityProvisioning({ existingUserId, firebaseUid }),
    { kind: "legacy-proof-required", userId: existingUserId },
  )
})

test("a trusted prior Firebase provisioning can safely repair a missing link", () => {
  assert.deepEqual(
    decideFirebaseIdentityProvisioning({
      existingUserId,
      firebaseUid,
      provisionedFirebaseUid: firebaseUid,
    }),
    { kind: "repair-link", userId: existingUserId },
  )
})

test("a verified legacy session can link only the exact canonical user it proves", () => {
  assert.deepEqual(
    decideFirebaseIdentityProvisioning({
      existingUserId,
      firebaseUid,
      verifiedLegacyUserId: existingUserId,
    }),
    { kind: "link-existing", userId: existingUserId },
  )
  assert.deepEqual(
    decideFirebaseIdentityProvisioning({
      existingUserId,
      firebaseUid,
      verifiedLegacyUserId: "different-user",
    }),
    { kind: "reject" },
  )
})

test("a genuinely new email identity is provisioned as a new canonical user", () => {
  assert.deepEqual(
    decideFirebaseIdentityProvisioning({ firebaseUid }),
    { kind: "create-new" },
  )
})

test("only service-created metadata for the same Firebase UID repairs a link", () => {
  assert.equal(isFirebaseProvisionedUser({ auth_provider: "firebase", firebase_uid: firebaseUid }, firebaseUid), true)
  assert.equal(isFirebaseProvisionedUser({ auth_provider: "firebase", firebase_uid: "other" }, firebaseUid), false)
  assert.equal(isFirebaseProvisionedUser({ provider: "firebase", firebase_uid: firebaseUid }, firebaseUid), false)
  assert.equal(isFirebaseProvisionedUser(null, firebaseUid), false)
})
