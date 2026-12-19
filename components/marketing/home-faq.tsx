"use client"

import Link from "next/link"
import { ArrowRight, Plus } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"

type FaqItem = { q: string; a: string }

/**
 * The FAQ in two ruled columns of white pill rows, the Proxera way: five
 * questions on the left, five on the right, one open at a time.
 */
export function HomeFaq({ items }: { items: FaqItem[] }) {
  const half = Math.ceil(items.length / 2)
  const columns = [items.slice(0, half), items.slice(half)]
  let counter = 0

  return (
    <div className="mx-auto max-w-[1060px]">
      <div className="mx-auto max-w-[680px] text-center">
        <p className="m-eyebrow">A few useful answers</p>
        <h2 className="mt-4 m-h2 text-ink">
          Property questions, <strong>answered clearly.</strong>
        </h2>
        <p className="mt-5 m-lead text-muted-foreground">
          Straightforward answers about running your properties with Bower.
        </p>
      </div>

      <Accordion
        type="single"
        collapsible
        className="mt-12 grid grid-cols-1 items-start gap-x-4 gap-y-2.5 md:grid-cols-2"
      >
        {columns.map((column, columnIndex) => (
          <div key={columnIndex} className="space-y-2.5">
            {column.map((item) => {
              const index = counter++
              return (
                <AccordionItem
                  key={item.q}
                  value={`faq-${index}`}
                  className="rounded-[14px] border border-border/60 bg-white px-5 sm:px-6"
                >
                  <AccordionTrigger className="group gap-5 py-4 text-left m-small font-medium leading-6 text-ink no-underline hover:no-underline [&>svg]:hidden">
                    <span>{item.q}</span>
                    <span className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-200 group-data-[state=open]:text-[var(--m-green)]">
                      <Plus className="size-4 transition-transform duration-200 group-data-[state=open]:rotate-45" />
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="max-w-[52ch] pb-5 pr-6 m-small leading-7 text-muted-foreground">
                    {item.a}
                  </AccordionContent>
                </AccordionItem>
              )
            })}
          </div>
        ))}
      </Accordion>

      <div className="mt-8 text-center">
        <Link
          href="/help"
          className="inline-flex items-center gap-2 m-small font-semibold text-[var(--m-green)] underline-offset-4 transition-colors hover:text-ink hover:underline"
        >
          Visit the Bower help centre <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </div>
  )
}
