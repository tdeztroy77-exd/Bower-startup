"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Layers } from "lucide-react"

type Space = { id: string; name: string; description: string | null; created_at: string }

export function SpacesManager({ initial }: { initial: Space[] }) {
  const [spaces, setSpaces] = useState<Space[]>(initial)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)

  async function create() {
    if (!name.trim()) return
    setBusy(true)
    const res = await fetch("/api/spaces", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.space) setSpaces((prev) => [data.space, ...prev])
    setName("")
    setBusy(false)
  }

  async function remove(id: string) {
    if (!confirm("Delete this space?")) return
    const res = await fetch(`/api/spaces/${id}`, { method: "DELETE" })
    if (res.ok) setSpaces((prev) => prev.filter((s) => s.id !== id))
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 px-5 py-4">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New space name" />
        <Button size="sm" className="rounded-lg" onClick={create} disabled={busy || !name.trim()}>Create</Button>
      </div>
      {spaces.length === 0 ? (
        <div className="px-5 py-4"><EmptyBlock icon={Layers} title="No spaces yet" description="Create your first space." /></div>
      ) : (
        <div className="divide-y divide-border/60">
          {spaces.map((s) => (
            <div key={s.id} className="flex items-center justify-between px-5 py-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">{s.name}</p>
                {s.description ? <p className="text-[12px] text-muted-foreground">{s.description}</p> : null}
              </div>
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(s.id)}>Delete</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}