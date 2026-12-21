"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { createClient } from "@/lib/supabase/client"

type AccountType = "paybill" | "till"

export function PaybillAccountForm() {
  const [properties, setProperties] = useState<{ id: string; name: string }[]>([])
  const [label, setLabel] = useState("")
  const [number, setNumber] = useState("")
  const [type, setType] = useState<AccountType>("paybill")
  const [propertyIds, setPropertyIds] = useState<string[]>([])

  // Paybill credentials
  const [initiatorUsername, setInitiatorUsername] = useState("")
  const [initiatorPassword, setInitiatorPassword] = useState("")
  const [nominatedPhone, setNominatedPhone] = useState("")

  // Till credentials
  const [headOfficeShortCode, setHeadOfficeShortCode] = useState("")
  const [storeShortCode, setStoreShortCode] = useState("")
  const [storeTillNumber, setStoreTillNumber] = useState("")
  const [consumerKey, setConsumerKey] = useState("")
  const [consumerSecret, setConsumerSecret] = useState("")
  const [passkey, setPasskey] = useState("")

  const [phone, setPhone] = useState("")
  const [amount, setAmount] = useState("10")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const [savedId, setSavedId] = useState("")

  useEffect(() => {
    createClient().from("properties").select("id, name").order("name").then(({ data }: { data: Array<{ id: string; name: string }> | null }) => setProperties(data || []))
  }, [])

  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("")
    const credentials = type === "paybill"
      ? {
          account_type: "Paybill",
          short_code: number,
          initiator_username: initiatorUsername,
          initiator_password: initiatorPassword,
          nominated_phone: nominatedPhone,
        }
      : {
          account_type: "Till (Hotspot)",
          head_office_short_code: headOfficeShortCode,
          store_short_code: storeShortCode,
          store_till_number: storeTillNumber,
          consumer_key: consumerKey,
          consumer_secret: consumerSecret,
          passkey,
          initiator_username: initiatorUsername,
          initiator_password: initiatorPassword,
          nominated_phone: nominatedPhone,
        }

    const response = await fetch("/api/paybill", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label, number, type, property_ids: propertyIds, credentials }),
    })
    const body = await response.json().catch(() => ({})); setBusy(false)
    if (!response.ok) return setMessage(body.error || "Could not save account")
    setSavedId(body.paybill.id); setMessage("Payment account saved.")
  }

  async function testPayment(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("")
    const response = await fetch("/api/paybill/test-payment", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paybill_id: savedId, phone, amount }) })
    const body = await response.json().catch(() => ({})); setBusy(false)
    setMessage(response.ok ? "Test payment request sent. Complete it on your phone, then check the payment feed." : body.error || "Could not start test payment")
  }

  return <div className="grid gap-4 lg:grid-cols-2">
    <Card><CardHeader><CardTitle>Add a payment account</CardTitle><CardDescription>Payment account details.</CardDescription></CardHeader><CardContent><form onSubmit={save} className="space-y-4">
      <div className="grid gap-2"><Label htmlFor="account-label">Label</Label><Input id="account-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Main rent account" required /></div>

      <div className="grid gap-2"><Label htmlFor="account-type">Mpesa Account Type</Label>
        <select id="account-type" value={type} onChange={(e) => setType(e.target.value as AccountType)} className="h-10 rounded-md border bg-background px-3 text-sm">
          <option value="paybill">Paybill</option>
          <option value="till">Till (Hotspot)</option>
        </select>
      </div>

      {type === "paybill" ? (
        <>
          <div className="grid gap-2"><Label htmlFor="account-number">Short Code</Label><Input id="account-number" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="e.g. 4060295" required /></div>
          <div className="grid gap-2"><Label htmlFor="initiator-username">Initiator Username</Label><Input id="initiator-username" value={initiatorUsername} onChange={(e) => setInitiatorUsername(e.target.value)} placeholder="e.g. tonymiio" /></div>
          <div className="grid gap-2"><Label htmlFor="initiator-password">Initiator Password</Label><Input id="initiator-password" type="password" value={initiatorPassword} onChange={(e) => setInitiatorPassword(e.target.value)} placeholder="Initiator password" /></div>
          <div className="grid gap-2"><Label htmlFor="nominated-phone">Nominated Phone Number</Label><Input id="nominated-phone" inputMode="tel" value={nominatedPhone} onChange={(e) => setNominatedPhone(e.target.value)} placeholder="e.g. 0712 345 678" /></div>
        </>
      ) : (
        <>
          <div className="grid gap-2"><Label htmlFor="head-office-shortcode">Head Office Short Code</Label><Input id="head-office-shortcode" inputMode="numeric" value={headOfficeShortCode} onChange={(e) => setHeadOfficeShortCode(e.target.value)} placeholder="e.g. 6469487" /></div>
          <div className="grid gap-2"><Label htmlFor="store-shortcode">Store Short Code</Label><Input id="store-shortcode" inputMode="numeric" value={storeShortCode} onChange={(e) => setStoreShortCode(e.target.value)} placeholder="e.g. 8718952" /></div>
          <div className="grid gap-2"><Label htmlFor="store-till-number">Store Till Number</Label><Input id="store-till-number" inputMode="numeric" value={storeTillNumber} onChange={(e) => setStoreTillNumber(e.target.value)} placeholder="e.g. 6469487" required /></div>
          <div className="grid gap-2"><Label htmlFor="account-number">Till Number</Label><Input id="account-number" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="e.g. 6469487" required /></div>
          <div className="grid gap-2"><Label htmlFor="consumer-key">Consumer Key</Label><Input id="consumer-key" value={consumerKey} onChange={(e) => setConsumerKey(e.target.value)} placeholder="Consumer key" /></div>
          <div className="grid gap-2"><Label htmlFor="consumer-secret">Consumer Secret</Label><Input id="consumer-secret" type="password" value={consumerSecret} onChange={(e) => setConsumerSecret(e.target.value)} placeholder="Consumer secret" /></div>
          <div className="grid gap-2"><Label htmlFor="passkey">Passkey</Label><Input id="passkey" type="password" value={passkey} onChange={(e) => setPasskey(e.target.value)} placeholder="Passkey" /></div>
          <div className="grid gap-2"><Label htmlFor="initiator-username">Initiator Username</Label><Input id="initiator-username" value={initiatorUsername} onChange={(e) => setInitiatorUsername(e.target.value)} placeholder="e.g. tonymiio" /></div>
          <div className="grid gap-2"><Label htmlFor="initiator-password">Initiator Password</Label><Input id="initiator-password" type="password" value={initiatorPassword} onChange={(e) => setInitiatorPassword(e.target.value)} placeholder="Initiator password" /></div>
          <div className="grid gap-2"><Label htmlFor="nominated-phone">Nominated Phone Number</Label><Input id="nominated-phone" inputMode="tel" value={nominatedPhone} onChange={(e) => setNominatedPhone(e.target.value)} placeholder="e.g. 0712 345 678" /></div>
        </>
      )}

      <fieldset className="grid gap-2"><legend className="text-sm font-medium">Properties served</legend>{properties.length ? properties.map((property) => <label key={property.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={propertyIds.includes(property.id)} onChange={() => setPropertyIds((ids) => ids.includes(property.id) ? ids.filter((id) => id !== property.id) : [...ids, property.id])} />{property.name}</label>) : <p className="text-xs text-muted-foreground">Add a property before connecting a payment account.</p>}</fieldset>
      <Button disabled={busy || propertyIds.length === 0}>{busy ? "Saving…" : "Save payment account"}</Button>
    </form></CardContent></Card>
    {savedId && <Card><CardHeader><CardTitle>Test the connection</CardTitle><CardDescription>Use a small amount and your own phone. Never ask tenants to test a live setup.</CardDescription></CardHeader><CardContent><form onSubmit={testPayment} className="space-y-4"><div className="grid gap-2"><Label htmlFor="test-phone">M-Pesa phone number</Label><Input id="test-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XXXXXXXX" required /></div><div className="grid gap-2"><Label htmlFor="test-amount">Amount in KES</Label><Input id="test-amount" type="number" min="1" max="100" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div><Button disabled={busy}>{busy ? "Sending…" : "Send test payment"}</Button></form></CardContent></Card>}
    {message && <p className="text-sm text-muted-foreground lg:col-span-2" role="status">{message}</p>}
  </div>
}
