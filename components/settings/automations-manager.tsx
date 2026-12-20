"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Zap } from "lucide-react"

type Automation = { id: string; name: string; trigger_event: string; action_type: string; enabled: boolean }

export function AutomationsManager() {
  const [items, setItems] = useState<Automation[]>([])
  const [name, setName] = useState("")
  const [trigger, setTrigger] = useState("task.created")
  const [action, setAction] = useState("notify")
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
      body: JSON.stringify({ name, trigger_event: trigger, action_type: action }),
    })
    if (res.ok) {
      setName("")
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
        <Input value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="trigger_event" className="max-w-[160px]" />
        <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="action_type" className="max-w-[120px]" />
        <Button size="sm" className="rounded-lg" onClick={create} disabled={busy || !name.trim()}>Add</Button>
      </div>
      {items.length === 0 ? (
        <EmptyBlock icon={Zap} title="No automations yet" description="Create a rule to get started." />
      ) : (
        <div className="divide-y divide-border/60">
          {items.map((a) => (
            <div key={a.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-[13.5px] font-medium text-foreground">{a.name}</p>
                <p className="text-[11px] text-muted-foreground">{a.trigger_event} → {a.action_type}</p>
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
