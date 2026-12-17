import ReferenceResponseForm from "./reference-response-form"

export const dynamic = "force-dynamic"
export const revalidate = 0
export const metadata = {
  title: "Reference response | Bower",
  description: "Submit a secure rental reference response.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default function ReferenceRespondPage() {
  return <ReferenceResponseForm />
}
