"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Zap } from "lucide-react"
import { AUTOMATION_TRIGGERS } from "@/lib/automations/triggers"

type Automation = {
  id: string
  name: string
  trigger_event: string
  action_type: string
  config?: Record<string, unknown> | null
  enabled: boolean
}

const TRIGGER_LABEL = new Map<string, string>(AUTOMATION_TRIGGERS.map((trigger) => [trigger.value, trigger.label]))

export function AutomationsManager() {
  const [items, setItems] = useState<Automation[]>([])
  const [name, setName] = useState("")
  const [trigger, setTrigger] = useState("maintenance.created")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch("/api/automations")
    const data = await res.json().catch(() => ({}))
    if (res.ok) setItems(data.automations ?? [])
  }

  useEffect(() => { void load() }, [])

  async function create() {
    if (!name.trim()) return
    setBusy(true)
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        trigger_event: trigger,
        action_type: "notify",
        config: message.trim() ? { message: message.trim() } : {},
      }),
    })
    if (res.ok) {
      setName("")
      setMessage("")
      await load()
    }
    setBusy(false)
  }

  async function toggle(id: string, enabled: boolean) {
    await fetch(`/api/automations/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled }),
    })
    await load()
  }

  async function remove(id: string) {
    await fetch(`/api/automations/${id}`, { method: "DELETE" })
    await load()
  }

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Automation name" className="max-w-[200px]" />
        <Select value={trigger} onValueChange={setTrigger}>
          <SelectTrigger className="w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {AUTOMATION_TRIGGERS.map((item) => (
              <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Notification message (optional)"
          className="max-w-[240px]"
        />
        <Button size="sm" className="rounded-lg" onClick={create} disabled={busy || !name.trim()}>Add</Button>
      </div>
      <p className="text-[11.5px] leading-5 text-muted-foreground">
        Each rule sends an in-app notification and appears in the audit log when its trigger happens in the workspace.
      </p>
      {items.length === 0 ? (
        <EmptyBlock icon={Zap} title="No automations yet" description="Create a rule to get started." />
      ) : (
        <div className="divide-y divide-border/60">
          {items.map((a) => (
            <div key={a.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-[13.5px] font-medium text-foreground">{a.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {TRIGGER_LABEL.get(a.trigger_event) || a.trigger_event} → send notification
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => toggle(a.id, !a.enabled)}>
                  {a.enabled ? "Disable" : "Enable"}
                </Button>
                <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(a.id)}>Delete</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
