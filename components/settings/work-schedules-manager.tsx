"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Calendar } from "lucide-react"

type Schedule = { id: string; name: string; days: string[]; start_time: string | null; end_time: string | null; timezone: string | null }

export function WorkSchedulesManager() {
  const [items, setItems] = useState<Schedule[]>([])
  const [name, setName] = useState("")
  const [start, setStart] = useState("09:00")
  const [end, setEnd] = useState("17:00")
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch("/api/work-schedules")
    const data = await res.json().catch(() => ({}))
    if (res.ok) setItems(data.schedules ?? [])
  }

  useEffect(() => { void load() }, [])

  async function add() {
    setBusy(true)
    const res = await fetch("/api/work-schedules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, start_time: start, end_time: end, days: ["mon", "tue", "wed", "thu", "fri"] }),
    })
    if (res.ok) {
      setName("")
      await load()
    }
    setBusy(false)
  }

  async function remove(id: string) {
    await fetch(`/api/work-schedules/${id}`, { method: "DELETE" })
    await load()
  }

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Schedule name" className="max-w-[200px]" />
        <Input value={start} onChange={(e) => setStart(e.target.value)} placeholder="start" className="max-w-[100px]" />
        <Input value={end} onChange={(e) => setEnd(e.target.value)} placeholder="end" className="max-w-[100px]" />
        <Button size="sm" className="rounded-lg" onClick={add} disabled={busy || !name.trim()}>Add</Button>
      </div>
      {items.length === 0 ? (
        <EmptyBlock icon={Calendar} title="No work schedules yet" description="Create a schedule to get started." />
      ) : (
        <div className="divide-y divide-border/60">
          {items.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-[13.5px] font-medium text-foreground">{s.name}</p>
                <p className="text-[11px] text-muted-foreground">{s.start_time} – {s.end_time} · {(s.days || []).join(", ")}</p>
              </div>
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(s.id)}>Delete</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
