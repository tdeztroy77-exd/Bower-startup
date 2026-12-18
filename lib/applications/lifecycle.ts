export const APPLICATION_STATUSES = [
  "draft",
  "submitted",
  "in_review",
  "information_required",
  "screening",
  "offer_pending",
  "offer_accepted",
  "offer_declined",
  "rejected",
  "withdrawn",
  "expired",
  "converted",
] as const

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]

export const APPLICATION_TRANSITIONS: Readonly<Record<ApplicationStatus, readonly ApplicationStatus[]>> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["in_review", "withdrawn"],
  in_review: ["information_required", "screening", "offer_pending", "rejected", "withdrawn"],
  information_required: ["in_review", "withdrawn"],
  screening: ["in_review", "offer_pending", "rejected", "withdrawn"],
  offer_pending: ["offer_accepted", "offer_declined", "expired"],
  offer_accepted: ["converted", "expired"],
  offer_declined: [],
  rejected: [],
  withdrawn: [],
  expired: [],
  converted: [],
}

export type ApplicationTransitionResult =
  | { allowed: true; from: ApplicationStatus; to: ApplicationStatus }
  | { allowed: false; from: ApplicationStatus; to: ApplicationStatus; reason: "same_status" | "invalid_transition" }

/**
 * Pure lifecycle guard. Authorization, offer expiry and database state must
 * still be checked by the server command and transaction before persistence.
 */
export function evaluateApplicationTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
): ApplicationTransitionResult {
  if (from === to) return { allowed: false, from, to, reason: "same_status" }
  if (!APPLICATION_TRANSITIONS[from].includes(to)) {
    return { allowed: false, from, to, reason: "invalid_transition" }
  }
  return { allowed: true, from, to }
}

export function isTerminalApplicationStatus(status: ApplicationStatus): boolean {
  return APPLICATION_TRANSITIONS[status].length === 0
}

export function canConvertApplication(status: ApplicationStatus): boolean {
  return status === "offer_accepted"
}
