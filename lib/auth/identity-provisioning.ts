export type FirebaseIdentityProvisioningDecision =
  | { kind: "already-linked"; userId: string }
  | { kind: "repair-link"; userId: string }
  | { kind: "legacy-proof-required"; userId: string }
  | { kind: "link-existing"; userId: string }
  | { kind: "create-new" }
  | { kind: "reject" }

export interface FirebaseIdentityProvisioningInput {
  linkedUserId?: string | null
  existingUserId?: string | null
  firebaseUid: string
  provisionedFirebaseUid?: string | null
  verifiedLegacyUserId?: string | null
}

/**
 * Decide whether a Firebase identity may use, repair, or link a canonical
 * Bower user. Email equality alone never authorizes linking an old account.
 */
export function decideFirebaseIdentityProvisioning(
  input: FirebaseIdentityProvisioningInput,
): FirebaseIdentityProvisioningDecision {
  if (input.linkedUserId) {
    return { kind: "already-linked", userId: input.linkedUserId }
  }

  if (!input.existingUserId) return { kind: "create-new" }

  if (input.provisionedFirebaseUid === input.firebaseUid) {
    return { kind: "repair-link", userId: input.existingUserId }
  }

  if (!input.verifiedLegacyUserId) {
    return { kind: "legacy-proof-required", userId: input.existingUserId }
  }

  if (input.verifiedLegacyUserId !== input.existingUserId) {
    return { kind: "reject" }
  }

  return { kind: "link-existing", userId: input.existingUserId }
}

export function isFirebaseProvisionedUser(
  appMetadata: Record<string, unknown> | null | undefined,
  firebaseUid: string,
): boolean {
  return (
    appMetadata?.auth_provider === "firebase" &&
    appMetadata?.firebase_uid === firebaseUid
  )
}
