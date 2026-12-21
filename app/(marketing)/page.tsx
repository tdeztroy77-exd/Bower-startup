import Image from "next/image"
import Link from "next/link"
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  Check,
  EyeOff,
  FileText,
  GitMerge,
  KeyRound,
  ShieldCheck,
  UserCheck,
  Wallet,
  Wrench,
} from "lucide-react"
import { PLANS, TRIAL_DAYS, formatPrice } from "@/lib/pricing"
import {
  BigStatement,
  GhostButton,
  GlassButton,
  LightButton,
  MintButton,
  PrivacySheet,
  SectionIntro,
  StepList,
  ValueColumns,
} from "@/components/marketing/letter"
import { ProofPanel } from "@/components/marketing/proof-panel"
import { HomeFaq } from "@/components/marketing/home-faq"
import { RevealObserver } from "@/components/marketing/reveal-observer"
import { MpesaPromptPreview } from "@/components/marketing/product-preview"

/**
 * The public site.
 *
 * Presentation follows the Proxera reference: a dark photographic opening
 * with the product on screen, then a light, airy page with 120px section
 * rhythm, light-weight headings with one bold word, real product screens
 * in device-style frames and very few boxes. Every word, number and image
 * here is Bower's own; the palette stays Bower's bone, ink, forest and clay.
 */

const faqs = [
  {
    q: "What is Bower?",
    a: "Bower is a property operations workspace for independent landlords and property-management teams. It brings properties, units, owners, tenants, leases, payments, maintenance and reporting into one connected place.",
  },
  {
    q: "Is Bower free for landlords?",
    a: `You can start with ${TRIAL_DAYS} days of full access. After the trial you choose Starter at KES 1,190 a month or Pro at KES 2,490 a month. You are not charged a percentage of the rent you collect.`,
  },
  {
    q: "How do I get alerts when rent is late or a lease is due?",
    a: "Bower keeps important dates and outstanding work visible in your workspace, including rent follow-ups, lease renewals, maintenance and document expiries. Your team can see what needs attention and act on the relevant record.",
  },
  {
    q: "Can tenants pay rent through M-Pesa?",
    a: "Bower supports M-Pesa payment workflows such as Paybill reconciliation and STK prompts, helping connect incoming payments to the right tenancy and rent record.",
  },
  {
    q: "How do I move my property spreadsheet into Bower?",
    a: "You can bring portfolio information in through supported CSV imports. For larger or more involved portfolios, our team can help plan the migration so property, unit and tenancy records are brought across carefully.",
  },
  {
    q: "Is my property and tenant information secure?",
    a: "Bower is designed with company-scoped access, database-level row security and short-lived document links. Team permissions help ensure people only access the workspace information they need for their role.",
  },
  {
    q: "Can I manage my properties while I am abroad?",
    a: "Yes. Bower is accessed online, so landlords and property teams can review their portfolio and coordinate work wherever they are, provided they have an internet connection.",
  },
  {
    q: "Can my accountant or team access my Bower workspace?",
    a: "You can work with other authorised people in a company workspace. Access is managed through team membership and permissions, so you can involve colleagues or an accountant without sharing your personal login.",
  },
  {
    q: "Does Bower provide financial or legal advice?",
    a: "No. Bower helps organise property operations, payment records and reporting. It does not replace a qualified accountant, financial adviser or legal professional.",
  },
  {
    q: "Can independent landlords and property-management companies both use Bower?",
    a: "Yes. Bower is designed for individual property owners as well as management companies handling portfolios for multiple owners, with workspace and access arrangements suited to each setup.",
  },
]

const capabilities = [
  {
    icon: Wallet,
    title: "Rent collection",
    body: "Paybill and STK prompts. Every payment matched to its tenancy before it reaches the ledger.",
    href: "/features/rent-collection",
  },
  {
    icon: GitMerge,
    title: "Reconciliation",
    body: "One queue for the payments that need a human, with the receipt, the amount and the payer.",
    href: "/features/paybill-integration",
  },
  {
    icon: Wrench,
    title: "Maintenance",
    body: "Request, priority, contractor and completion date on the same record.",
    href: "/features/maintenance",
  },
  {
    icon: CalendarClock,
    title: "Leases and expiry",
    body: "Every lease ending in the next 60 days, surfaced before it becomes a vacancy.",
    href: "/features/tenant-records",
  },
  {
    icon: FileText,
    title: "Documents",
    body: "Leases, IDs and certificates with expiry alerts and short-lived signed links.",
    href: "/features/documents",
  },
  {
    icon: BarChart3,
    title: "Reports",
    body: "Arrears, occupancy and net position, ready for the owner without a spreadsheet.",
    href: "/features/reports",
  },
]

/** A product screen, framed like an edited screenshot. */
function Shot({
  src,
  alt,
  className,
}: {
  src: string
  alt: string
  className?: string
}) {
  return (
    <div
      className={
        "overflow-hidden rounded-[20px] border border-border/70 bg-white p-2 shadow-[0_24px_60px_-32px_rgba(12,20,17,0.35)] " +
        (className ?? "")
      }
    >
      <Image
        src={src}
        alt={alt}
        width={1600}
        height={1000}
        sizes="(min-width: 1024px) 560px, 100vw"
        className="h-auto w-full rounded-[14px]"
      />
    </div>
  )
}

/** A full-bleed dark panel with a product screen — the Proxera feature card. */
function DarkPanel({
  eyebrow,
  title,
  body,
  href,
  cta,
  shot,
  alt,
}: {
  eyebrow: string
  title: React.ReactNode
  body: string
  href: string
  cta: string
  shot: string
  alt: string
}) {
  return (
    <article className="flex flex-col overflow-hidden rounded-[20px] bg-[#0b1512] px-7 pt-9 text-[#f6f4ee] sm:px-10 sm:pt-11">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">{eyebrow}</p>
      <h3 className="mt-4 max-w-[16ch] text-[clamp(1.7rem,2.6vw,2.25rem)] font-normal leading-[1.14] tracking-[-0.025em] text-white">
        {title}
      </h3>
      <p className="mt-4 max-w-[44ch] m-small leading-7 text-white/65">{body}</p>
      <div className="mt-6">
        <Link
          href={href}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 m-small font-semibold text-[#0c1411] transition-[transform,background-color,box-shadow] duration-250 ease-[cubic-bezier(0.22,0.8,0.24,1)] hover:-translate-y-0.5 hover:bg-[#f4f2ec] hover:shadow-[0_10px_26px_-10px_rgba(0,0,0,0.5)]"
        >
          {cta} <ArrowUpRight className="size-3.5" />
        </Link>
      </div>
      <div className="mt-9 -mb-px overflow-hidden rounded-t-[14px] border border-b-0 border-white/12 bg-white/[.04] p-2 pb-0">
        <Image
          src={shot}
          alt={alt}
          width={1600}
          height={1000}
          sizes="(min-width: 1024px) 560px, 100vw"
          className="h-auto w-full rounded-t-[10px]"
        />
      </div>
    </article>
  )
}

export default function MarketingHome() {
  const plan = PLANS[1] ?? PLANS[0]

  return (
    <>
      <RevealObserver />

      {/* ── HERO ────────────────────────────────────────────────────────
          A real dusk city photograph, darkened on the left for the copy,
          and the product screen sitting on the right like an edited shot. */}
      <section className="relative isolate overflow-hidden bg-[#08110e]">
        <Image
          src="/marketing/hero-dusk.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-[linear-gradient(90deg,rgba(6,12,10,0.95)_0%,rgba(6,12,10,0.84)_32%,rgba(6,12,10,0.4)_64%,rgba(6,12,10,0.55)_100%)]"
          aria-hidden="true"
        />
        <div
          className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-b from-transparent to-[#f6f4ee]"
          aria-hidden="true"
        />

        <div className="container-x relative pb-28 pt-32 sm:pt-36 lg:pb-36 lg:pt-40">
          <div className="grid grid-cols-1 items-center gap-x-12 gap-y-14 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="lg:pb-6">
              <h1 className="m-h1 max-w-[12ch] text-white anim-hero-in anim-hero-in-1">
                Your properties.
                <br />
                Your rent.
                <br />
                <strong>Connected.</strong>
              </h1>

              <p className="m-lead mt-7 max-w-[44ch] text-white/75 anim-hero-in anim-hero-in-2">
                Bower is the property workspace for landlords and agencies
                across Africa. Your tenants pay the way they already do — and
                the month closes itself.
              </p>

              <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center anim-hero-in anim-hero-in-3">
                <LightButton href="/auth/sign-up" size="lg">
                  Start your {TRIAL_DAYS}-day trial <ArrowRight className="size-4" />
                </LightButton>
                <GlassButton href="/contact" size="lg">
                  Request a demo
                </GlassButton>
              </div>

              <p className="mt-6 m-caption text-white/50 anim-hero-in anim-hero-in-3">
                {TRIAL_DAYS}-day trial · No card needed · 0% of rent
              </p>
            </div>

            <div className="relative anim-hero-in anim-hero-in-4 lg:pb-10">
              <div className="overflow-hidden rounded-[22px] border border-white/15 bg-white/[.07] p-2 shadow-[0_50px_100px_-40px_rgba(0,0,0,0.85)] backdrop-blur-sm sm:p-2.5">
                <Image
                  src="/marketing/shot-overview.webp"
                  alt="Bower dashboard overview showing rent collected, outstanding balances and the work queue"
                  width={1600}
                  height={1000}
                  priority
                  sizes="(min-width: 1024px) 600px, 100vw"
                  className="h-auto w-full rounded-[14px]"
                />
              </div>
              <div className="absolute -bottom-10 right-2 hidden w-[184px] sm:block lg:-right-3 lg:w-[200px]">
                <MpesaPromptPreview className="shadow-[0_30px_60px_-25px_rgba(0,0,0,0.8)]" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="bower-reveal">
        {/* ── THE PROBLEM, IN THREE COLUMNS ──────────────────────────── */}
        <ValueColumns
          title={
            <>
              The month gets messy fast. <strong>Bower puts it all in one place.</strong>
            </>
          }
          intro="Rent, tenants, leases, repairs and reports — one workspace that tells you what needs doing next."
          items={[
            {
              label: "One place",
              body: "Every property, tenant, lease, document and payment together.",
            },
            {
              label: "Before it is late",
              body: "Late rent, lease end dates and expiring documents, surfaced first.",
            },
            {
              label: "The month, closed",
              body: "Reconciliation, arrears and reports that agree with each other.",
            },
          ]}
        />
      </div>

      <div className="bower-reveal">
        {/* ── THE NUMBERS ─────────────────────────────────────────────── */}
        <BigStatement
          statement={
            <>
              Every payment matched to its tenancy.{" "}
              <strong className="text-[var(--m-green)]">0%</strong> of rent taken as fees.
              Every lease surfaced <strong className="text-[var(--m-green)]">60 days</strong>{" "}
              before it ends. Run it all from{" "}
              <strong className="text-[var(--m-green)]">one</strong> workspace.
            </>
          }
          notes={[
            {
              label: "Matched before anyone opens a statement",
              note: "Every paybill payment is matched to its tenancy automatically, so the ledger is right on the first look.",
            },
            {
              label: "Two flat prices a month",
              note: "Whatever the size of the portfolio. We never take a cut of what you collect.",
            },
            {
              label: "The lease that ends next, first",
              note: "Every lease ending in the next 60 days, surfaced before it becomes a vacancy.",
            },
            {
              label: "The same record for the whole team",
              note: "Manager, clerk and field agent working from one record at the same time.",
            },
          ]}
        />
      </div>

      <div className="bower-reveal">
        {/* ── DARK FEATURE PANELS ─────────────────────────────────────── */}
        <section className="pb-4 lg:pb-8">
          <div className="container-x grid grid-cols-1 gap-5 lg:grid-cols-2">
            <DarkPanel
              eyebrow="Rent, matched"
              title={
                <>
                  Rent arrives. <strong>The record updates itself.</strong>
                </>
              }
              body="Tenants pay into your paybill or take a prompt on their phone. Bower reads the transaction, matches it to the tenancy and posts the receipt — then shows you what is still outstanding."
              href="/features/rent-collection"
              cta="How rent collection works"
              shot="/marketing/shot-payments.webp"
              alt="Bower reconciliation screen with M-Pesa paybill receipts matched to tenants"
            />
            <DarkPanel
              eyebrow="Operations"
              title={
                <>
                  The right update. <strong>At the right time.</strong>
                </>
              }
              body="A leaking tap, a disputed deposit, a lease that ends next month — each one becomes a record with an owner, a priority and a next action. Nothing depends on someone remembering."
              href="/features/maintenance"
              cta="See the maintenance workflow"
              shot="/marketing/shot-maintenance.webp"
              alt="Bower maintenance screen showing open work orders by priority and contractor"
            />
          </div>
        </section>
      </div>

      <div className="bower-reveal">
        {/* ── REPORTS, SIDE BY SIDE ───────────────────────────────────── */}
        <section className="m-section">
          <div className="container-x grid grid-cols-1 items-center gap-x-14 gap-y-12 lg:grid-cols-2">
            <div>
              <p className="m-eyebrow">The month, closed</p>
              <h2 className="m-h2 mt-4 max-w-[16ch] text-ink">
                Clear financial insights <strong>at a glance.</strong>
              </h2>
              <p className="m-lead mt-5 max-w-[46ch] text-muted-foreground">
                Arrears, occupancy and net position in the same view. Every
                report is built from the same ledger the team works in, so the
                statement you send is the month you ran.
              </p>
              <ul className="mt-7 space-y-3">
                {[
                  "Arrears by property and by tenant",
                  "Occupancy and net position at a glance",
                  "Owner-ready reports without a spreadsheet",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3 m-small leading-6 text-ink/80">
                    <span className="mt-1 grid size-4 shrink-0 place-items-center rounded-full bg-[var(--m-clay)] text-ink">
                      <Check className="size-2.5" strokeWidth={3} />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-8">
                <GhostButton href="/features/reports">
                  See the reports <ArrowRight className="size-4" />
                </GhostButton>
              </div>
            </div>
            <Shot
              src="/marketing/shot-finances.webp"
              alt="Bower finances screen showing rent due, collected, expenses and net position for the month"
            />
          </div>
        </section>
      </div>

      <div className="bower-reveal">
        {/* ── CAPABILITIES ────────────────────────────────────────────── */}
        <section className="m-section border-t border-border/70">
          <div className="container-x">
            <div className="grid grid-cols-1 gap-x-16 gap-y-12 lg:grid-cols-[0.82fr_1.18fr]">
              <SectionIntro
                align="left"
                eyebrow="Capabilities"
                title={
                  <>
                    Six things Bower does. <strong>Nothing it does not need.</strong>
                  </>
                }
                intro="Each capability exists because it moves rent, a tenancy or a service record forward."
              />
              <div className="grid grid-cols-1 gap-x-10 sm:grid-cols-2">
                {capabilities.map((cap) => {
                  const Icon = cap.icon
                  return (
                    <Link
                      key={cap.title}
                      href={cap.href}
                      className="group flex flex-col border-t border-border py-7 transition-colors hover:border-[var(--m-green)]/50"
                    >
                      <span className="flex items-center justify-between">
                        <Icon className="size-5 text-[var(--m-green)]" strokeWidth={1.7} />
                        <ArrowUpRight className="size-4 text-ink/35 transition-all duration-300 ease-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--m-green)]" />
                      </span>
                      <h3 className="mt-5 m-h3 text-ink">{cap.title}</h3>
                      <p className="mt-2 max-w-[36ch] m-small leading-6 text-muted-foreground">{cap.body}</p>
                    </Link>
                  )
                })}
              </div>
            </div>
            <div className="mt-4 flex lg:pl-[calc(41%+4rem)]">
              <GhostButton href="/features">
                Every feature <ArrowRight className="size-4" />
              </GhostButton>
            </div>
          </div>
        </section>
      </div>

      <div className="bower-reveal">
        {/* ── PROOF ───────────────────────────────────────────────────── */}
        <ProofPanel />
      </div>

      <div className="bower-reveal">
        {/* ── STEPS ───────────────────────────────────────────────────── */}
        <StepList
          eyebrow="Get started"
          title={
            <>
              Three steps to a <strong>closed month.</strong>
            </>
          }
          intro="No migration project, no training week. Most landlords are sending their first prompt the same day."
          items={[
            {
              title: "Add your portfolio",
              body: "Properties, tenants and leases import from CSV, or add your first one by hand. Larger portfolios get help from us.",
            },
            {
              title: "Set your paybill",
              body: "Assign a paybill or till number to each property. Tenants pay the way they already do — nothing to install.",
            },
            {
              title: "Let the month close",
              body: "Payments match themselves, reminders go out, and the report is ready. You step in only for the few that need a human.",
            },
          ]}
          cta={{ label: "Start free today", href: "/auth/sign-up" }}
        />
      </div>

      <div className="bower-reveal">
        {/* ── PRICING ─────────────────────────────────────────────────── */}
        <section className="m-section border-t border-border/70">
          <div className="container-x grid grid-cols-1 items-center gap-x-16 gap-y-12 lg:grid-cols-2">
            <div>
              <SectionIntro
                align="left"
                eyebrow="Pricing"
                title={
                  <>
                    Simple plans. <strong>No percentage</strong> of your rent.
                  </>
                }
                intro={`Start with ${TRIAL_DAYS} days of Pro. After that choose Starter at ${formatPrice(PLANS[0].price)} a month or Pro at ${formatPrice(plan.price)} a month.`}
              />
              <ul className="mt-7 space-y-3">
                {[
                  "Starter covers up to 5 properties and 30 tenants",
                  "Pro adds e-sign, SMS, late fees, automations and new AI tools",
                  "No setup fee and cancel from the workspace at any time",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3 m-small leading-6 text-ink/80">
                    <span className="mt-1 grid size-4 shrink-0 place-items-center rounded-full bg-[var(--m-clay)] text-ink">
                      <Check className="size-2.5" strokeWidth={3} />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <MintButton href="/auth/sign-up">Start free</MintButton>
                <GhostButton href="/pricing">See the price</GhostButton>
              </div>
            </div>

            <div className="rounded-[20px] border border-border/70 bg-white p-7 shadow-[0_18px_50px_-38px_rgba(12,20,17,0.4)] sm:p-10">
              <div className="flex items-center justify-between gap-3">
                <p className="m-micro text-muted-foreground">{plan.name} plan</p>
                <span className="rounded-md bg-[var(--m-clay)] px-2.5 py-1 m-caption font-semibold text-ink">
                  {TRIAL_DAYS}-day trial
                </span>
              </div>
              <p className="mt-5 m-price text-ink">
                {formatPrice(plan.price)}
                <span className="ml-2 m-body font-normal tracking-normal text-muted-foreground">/ month</span>
              </p>
              <p className="mt-2 m-caption text-muted-foreground">
                Starter is {formatPrice(PLANS[0].price)} / month.
              </p>
              <div className="mt-7 grid grid-cols-1 gap-3 border-t border-border pt-6 sm:grid-cols-2">
                {plan.features.slice(0, 8).map((feature) => (
                  <p key={feature} className="flex items-start gap-2.5 m-small leading-6 text-ink/75">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-[var(--m-green)]" />
                    {feature}
                  </p>
                ))}
              </div>
              <p className="mt-6 m-caption text-muted-foreground">
                M-Pesa or card · billed monthly · cancel anytime
              </p>
            </div>
          </div>
        </section>
      </div>

      <div className="bower-reveal">
        {/* ── PRIVACY ─────────────────────────────────────────────────── */}
        <PrivacySheet
          eyebrow="Built for privacy"
          statement="Security and privacy are top of mind for us. We are"
          strong="scoped by company at the database level"
          tail="and your tenants and your rent are never mixed with another company, and never used to train anything."
          items={[
            {
              icon: ShieldCheck,
              title: "Row-level security",
              body: "Every table carries its own company lock. A second lock, enforced by the database, not only by the app.",
            },
            {
              icon: KeyRound,
              title: "Short-lived signed links",
              body: "Opening a document mints a link that expires. There is no permanent public URL to leak.",
            },
            {
              icon: UserCheck,
              title: "Single-use invitations",
              body: "An invitation is a hashed, single-use token. It is never stored in plain text, and never logged.",
            },
            {
              icon: EyeOff,
              title: "Never training data",
              body: "A landlord's tenants and rent are not a dataset. They are not sold, and they are not used to train models.",
            },
          ]}
          cta={{ label: "Read the security page", href: "/security" }}
        />
      </div>

      <div className="bower-reveal">
        <section id="faq" className="m-section border-t border-border/70">
          <div className="container-x">
            <HomeFaq items={faqs} />
          </div>
        </section>
      </div>
    </>
  )
}
