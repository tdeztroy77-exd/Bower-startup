export const BRAND = {
  product: "Bower",
  company: "Bower",
  legalName: "Bower",
  creator: "Bower",
  domain: "v0-bower-startup.vercel.app",
  siteUrl: "https://v0-bower-startup.vercel.app",
  tagline: "A quieter way to run rentals.",
  description:
    "Bower is the property workspace for landlords and agencies in Africa — rent, tenants, leases, maintenance, documents and reporting in one calm place.",
  supportEmail: "support@bower.app",
  supportPhone: "",
  supportPhoneHref: "",
} as const

export function supportMailto(subject: string, body: string) {
  return `mailto:${BRAND.supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
