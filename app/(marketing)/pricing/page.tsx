import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, Check } from "lucide-react"
import { PLANS, STARTER_PRICE_KES, TRIAL_DAYS, formatPrice } from "@/lib/pricing"
import { CheckList, CtaBand, FaqList, Pill, Section, SectionHeader } from "@/components/marketing/blocks"

export const metadata: Metadata = {
  title: "Pricing — Bower",
  description:
    "Two simple monthly plans: Starter at KES 1,190 and Pro at KES 2,490. No percentage of rent, no setup fee.",
}

const faqs = [
  {
    q: "Can I cancel anytime?",
    a: "Yes. There is no contract and no claw-back. Cancel from the workspace and you keep access through the end of the period you have already paid for.",
  },
  {
    q: "Do you charge a transaction fee on M-Pesa?",
    a: "No. Bower does not take a percentage of your rent. Standard Safaricom charges for paybill and STK transactions still apply on the M-Pesa side.",
  },
  {
    q: "What happens when the trial ends?",
    a: `Your ${TRIAL_DAYS}-day trial runs on Pro with every feature on. After that you choose Starter at ${formatPrice(STARTER_PRICE_KES)} a month or Pro at ${formatPrice(PLANS[1].price)} a month. If you do not choose, the workspace pauses — your records are not deleted.`,
  },
  {
    q: "Which plan should I pick?",
    a: "Starter is for up to 5 properties and 30 tenants. Choose Pro when you need unlimited portfolio size, e-signatures, SMS reminders, late fees, automations, team tools or the new AI features as they ship.",
  },
  {
    q: "How do I pay?",
    a: "M-Pesa or card, billed monthly from the billing page in your workspace. Every payment produces a receipt in the same place.",
  },
]

export default function PricingPage() {
  return (
    <>
      <section className="border-b border-border/70">
        <div className="container-x pb-12 pt-14 sm:pb-16 sm:pt-20">
          <div className="mx-auto max-w-3xl text-center">
            <Pill className="mx-auto">Pricing</Pill>
            <h1 className="m-h1 mt-6 text-foreground">
              Two plans. One honest price each.
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-[15px] leading-7 text-muted-foreground sm:text-[16px]">
              Start with {TRIAL_DAYS} days of Pro. Then choose Starter from {formatPrice(STARTER_PRICE_KES)} a month
              or Pro at {formatPrice(PLANS[1].price)} a month.
              No percentage of your rent, no setup fee.
            </p>
          </div>
        </div>
      </section>

      <Section>
        <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-2">
          {PLANS.map((plan) => (
            <div
              key={plan.code}
              className={`flex flex-col rounded-3xl border bg-card p-6 shadow-card sm:p-8 ${
                plan.highlight ? "border-primary/40" : "border-border/80"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    {plan.name}
                  </p>
                  <p className="mt-2 text-[13px] text-muted-foreground">{plan.tagline}</p>
                </div>
                <span className="w-fit whitespace-nowrap rounded-full bg-secondary px-2.5 py-1 text-[10.5px] font-semibold text-secondary-foreground">
                  {TRIAL_DAYS} days free
                </span>
              </div>

              <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="whitespace-nowrap text-[34px] font-semibold leading-none tracking-[-0.045em] tabular sm:text-[40px]">
                  {formatPrice(plan.price)}
                </span>
                <span className="whitespace-nowrap text-[13px] font-medium text-muted-foreground">/ month</span>
              </p>

              <div className="mt-6 flex-1 divide-y divide-border/70 border-t border-border/70">
                {plan.features.map((feature) => (
                  <div key={feature} className="flex items-center gap-3 py-2.5">
                    <span className="grid size-4 shrink-0 place-items-center rounded-full bg-secondary text-primary">
                      <Check className="size-2.5" strokeWidth={3} />
                    </span>
                    <span className="text-[13px] text-foreground">{feature}</span>
                  </div>
                ))}
              </div>

              <Link
                href={plan.href}
                className={`mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-[13.5px] font-semibold transition-colors ${
                  plan.highlight
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "border border-border bg-card text-foreground hover:border-primary/30 hover:text-primary"
                }`}
              >
                Start free <ArrowRight className="size-4" />
              </Link>
            </div>
          ))}
        </div>
        <p className="mx-auto mt-5 max-w-2xl text-center text-[12.5px] leading-6 text-muted-foreground">
          Need a purchase order, a DPA or a walkthrough?{" "}
          <Link href="/contact/sales" className="font-semibold text-foreground hover:underline">
            Talk to sales
          </Link>
          .
        </p>
      </Section>

      <Section muted bordered>
        <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
          <div>
            <SectionHeader
              eyebrow="The maths"
              title="A flat fee that does not punish growth."
              intro="Most platforms take a slice of every rent payment. Bower charges for the workspace, not for the money moving through it."
            />
            <CheckList
              className="mt-6"
              items={[
                "Add a building without renegotiating a plan",
                "No commission on rent",
                "Keep your accounting clean with one monthly line item",
              ]}
            />
          </div>
          <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card">
            <div className="grid grid-cols-3 border-b border-border/70 bg-muted/40 px-5 py-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <span>Portfolio</span>
              <span className="text-center">Bower</span>
              <span className="text-right">% of rent model</span>
            </div>
            {[
              ["3 units", formatPrice(STARTER_PRICE_KES), "KES 3,150"],
              ["20 units", formatPrice(PLANS[1].price), "KES 21,000"],
              ["120 units", formatPrice(PLANS[1].price), "KES 126,000"],
            ].map(([size, bower, percentage]) => (
              <div key={size} className="grid grid-cols-3 items-center border-b border-border/60 px-5 py-3.5 text-[13px] last:border-0">
                <span className="font-medium text-foreground">{size}</span>
                <span className="text-center font-semibold tabular text-primary">{bower}</span>
                <span className="text-right tabular text-muted-foreground line-through decoration-border">{percentage}</span>
              </div>
            ))}
            <p className="px-5 py-3 text-[11px] leading-5 text-muted-foreground">
              Illustrative comparison assuming a 1.5% platform fee on rent. Actual fees depend on the provider.
            </p>
          </div>
        </div>
      </Section>

      <Section>
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <SectionHeader eyebrow="FAQ" title="Questions people actually ask." />
          <FaqList items={faqs} />
        </div>
      </Section>

      <CtaBand
        title={`Try Pro free for ${TRIAL_DAYS} days.`}
        body="Every workflow is available from the first sign-in. No card, no sales call."
        primary={{ label: "Start free", href: "/auth/sign-up" }}
        secondary={{ label: "Book a walkthrough", href: "/contact" }}
        note={`${TRIAL_DAYS}-day trial · cancel anytime`}
      />
    </>
  )
}
