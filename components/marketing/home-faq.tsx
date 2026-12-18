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

export function HomeFaq({ items }: { items: FaqItem[] }) {
  return (
    <div className="mx-auto max-w-[900px]">
      <div className="mx-auto max-w-[680px] text-center">
        <p className="eyebrow">A few useful answers</p>
        <h2 className="mt-4 m-h2 text-foreground">
          Property questions, <strong>answered clearly.</strong>
        </h2>
        <p className="mt-4 m-body leading-7 text-muted-foreground">
          Straightforward answers about running your properties with Bower.
        </p>
      </div>

      <Accordion type="single" collapsible className="mt-10 border-t border-border/70">
        {items.map((item, index) => (
          <AccordionItem
            key={item.q}
            value={`faq-${index}`}
            className="border-b border-border/70"
          >
            <AccordionTrigger className="group gap-5 py-5 text-left text-[14px] font-medium leading-6 text-foreground no-underline hover:no-underline sm:text-[15px] [&>svg]:hidden">
              <span>{item.q}</span>
              <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition-all duration-200 group-data-[state=open]:border-primary/30 group-data-[state=open]:bg-secondary group-data-[state=open]:text-primary">
                <Plus className="size-4 transition-transform duration-200 group-data-[state=open]:rotate-45" />
              </span>
            </AccordionTrigger>
            <AccordionContent className="pb-5 pr-12 text-[13px] leading-7 text-muted-foreground sm:text-[14px]">
              {item.a}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      <div className="mt-8 text-center">
        <Link href="/help" className="inline-flex items-center gap-2 text-[13px] font-semibold text-[var(--m-green)] transition-colors hover:text-ink">
          Visit the Bower help centre <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </div>
  )
}
