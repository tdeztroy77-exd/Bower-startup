"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * The testimonial rail.
 *
 * A row of quote cards that runs off both edges of the screen, with the
 * card nearest the middle raised and lit and the ones either side dimmed.
 * It scrolls by drag, by arrow and by dot.
 *
 * The point of the device is that it never reads as a grid. A row of three
 * equal cards is a table. A row that runs off the edge says there is more
 * than you are being shown, which is the honest shape of a customer list.
 */

type Quote = {
  quote: string
  name: string
  role: string
  metric: string
}

export function QuoteRail({ quotes }: { quotes: Quote[] }) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const [atStart, setAtStart] = useState(true)
  const [atEnd, setAtEnd] = useState(false)

  /** Which card is nearest the middle of the visible track. */
  const sync = useCallback(() => {
    const el = trackRef.current
    if (!el) return

    const max = el.scrollWidth - el.clientWidth
    setAtStart(el.scrollLeft <= 4)
    setAtEnd(el.scrollLeft >= max - 4)

    const cards = Array.from(el.querySelectorAll<HTMLElement>("[data-quote-card]"))
    if (!cards.length) return

    const track = el.getBoundingClientRect()
    const middle = track.left + track.width / 2
    let nearest = 0
    let best = Infinity
    cards.forEach((card, index) => {
      const rect = card.getBoundingClientRect()
      const distance = Math.abs(rect.left + rect.width / 2 - middle)
      if (distance < best) {
        best = distance
        nearest = index
      }
    })
    setActive(nearest)
  }, [])

  /** Bring a card to the middle of the track. */
  const centreOn = useCallback((index: number, instant = false) => {
    const el = trackRef.current
    if (!el) return
    const card = el.querySelectorAll<HTMLElement>("[data-quote-card]")[index]
    if (!card) return

    const track = el.getBoundingClientRect()
    const rect = card.getBoundingClientRect()
    const offset = rect.left - track.left + el.scrollLeft - (el.clientWidth - rect.width) / 2
    el.scrollTo({ left: offset, behavior: instant ? "instant" : "smooth" })
  }, [])

  useEffect(() => {
    const el = trackRef.current
    if (!el) return

    // Open on the middle quote, centred, with the others running off both
    // edges. A rail that fits entirely on the screen is just a grid.
    centreOn(Math.floor(quotes.length / 2), true)
    sync()

    el.addEventListener("scroll", sync, { passive: true })
    window.addEventListener("resize", sync)
    return () => {
      el.removeEventListener("scroll", sync)
      window.removeEventListener("resize", sync)
    }
  }, [centreOn, quotes.length, sync])

  const step = useCallback(
    (direction: -1 | 1) => {
      const next = Math.min(quotes.length - 1, Math.max(0, active + direction))
      centreOn(next)
    },
    [active, centreOn, quotes.length],
  )

  return (
    <section className="relative overflow-hidden">
      <div className="container-x py-20 lg:py-28">
        <div className="mx-auto max-w-[760px] text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#34F5C5]">
            What changes
          </p>
          <h2 className="mt-5 text-[34px] font-medium leading-[1.05] tracking-[-0.04em] text-white sm:text-[46px]">
            The same portfolio, run a different way.
          </h2>
        </div>
      </div>

      <div className="relative overflow-hidden pb-4">
        <div
          ref={trackRef}
          className="m-bleed m-scroll-x flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth"
        >
          {quotes.map((item, index) => (
            <figure
              key={item.name}
              data-quote-card
              className={cn(
                "m-card flex w-[320px] shrink-0 snap-center flex-col justify-between p-7 transition-all duration-500 ease-expo sm:w-[420px] lg:w-[520px] lg:p-8",
                index === active
                  ? "border-[#34F5C5]/45 bg-[#34F5C5]/[0.07]"
                  : "opacity-40",
              )}
            >
              <div>
                <span className="block text-[44px] font-medium leading-none text-[#34F5C5]">“</span>
                <blockquote className="mt-2 text-[15px] leading-7 text-white/85 lg:text-[16px] lg:leading-8">
                  {item.quote}
                </blockquote>
              </div>
              <figcaption className="mt-7 border-t border-white/10 pt-5">
                <p className="text-[13.5px] font-semibold text-white">{item.name}</p>
                <p className="mt-0.5 text-[12px] text-white/50">{item.role}</p>
                <p className="mt-3 text-[12.5px] font-semibold text-[#34F5C5]">{item.metric}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      <div className="container-x mt-8 flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={atStart}
          aria-label="Previous quote"
          className="grid size-10 place-items-center rounded-full border border-white/15 text-white/70 transition-colors hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
        >
          <ArrowLeft className="size-4" />
        </button>

        <div className="flex items-center gap-2">
          {quotes.map((item, index) => (
            <button
              key={item.name}
              type="button"
              onClick={() => centreOn(index)}
              aria-label={`Go to quote ${index + 1}`}
              aria-current={index === active}
              className={cn(
                "size-2 rounded-full transition-all duration-300",
                index === active ? "scale-125 bg-[#34F5C5]" : "bg-white/25 hover:bg-white/45",
              )}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => step(1)}
          disabled={atEnd}
          aria-label="Next quote"
          className="grid size-10 place-items-center rounded-full border border-white/15 text-white/70 transition-colors hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-25"
        >
          <ArrowRight className="size-4" />
        </button>
      </div>
    </section>
  )
}
