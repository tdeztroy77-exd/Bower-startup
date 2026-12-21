/**
 * Pricing — the single source of truth.
 *
 * Two plans, one flat monthly price each, in Kenyan shillings, no commission
 * on rent:
 *
 *   STARTER — KES 1,190 per month. Up to 5 properties, 30 tenants.
 *   PRO     — KES 2,490 per month. Unlimited properties and tenants,
 *             plus e-signatures, SMS, late fees, automations and the new AI
 *             tools when they ship.
 *
 * New users receive a 14-day trial on Pro so they can try every feature.
 * There is no free-forever plan and no per-unit pricing tier.
 *
 * To change pricing, change it HERE and add a migration (see
 * supabase-setup/105-multi-plan-pricing.sql). Do not edit an already-applied
 * migration file to change a price — the patch runner will never re-run it,
 * and the database will keep the old number.
 */

/** Starter price, in whole KES, per month. */
export const STARTER_PRICE_KES = 1190

/** Pro price, in whole KES, per month. */
export const PRO_PRICE_KES = 2490

/** Kept for older imports: the headline (Pro) price. */
export const MONTHLY_PRICE_KES = PRO_PRICE_KES

/** Length of the paid trial offered at sign-up, in days. */
export const TRIAL_DAYS = 14

export type PlanCode = "starter" | "pro"

export interface Plan {
  /** Stable identifier, shared with the `plans.code` column. */
  code: PlanCode
  name: string
  tagline: string
  /** Whole KES per month. */
  price: number
  cadence: string
  /** null = unlimited. */
  max_properties: number | null
  max_tenants: number | null
  max_team_members: number | null
  features: string[]
  cta: string
  href: string
  highlight: boolean
}

export const PLANS: Plan[] = [
  {
    code: "starter",
    name: "Starter",
    tagline: "For a small landlord getting organised",
    price: STARTER_PRICE_KES,
    cadence: "KES / month",
    max_properties: 5,
    max_tenants: 30,
    max_team_members: 2,
    features: [
      "Up to 5 properties and 30 tenants",
      "M-Pesa STK prompts and paybill collection",
      "Rent invoices, receipts and reconciliation queue",
      "Tenant records, leases and documents",
      "Maintenance requests and owner statements",
      "Reports and CSV/JSON export",
      "Email support",
    ],
    cta: `Start ${TRIAL_DAYS}-day trial`,
    href: "/auth/sign-up",
    highlight: false,
  },
  {
    code: "pro",
    name: "Pro",
    tagline: "For landlords and teams running a full portfolio",
    price: PRO_PRICE_KES,
    cadence: "KES / month",
    max_properties: null,
    max_tenants: null,
    max_team_members: 10,
    features: [
      "Unlimited properties, units and tenants",
      "Everything in Starter",
      "Electronic signatures and countersigned copies",
      "SMS reminders with delivery receipts",
      "Late fees, including per-property rules",
      "Automations, time tracking and work schedules",
      "Accounting exports, backups and audit logs",
      "New AI tools included as they ship",
      "Priority support",
    ],
    cta: `Start ${TRIAL_DAYS}-day trial`,
    href: "/auth/sign-up",
    highlight: true,
  },
]

export function isPlanCode(value: unknown): value is PlanCode {
  return PLANS.some((plan) => plan.code === value)
}

export function getPlan(code: string | null | undefined): Plan | undefined {
  return PLANS.find((plan) => plan.code === code)
}

/** Display helper — keeps "KES 1,190" formatting identical on every surface. */
export function formatPrice(price: number): string {
  return `KES ${price.toLocaleString("en-KE")}`
}
