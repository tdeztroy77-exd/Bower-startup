"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Tag } from "lucide-react"

type TaskType = { id: string; name: string; created_at: string }

export function TaskTypesManager({ initial }: { initial: TaskType[] }) {
  const [items, setItems] = useState<TaskType[]>(initial)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)

  async function create() {
    if (!name.trim()) return
    setBusy(true)
    const res = await fetch("/api/task-types", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.task_type) setItems((prev) => [data.task_type, ...prev])
    setName("")
    setBusy(false)
  }

  async function remove(id: string) {
    if (!confirm("Delete this task type?")) return
    const res = await fetch(`/api/task-types/${id}`, { method: "DELETE" })
    if (res.ok) setItems((prev) => prev.filter((t) => t.id !== id))
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 px-5 py-4">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New task type" />
        <Button size="sm" className="rounded-lg" onClick={create} disabled={busy || !name.trim()}>Add</Button>
      </div>
      {items.length === 0 ? (
        <div className="px-5 py-4"><EmptyBlock icon={Tag} title="No task types yet" description="Add your first task type." /></div>
      ) : (
        <div className="divide-y divide-border/60">
          {items.map((t) => (
            <div key={t.id} className="flex items-center justify-between px-5 py-3">
              <p className="text-[13.5px] font-medium text-foreground">{t.name}</p>
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(t.id)}>Delete</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}