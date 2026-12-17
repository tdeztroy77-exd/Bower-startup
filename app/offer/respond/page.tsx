import OfferResponseForm from "./offer-response-form"

export const dynamic = "force-dynamic"
export const revalidate = 0
export const metadata = {
  title: "Rental offer | Bower",
  description: "Review and respond to a rental offer securely.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default function OfferRespondPage() {
  return <OfferResponseForm />
}
