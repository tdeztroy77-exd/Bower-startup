"use client"

import { useEffect, useState, type FormEvent } from "react"

type Props = { token?: string }
type Consent = "undecided" | "yes" | "no"

export default function ReferenceResponseForm({ token = "" }: Props) {
  const [activeToken, setActiveToken] = useState(token)
  const [consent, setConsent] = useState<Consent>("undecided")
  const [relationshipConfirmed, setRelationshipConfirmed] = useState<"yes" | "no" | "">("")
  const [relationshipDuration, setRelationshipDuration] = useState("")
  const [paymentHistory, setPaymentHistory] = useState("")
  const [tenancyPeriod, setTenancyPeriod] = useState("")
  const [reasonForLeaving, setReasonForLeaving] = useState("")
  const [additionalComments, setAdditionalComments] = useState("")
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [complete, setComplete] = useState(false)

  useEffect(() => {
    // The bearer token is carried in the URL fragment, never sent to the server,
    // then removed from the address bar and kept only in component memory.
    const fragment = window.location.hash.slice(1)
    if (fragment) setActiveToken(fragment)
    window.history.replaceState(null, "", window.location.pathname)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage("")
    if (!/^[A-Za-z0-9_-]{43}$/.test(activeToken)) {
      setMessage("This reference link is invalid or has expired.")
      return
    }
    if (consent === "undecided") {
      setMessage("Please choose whether you consent to provide a reference.")
      return
    }
    if (consent === "yes" && relationshipConfirmed === "") {
      setMessage("Please confirm whether the relationship details are accurate.")
      return
    }

    setLoading(true)
    try {
      const response = await fetch("/api/public/application-references/respond", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: activeToken,
          consent: consent === "yes",
          consent_version: "reference-response-v1",
          ...(consent === "yes" ? {
            response: {
              relationship_confirmed: relationshipConfirmed === "yes",
              relationship_duration: relationshipDuration,
              payment_history: paymentHistory,
              tenancy_period: tenancyPeriod,
              reason_for_leaving: reasonForLeaving,
              additional_comments: additionalComments,
            },
          } : {}),
        }),
      })
      if (!response.ok) {
        setMessage(response.status === 410
          ? "This reference link is invalid, expired or has already been used."
          : "We could not submit your response. Please try again.")
        return
      }
      setComplete(true)
    } catch {
      setMessage("We could not submit your response. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-white text-zinc-950">
      <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-8 sm:px-8">
        <header className="border-b border-zinc-200 pb-5">
          <span className="text-xl font-semibold tracking-tight">Bower</span>
        </header>

        <section className="flex-1 py-12 sm:py-16">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">Rental reference</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Reference response</h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-zinc-600">
            Someone has asked you to provide a rental reference. You can consent to respond or decline.
            Your decision is recorded securely.
          </p>

          {!activeToken ? (
            <div className="mt-10 border-t border-zinc-200 pt-6 text-sm text-zinc-700" role="alert">
              This reference link is invalid or has expired.
            </div>
          ) : complete ? (
            <div className="mt-10 border-t border-zinc-200 pt-6">
              <h2 className="text-lg font-semibold">Thank you</h2>
              <p className="mt-2 text-sm leading-6 text-zinc-600">
                Your decision has been recorded. You can close this page.
              </p>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-10 space-y-9 border-t border-zinc-200 pt-8">
              <fieldset className="space-y-4">
                <legend className="text-base font-semibold">Do you consent to provide this reference?</legend>
                <p className="text-sm leading-6 text-zinc-600">
                  You may decline. If you decline, no reference details are requested or submitted.
                </p>
                <div className="flex flex-wrap gap-6">
                  <label className="inline-flex items-center gap-2 text-sm">
                    <input type="radio" name="consent" checked={consent === "yes"} onChange={() => setConsent("yes")} />
                    I consent
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm">
                    <input type="radio" name="consent" checked={consent === "no"} onChange={() => setConsent("no")} />
                    I decline
                  </label>
                </div>
              </fieldset>

              {consent === "yes" && (
                <div className="space-y-7 border-t border-zinc-200 pt-7">
                  <fieldset className="space-y-3">
                    <legend className="text-sm font-semibold">Is the rental or professional relationship being described accurate?</legend>
                    <div className="flex gap-6">
                      <label className="inline-flex items-center gap-2 text-sm">
                        <input type="radio" name="relationship" checked={relationshipConfirmed === "yes"} onChange={() => setRelationshipConfirmed("yes")} />
                        Yes
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm">
                        <input type="radio" name="relationship" checked={relationshipConfirmed === "no"} onChange={() => setRelationshipConfirmed("no")} />
                        No
                      </label>
                    </div>
                  </fieldset>

                  <div className="grid gap-6 sm:grid-cols-2">
                    <label className="block text-sm font-medium">
                      How long have you known or worked with the applicant?
                      <input value={relationshipDuration} onChange={(e) => setRelationshipDuration(e.target.value)} maxLength={200} className="mt-2 w-full rounded-md border border-zinc-300 px-3 py-2.5 font-normal outline-none focus:border-zinc-900" />
                    </label>
                    <label className="block text-sm font-medium">
                      Reference period
                      <input value={tenancyPeriod} onChange={(e) => setTenancyPeriod(e.target.value)} maxLength={200} placeholder="e.g. Jan 2023 – Dec 2024" className="mt-2 w-full rounded-md border border-zinc-300 px-3 py-2.5 font-normal outline-none focus:border-zinc-900" />
                    </label>
                  </div>

                  <label className="block text-sm font-medium">
                    Payment history
                    <select value={paymentHistory} onChange={(e) => setPaymentHistory(e.target.value)} className="mt-2 w-full rounded-md border border-zinc-300 bg-white px-3 py-2.5 font-normal outline-none focus:border-zinc-900">
                      <option value="">Select an option</option>
                      <option value="on_time">Usually on time</option>
                      <option value="late">Sometimes late</option>
                      <option value="unknown">Not known</option>
                      <option value="not_applicable">Not applicable</option>
                    </select>
                  </label>

                  <label className="block text-sm font-medium">
                    Reason for leaving or ending the relationship
                    <textarea value={reasonForLeaving} onChange={(e) => setReasonForLeaving(e.target.value)} maxLength={2000} rows={3} className="mt-2 w-full rounded-md border border-zinc-300 px-3 py-2.5 font-normal outline-none focus:border-zinc-900" />
                  </label>

                  <label className="block text-sm font-medium">
                    Additional comments
                    <textarea value={additionalComments} onChange={(e) => setAdditionalComments(e.target.value)} maxLength={2000} rows={4} className="mt-2 w-full rounded-md border border-zinc-300 px-3 py-2.5 font-normal outline-none focus:border-zinc-900" />
                  </label>
                </div>
              )}

              {message && <p className="text-sm text-red-700" role="alert">{message}</p>}

              <div className="border-t border-zinc-200 pt-6">
                <button type="submit" disabled={loading} className="inline-flex min-h-11 items-center justify-center rounded-md bg-zinc-950 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">
                  {loading ? "Submitting…" : "Submit response"}
                </button>
                <p className="mt-4 text-xs leading-5 text-zinc-500">
                  This link can be used once. Do not forward it to anyone else.
                </p>
              </div>
            </form>
          )}
        </section>

        <footer className="border-t border-zinc-200 pt-5 text-xs text-zinc-500">
          Bower · Secure property management
        </footer>
      </div>
    </main>
  )
}
