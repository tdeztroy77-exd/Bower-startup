"use client"

import { useEffect, useState } from "react"

type OfferDetails = {
  offer_id: string
  application_reference: string
  property: { name: string; address: string; city: string; county: string; country: string }
  unit: { unit_code: string; name: string }
  rent_amount: number
  deposit_amount: number
  other_fees: Array<{ label: string; amount: number }>
  currency: string
  lease_start_date: string
  lease_end_date: string | null
  expires_at: string
  terms: { summary: string; special_conditions?: string; payment_instructions?: string; additional_terms?: string }
}

const ACCEPTANCE_CONSENT_VERSION = "rental-offer-acceptance-v1"

export default function OfferResponseForm() {
  const [token, setToken] = useState("")
  const [details, setDetails] = useState<OfferDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [message, setMessage] = useState("")
  const [complete, setComplete] = useState(false)

  useEffect(() => {
    const fragment = window.location.hash.slice(1)
    window.history.replaceState(null, "", window.location.pathname)
    if (!/^[A-Za-z0-9_-]{43}$/.test(fragment)) {
      setMessage("This offer link is invalid or has expired.")
      setLoading(false)
      return
    }
    setToken(fragment)
    void loadOffer(fragment)
  }, [])

  async function loadOffer(value: string) {
    try {
      const response = await fetch("/api/public/application-offers/details", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: value }),
        cache: "no-store",
      })
      const result = await response.json()
      if (!response.ok) {
        setMessage(response.status === 410 ? "This offer link is invalid, expired or has already been used." : "Offer details are temporarily unavailable.")
        return
      }
      setDetails(result as OfferDetails)
    } catch {
      setMessage("Offer details are temporarily unavailable. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  async function respond(decision: "accept" | "decline") {
    if (!token || (decision === "accept" && !acceptedTerms)) {
      setMessage("Please review the offer and confirm acceptance before continuing.")
      return
    }
    setSubmitting(true)
    setMessage("")
    try {
      const response = await fetch("/api/public/application-offers/respond", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          decision,
          ...(decision === "accept" ? { acceptance_consent_version: ACCEPTANCE_CONSENT_VERSION } : {}),
        }),
        cache: "no-store",
      })
      const result = await response.json()
      if (!response.ok) {
        setMessage(response.status === 410 ? "This offer link is invalid, expired or already used." : "Your response could not be recorded. Please try again.")
        return
      }
      setComplete(true)
      setToken("")
      setMessage(result.status === "offer_accepted"
        ? "Your acceptance has been recorded. Bower will be in touch about the next steps."
        : "Your decision has been recorded.")
    } catch {
      setMessage("Your response could not be recorded. Check your connection and try again.")
    } finally {
      setSubmitting(false)
    }
  }

  const money = (value: number) => `${details?.currency ?? "KES"} ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  return (
    <main className="min-h-screen bg-white text-zinc-950">
      <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-8 sm:px-8">
        <header className="border-b border-zinc-200 pb-5">
          <span className="text-xl font-semibold tracking-tight">Bower</span>
        </header>
        <section className="flex-1 py-12 sm:py-16">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">Rental offer</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Review your offer</h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-zinc-600">
            Review the rental terms below. You can accept or decline this offer before its expiry.
          </p>

          {loading ? (
            <div className="mt-10 border-t border-zinc-200 pt-6 text-sm text-zinc-600">Loading offer…</div>
          ) : complete ? (
            <div className="mt-10 border-t border-zinc-200 pt-6" role="status">
              <h2 className="text-lg font-semibold">Response recorded</h2>
              <p className="mt-2 text-sm leading-6 text-zinc-600">{message}</p>
            </div>
          ) : !details ? (
            <div className="mt-10 border-t border-zinc-200 pt-6 text-sm text-zinc-700" role="alert">
              <p>{message}</p>
              {token && <button type="button" onClick={() => { setLoading(true); setMessage(""); void loadOffer(token) }} className="mt-4 rounded-md border border-zinc-300 px-4 py-2 font-semibold">Try again</button>}
            </div>
          ) : (
            <div className="mt-10 space-y-8 border-t border-zinc-200 pt-8">
              <section>
                <h2 className="text-lg font-semibold">{details.property.name}</h2>
                <p className="mt-1 text-sm text-zinc-600">
                  {[details.property.address, details.property.city, details.property.county, details.property.country].filter(Boolean).join(", ")}
                </p>
                <p className="mt-2 text-sm font-medium">
                  {[details.unit.unit_code, details.unit.name].filter(Boolean).join(" · ")}
                </p>
                <p className="mt-1 text-xs text-zinc-500">Reference {details.application_reference}</p>
              </section>

              <section className="border-y border-zinc-200 py-6">
                <h2 className="text-base font-semibold">Financial terms</h2>
                <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div><dt className="text-xs text-zinc-500">Monthly rent</dt><dd className="mt-1 text-lg font-semibold">{money(details.rent_amount)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Security deposit</dt><dd className="mt-1 text-lg font-semibold">{money(details.deposit_amount)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Lease starts</dt><dd className="mt-1 text-sm">{details.lease_start_date}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Lease ends</dt><dd className="mt-1 text-sm">{details.lease_end_date ?? "Open-ended"}</dd></div>
                </dl>
                {details.other_fees.length > 0 && (
                  <div className="mt-6">
                    <h3 className="text-sm font-semibold">Additional fees</h3>
                    <ul className="mt-2 space-y-2">
                      {details.other_fees.map((fee, index) => (
                        <li key={index} className="flex justify-between gap-4 text-sm">
                          <span>{fee.label}</span><span className="font-medium">{money(fee.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="text-base font-semibold">Offer terms</h2>
                <p className="whitespace-pre-wrap text-sm leading-7 text-zinc-700">{details.terms.summary}</p>
                {details.terms.special_conditions && <p className="whitespace-pre-wrap text-sm leading-7 text-zinc-700">{details.terms.special_conditions}</p>}
                {details.terms.payment_instructions && <p className="whitespace-pre-wrap text-sm leading-7 text-zinc-700">{details.terms.payment_instructions}</p>}
                {details.terms.additional_terms && <p className="whitespace-pre-wrap text-sm leading-7 text-zinc-700">{details.terms.additional_terms}</p>}
              </section>

              <p className="text-xs text-zinc-500">Offer expires {new Date(details.expires_at).toLocaleString()}</p>

              <label className="flex items-start gap-3 border-t border-zinc-200 pt-6 text-sm leading-6">
                <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="mt-1" />
                <span>I have reviewed these terms and agree to accept this rental offer.</span>
              </label>

              <div className="flex flex-wrap gap-3">
                <button type="button" disabled={submitting} onClick={() => respond("accept")} className="rounded-md bg-zinc-950 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
                  {submitting ? "Submitting…" : "Accept offer"}
                </button>
                <button type="button" disabled={submitting} onClick={() => respond("decline")} className="rounded-md border border-zinc-300 px-5 py-3 text-sm font-semibold text-zinc-800 disabled:opacity-50">
                  Decline offer
                </button>
              </div>
            </div>
          )}
          {message && !complete && details && <p className="mt-5 text-sm text-red-700" role="alert">{message}</p>}
        </section>
      </div>
    </main>
  )
}
