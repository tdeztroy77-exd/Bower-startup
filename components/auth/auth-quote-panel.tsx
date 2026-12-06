const testimonial = {
  quote:
    "The month used to end with two days of copying figures. Now the statement is already waiting when I sit down.",
  handle: "@kettle_and_keys",
  role: "Property manager, Nairobi",
}

export function AuthQuotePanel() {
  return (
    <aside className="hidden flex-col justify-center border-l border-border bg-muted px-16 py-20 lg:flex">
      <figure className="mx-auto max-w-xl">
        <span aria-hidden="true" className="block text-7xl font-semibold leading-none text-primary">
          &ldquo;
        </span>
        <blockquote className="mt-4 text-balance text-3xl font-medium leading-tight tracking-tight text-foreground">
          {testimonial.quote}
        </blockquote>
        <figcaption className="mt-8 flex flex-col gap-1 text-sm">
          <span className="font-semibold text-foreground">{testimonial.handle}</span>
          <span className="text-muted-foreground">{testimonial.role}</span>
        </figcaption>
      </figure>
    </aside>
  )
}
