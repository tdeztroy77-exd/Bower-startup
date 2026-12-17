import ReferenceResponseForm from "./reference-response-form"

export const dynamic = "force-dynamic"
export const revalidate = 0
export const metadata = {
  title: "Reference response | Bower",
  description: "Submit a secure rental reference response.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

type PageProps = {
  searchParams: Promise<{ token?: string | string[] }>
}

export default async function ReferenceRespondPage({ searchParams }: PageProps) {
  const params = await searchParams
  const token = typeof params.token === "string" ? params.token : ""
  return <ReferenceResponseForm token={token} />
}
