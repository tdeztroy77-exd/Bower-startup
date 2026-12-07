type AuthTestimonial = {
  quote: string
  handle: string
  role: string
}

type AuthQuotePanelProps = {
  testimonial: AuthTestimonial
  tone?: "sage" | "ink"
}

const toneClasses = {
  sage: {
    panel: "band-sage border-l border-border",
    mark: "text-primary",
    quote: "text-brand-ink",
    handle: "text-brand-ink",
    role: "text-brand-ink/70",
  },
  ink: {
    panel: "brand-sweep",
    mark: "text-brand-ink-accent",
    quote: "text-brand-ink-foreground",
    handle: "text-brand-ink-foreground",
    role: "text-brand-ink-muted",
  },
} as const

export function AuthQuotePanel({ testimonial, tone = "sage" }: AuthQuotePanelProps) {
  const styles = toneClasses[tone]

  return (
    <aside className={`hidden flex-col justify-center px-16 py-20 lg:flex ${styles.panel}`}>
      <figure className="mx-auto max-w-xl">
        <span aria-hidden="true" className={`block text-7xl font-semibold leading-none ${styles.mark}`}>
          &ldquo;
        </span>
        <blockquote className={`mt-4 text-balance text-3xl font-medium leading-tight tracking-tight ${styles.quote}`}>
          {testimonial.quote}
        </blockquote>
        <figcaption className="mt-8 flex flex-col gap-1 text-sm">
          <span className={`font-semibold ${styles.handle}`}>{testimonial.handle}</span>
          <span className={styles.role}>{testimonial.role}</span>
        </figcaption>
      </figure>
    </aside>
  )
}
