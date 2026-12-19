import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import * as Icons from "lucide-react"
import { features } from "@/lib/content/marketing"
import { CtaBand, Pill, Section, SectionHeader } from "@/components/marketing/blocks"

export const metadata: Metadata = {
  title: "Features — Bower",
  description:
    "Rent collection, reconciliation, tenants, maintenance, documents and reporting — the workflows a landlord runs every week, in one workspace.",
}

export default function FeaturesHub() {
  return (
    <>
      <section className="border-b border-border/70">
        <div className="container-x grid items-center gap-10 pb-14 pt-14 sm:pt-20 lg:grid-cols-[1fr_0.9fr] lg:pb-20">
          <div>
            <Pill>Product</Pill>
            <h1 className="m-h1 mt-6 max-w-[14ch]">
              Every workflow, <strong>one workspace.</strong>
            </h1>
            <p className="m-lead mt-6 max-w-xl text-muted-foreground">
              Each feature shares the same tenants, properties and money — so a payment, a work order
              and a report can never tell three different stories.
            </p>
          </div>
          <div className="hidden overflow-hidden rounded-[20px] border border-border/70 bg-white p-2 shadow-[0_24px_60px_-32px_rgba(12,20,17,0.35)] lg:block">
            <Image
              src="/marketing/shot-overview.webp"
              alt="Bower dashboard overview showing rent collected, outstanding balances and the work queue"
              width={1600}
              height={1000}
              priority
              sizes="(min-width: 1024px) 520px, 100vw"
              className="h-auto w-full rounded-[14px]"
            />
          </div>
        </div>
      </section>

      <Section>
        <SectionHeader
          eyebrow="Capabilities"
          title={<>What the product <strong>actually does.</strong></>}
          intro="Documented per workflow, with the detail behind each claim."
        />
        <div className="mt-12 grid grid-cols-1 gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = (Icons as unknown as Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>>)[feature.icon]
            return (
              <Link
                key={feature.slug}
                href={`/features/${feature.slug}`}
                className="group flex flex-col border-t border-border py-7 transition-colors hover:border-[var(--m-green)]/50"
              >
                <span className="flex items-center justify-between">
                  <span className="grid size-9 place-items-center rounded-xl bg-secondary text-primary">
                    {Icon ? <Icon className="size-[17px]" strokeWidth={1.9} /> : null}
                  </span>
                  <ArrowUpRight className="size-4 text-ink/35 transition-all duration-300 ease-expo group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--m-green)]" />
                </span>
                <h3 className="mt-5 m-h3 text-ink">{feature.name}</h3>
                <p className="mt-2 flex-1 max-w-[38ch] m-small leading-6 text-muted-foreground">{feature.tagline}</p>
                <span className="mt-5 inline-flex items-center gap-1 m-caption font-semibold text-[var(--m-green)]">
                  Read the detail
                </span>
              </Link>
            )
          })}
        </div>
      </Section>

      <CtaBand
        title="The fastest way to judge it is to use it."
        body="Every feature is available from the first sign-in, on your real properties."
        primary={{ label: "Start free", href: "/auth/sign-up" }}
        secondary={{ label: "See pricing", href: "/pricing" }}
        note="14-day trial · no credit card"
      />
    </>
  )
}
