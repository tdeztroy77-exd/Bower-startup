/**
 * Automation trigger list shared by the client manager, the API and the
 * runner. Keep this file free of server-only imports so the settings page can
 * import it safely.
 */
export const AUTOMATION_TRIGGERS = [
  { value: "maintenance.created", label: "Maintenance request created" },
  { value: "maintenance.updated", label: "Maintenance request updated" },
  { value: "maintenance.status_changed", label: "Maintenance status changed" },
  { value: "payment.received", label: "Rent payment marked paid" },
  { value: "tenant.created", label: "Tenant added" },
] as const

export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number]["value"]
