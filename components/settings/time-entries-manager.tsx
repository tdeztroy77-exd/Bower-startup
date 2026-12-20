"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Clock } from "lucide-react"

type Entry = { id: string; description: string | null; started_at: string; ended_at: string | null; duration_minutes: number | null }

export function TimeEntriesManager() {
  const [entries, setEntries] = useState<Entry[]>([])
  const [desc, setDesc] = useState("")
  const [minutes, setMinutes] = useState("")
  const [busy, setBusy] = useState(false)

  async function load() {
    const res = await fetch("/api/time-entries")
    const data = await res.json().catch(() => ({}))
    if (res.ok) setEntries(data.entries ?? [])
  }

  useEffect(() => { void load() }, [])

  async function add() {
    setBusy(true)
    const res = await fetch("/api/time-entries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ description: desc, duration_minutes: minutes ? Number(minutes) : null }),
    })
    if (res.ok) {
      setDesc("")
      setMinutes("")
      await load()
    }
    setBusy(false)
  }

  async function remove(id: string) {
    await fetch(`/api/time-entries/${id}`, { method: "DELETE" })
    await load()
  }

  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap gap-2">
        <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" className="max-w-[220px]" />
        <Input value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="Minutes" className="max-w-[100px]" />
        <Button size="sm" className="rounded-lg" onClick={add} disabled={busy}>Add entry</Button>
      </div>
      {entries.length === 0 ? (
        <EmptyBlock icon={Clock} title="No time entries yet" description="Add your first entry." />
      ) : (
        <div className="divide-y divide-border/60">
          {entries.map((e) => (
            <div key={e.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-[13.5px] font-medium text-foreground">{e.description || "Untitled"}</p>
                <p className="text-[11px] text-muted-foreground">{e.duration_minutes ?? 0} min · {new Date(e.started_at).toLocaleString()}</p>
              </div>
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(e.id)}>Delete</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
