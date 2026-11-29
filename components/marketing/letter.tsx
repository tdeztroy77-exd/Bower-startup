import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import { ArrowRight, ArrowUpRight, Plus } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * The public site's building blocks.
 *
 * The marketing side is a different surface from the product: a deep navy
 * front door with light panels floating on it, one mint accent, and a
 * single geometric sans at large sizes. Nothing here is a card grid; every
 * device is either a floating panel, a hairline rule or a full-bleed band.
 */

/* ------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* ------------------------------------------------------------------------- */

export function MintButton({
  href,
  children,
  className,
  size = "md",
}: {
  href: string
  children: React.ReactNode
  className?: string
  size?: "sm" | "md" | "lg"
}) {
  return (
    <Link
      href={href}
      className={cn(
        "m-cta",
        size === "sm" && "h-9 px-4 text-[13px]",
        size === "md" && "h-11 px-5 text-[13.5px]",
        size === "lg" && "h-12 px-6 text-[14px]",
        className,
      )}
    >
      {children}
    </Link>
  )
}

export function GhostButton({
  href,
  children,
  className,
  size = "md",
}: {
  href: string
  children: React.ReactNode
  className?: string
  size?: "sm" | "md" | "lg"
}) {
  return (
    <Link
      href={href}
      className={cn(
        "m-cta-ghost",
        size === "sm" && "h-9 px-4 text-[13px]",
        size === "md" && "h-11 px-5 text-[13.5px]",
        size === "lg" && "h-12 px-6 text-[14px]",
        className,
      )}
    >
      {children}
    </Link>
  )
}

/* ------------------------------------------------------------------------- */
/* The trust panel                                                            */
/* ------------------------------------------------------------------------- */

/**
 * A light panel floating on the navy, carrying the proof line and a wall of
 * markets. It is the one moment the page goes light in the upper half, and
 * it is what makes the navy read as a canvas rather than as a background.
 */
export function TrustPanel({
  lead,
  accent,
  tail,
  marks,
}: {
  lead: string
  accent: string
  tail: string
  marks: Array<{ name: string; code: string }>
}) {
  return (
    <section className="relative">
      <div className="m-panel mx-auto max-w-[1180px] overflow-hidden">
        <div className="px-6 pb-9 pt-11 text-center sm:px-10">
          <p className="mx-auto max-w-[30ch] text-[24px] font-medium leading-[1.2] tracking-[-0.035em] text-[#0a1c2b] sm:text-[30px]">
            {lead} <span className="text-[#2F6FBE]">{accent}</span> {tail}
          </p>
        </div>
        <div className="grid grid-cols-2 border-t border-black/10 sm:grid-cols-4 lg:grid-cols-8">
          {marks.map((mark) => (
            <div
              key={mark.name}
              className="flex items-center justify-center gap-2 border-b border-r border-black/[0.07] px-3 py-6 last:border-r-0 sm:[&:nth-child(2n)]:border-r-0 lg:[&:nth-child(2n)]:border-r lg:[&:nth-last-child(-n+8)]:border-b-0"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-[#0a1c2b] text-[9.5px] font-bold tracking-tight text-white">
                {mark.code}
              </span>
              <span className="truncate text-[13px] font-bold tracking-[-0.01em] text-[#0a1c2b]">
                {mark.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------------- */
/* The feature accordion                                                       */
/* ------------------------------------------------------------------------- */

/**
 * The half-and-half section: an argument on the left, the product on the
 * right, with the argument's parts as an accordion of hairline rows.
 */
export function FeatureAccordion({
  eyebrow,
  title,
  body,
  cta,
  items,
  visual,
}: {
  eyebrow: string
  title: string
  body: string
  cta: { label: string; href: string }
  items: Array<{ icon?: LucideIcon; title: string; detail: string }>
  visual: React.ReactNode
}) {
  return (
    <section className="relative overflow-x-clip">
      <div className="container-x grid grid-cols-1 items-center gap-x-16 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#34F5C5]">{eyebrow}</p>
          <h2 className="mt-5 max-w-[15ch] text-[34px] font-medium leading-[1.04] tracking-[-0.04em] text-white sm:text-[46px]">
            {title}
          </h2>
          <p className="mt-6 max-w-[46ch] text-[15px] leading-7 text-white/60">{body}</p>
          <MintButton href={cta.href} className="mt-8">
            {cta.label}
          </MintButton>

          <ul className="mt-10 divide-y divide-white/10 border-t border-white/10">
            {items.map((item) => (
              <li key={item.title}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-4">
                      {item.icon ? (
                        <item.icon className="size-5 shrink-0 text-[#34F5C5]" strokeWidth={1.8} />
                      ) : null}
                      <span className="text-[14px] font-semibold uppercase tracking-[0.04em] text-white">
                        {item.title}
                      </span>
                    </span>
                    <Plus className="size-4 shrink-0 text-white/50 transition-transform duration-300 group-open:rotate-45" />
                  </summary>
                  <p className="pb-5 pl-0 text-[13.5px] leading-6 text-white/55 sm:pl-9">{item.detail}</p>
                </details>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">{visual}</div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------------- */
/* The big statement                                                          */
/* ------------------------------------------------------------------------- */

/**
 * One sentence at display size, with the numbers in mint inside it, and the
 * detail underneath on a hairline grid. A wall of stat cards would say the
 * same four things and look like every other wall of stat cards.
 */
export function BigStatement({
  statement,
  notes,
}: {
  statement: React.ReactNode
  notes: Array<{ label: string; note: string }>
}) {
  return (
    <section className="relative border-y border-white/10">
      <div className="container-x py-20 lg:py-28">
        <p className="mx-auto max-w-[820px] text-center text-[32px] font-medium leading-[1.08] tracking-[-0.045em] text-white sm:text-[50px] lg:text-[60px]">
          {statement}
        </p>

        <div className="mt-16 grid grid-cols-1 gap-y-9 border-t border-white/10 pt-10 sm:grid-cols-2 lg:grid-cols-4">
          {notes.map((item) => (
            <div key={item.label} className="lg:pr-8">
              <p className="text-[14px] font-semibold text-white">{item.label}</p>
              <p className="mt-2 max-w-[34ch] text-[13px] leading-6 text-white/50">{item.note}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------------- */
/* The split FAQ                                                              */
/* ------------------------------------------------------------------------- */

export function FaqSplit({
  eyebrow,
  title,
  intro,
  items,
}: {
  eyebrow: string
  title: string
  intro: string
  items: Array<{ q: string; a: string }>
}) {
  return (
    <section className="relative">
      <div className="container-x grid grid-cols-1 gap-x-16 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#34F5C5]">{eyebrow}</p>
          <h2 className="mt-5 max-w-[12ch] text-[34px] font-medium leading-[1.04] tracking-[-0.04em] text-white sm:text-[44px]">
            {title}
          </h2>
          <p className="mt-5 text-[14px] leading-6 text-white/55">{intro}</p>
        </div>

        <div className="divide-y divide-white/10 border-t border-white/10">
          {items.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-6 py-5 [&::-webkit-details-marker]:hidden">
                <span className="text-[16px] font-medium leading-6 tracking-[-0.015em] text-white">
                  {item.q}
                </span>
                <Chevron className="mt-1 size-4 shrink-0 text-white/50 transition-transform duration-300 group-open:rotate-180" />
              </summary>
              <p className="max-w-[58ch] pb-6 text-[14px] leading-7 text-white/55">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

function Chevron({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/* ------------------------------------------------------------------------- */
/* The privacy sheet                                                          */
/* ------------------------------------------------------------------------- */

/**
 * A full-width sheet of white that rises out of the navy with a rounded top
 * edge. It is the second light moment on the page and the reason the navy
 * keeps reading as a canvas: the light is an object on it, not a section of
 * it.
 *
 * The four cards are architecture, not badges. Every one of them is a thing
 * the database actually does.
 */
export function PrivacySheet({
  eyebrow,
  statement,
  strong,
  tail,
  items,
  cta,
}: {
  eyebrow: string
  statement: string
  strong: string
  tail: string
  items: Array<{ icon?: LucideIcon; title: string; body: string }>
  cta: { label: string; href: string }
}) {
  return (
    <section className="relative">
      <div className="m-sheet">
        <div className="container-x py-20 text-center lg:py-28">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#4d667a]">
            {eyebrow}
          </p>
          <p className="mx-auto mt-6 max-w-[820px] text-[26px] font-medium leading-[1.16] tracking-[-0.04em] text-[#0a1c2b] sm:text-[36px]">
            {statement}{" "}
            <span className="font-bold">{strong}</span> {tail}
          </p>

          <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item) => (
              <div key={item.title} className="rounded-[16px] bg-[#e4ecf1] px-6 py-8">
                {item.icon ? (
                  <item.icon className="mx-auto size-7 text-[#0a1c2b]" strokeWidth={1.5} />
                ) : null}
                <p className="mt-5 text-[14px] font-semibold tracking-[-0.01em] text-[#0a1c2b]">
                  {item.title}
                </p>
                <p className="mt-2 text-[12.5px] leading-6 text-[#4d667a]">{item.body}</p>
              </div>
            ))}
          </div>

          <div className="mt-12 flex justify-center">
            <Link
              href={cta.href}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#071f32] px-6 text-[13.5px] font-bold text-white transition-transform duration-300 ease-expo hover:-translate-y-0.5"
            >
              {cta.label} <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------------- */
/* The closing light band                                                      */
/* ------------------------------------------------------------------------- */

/**
 * The last light surface on the page: a full-bleed white band with the
 * closing argument on the left and the product on the right. It is where
 * the page stops selling and starts handing over.
 */
export function ClosingLight({
  eyebrow,
  title,
  body,
  cta,
  secondary,
  visual,
}: {
  eyebrow: string
  title: string
  body: string
  cta: { label: string; href: string }
  secondary?: { label: string; href: string }
  visual: React.ReactNode
}) {
  return (
    <section className="relative">
      <div className="m-band-light">
        <div className="container-x grid grid-cols-1 items-center gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#4d667a]">
              {eyebrow}
            </p>
            <h2 className="mt-5 max-w-[16ch] text-[34px] font-medium leading-[1.04] tracking-[-0.04em] text-[#0a1c2b] sm:text-[44px]">
              {title}
            </h2>
            <p className="mt-6 max-w-[44ch] text-[15px] leading-7 text-[#4d667a]">{body}</p>
            <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
              <Link
                href={cta.href}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#071f32] px-6 text-[13.5px] font-bold text-white transition-transform duration-300 ease-expo hover:-translate-y-0.5"
              >
                {cta.label} <ArrowRight className="size-4" />
              </Link>
              {secondary ? (
                <Link
                  href={secondary.href}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-black/15 px-6 text-[13.5px] font-bold text-[#0a1c2b] transition-colors hover:bg-black/5"
                >
                  {secondary.label}
                </Link>
              ) : null}
            </div>
          </div>
          <div>{visual}</div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------------- */
/* A section heading on the navy                                               */
/* ------------------------------------------------------------------------- */

export function NavyHeading({
  eyebrow,
  title,
  intro,
  align = "left",
}: {
  eyebrow: string
  title: string
  intro?: string
  align?: "left" | "center"
}) {
  return (
    <div className={cn(align === "center" && "mx-auto max-w-[760px] text-center")}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#34F5C5]">{eyebrow}</p>
      <h2 className="mt-5 max-w-[18ch] text-[34px] font-medium leading-[1.04] tracking-[-0.04em] text-white sm:text-[46px]">
        {title}
      </h2>
      {intro ? (
        <p className={cn("mt-6 max-w-[52ch] text-[15px] leading-7 text-white/55", align === "center" && "mx-auto")}>
          {intro}
        </p>
      ) : null}
    </div>
  )
}

/* ------------------------------------------------------------------------- */
/* A capability grid on the navy                                               */
/* ------------------------------------------------------------------------- */

export function NavyMatrix({
  cells,
}: {
  cells: Array<{ icon?: LucideIcon; title: string; body: string; href?: string }>
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {cells.map((cell) => {
        const inner = (
          <>
            {cell.icon ? <cell.icon className="size-5 text-[#34F5C5]" strokeWidth={1.8} /> : null}
            <h3 className="mt-5 text-[16px] font-semibold tracking-[-0.015em] text-white">{cell.title}</h3>
            <p className="mt-2 text-[13.5px] leading-6 text-white/50">{cell.body}</p>
            {cell.href ? (
              <span className="mt-5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#34F5C5]">
                Learn more <ArrowUpRight className="size-3.5" />
              </span>
            ) : null}
          </>
        )

        const classes =
          "m-card m-card-hover block p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#34F5C5] focus-visible:ring-inset"

        return cell.href ? (
          <Link key={cell.title} href={cell.href} className={classes}>
            {inner}
          </Link>
        ) : (
          <div key={cell.title} className={classes}>
            {inner}
          </div>
        )
      })}
    </div>
  )
}
