"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Users } from "lucide-react"

type Team = { id: string; name: string; description: string | null; member_ids: string[]; created_at: string }
type Member = { id: string; name: string; email: string | null }

export function TeamManager({ initial, members }: { initial: Team[]; members: Member[] }) {
  const [teams, setTeams] = useState<Team[]>(initial)
  const [name, setName] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function create() {
    if (!name.trim()) return
    setBusy(true)
    const res = await fetch("/api/teams", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, member_ids: selected }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.team) setTeams((prev) => [data.team, ...prev])
    setName("")
    setSelected([])
    setBusy(false)
  }

  async function remove(id: string) {
    if (!confirm("Delete this team?")) return
    const res = await fetch(`/api/teams/${id}`, { method: "DELETE" })
    if (res.ok) setTeams((prev) => prev.filter((t) => t.id !== id))
  }

  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? "Unknown member"

  return (
    <div className="space-y-3">
      <div className="space-y-2 px-5 py-4">
        <div className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New team name" />
          <Button size="sm" className="rounded-lg" onClick={create} disabled={busy || !name.trim()}>Create</Button>
        </div>
        {members.length > 0 ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {members.map((m) => (
              <label key={m.id} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border/60 px-2 py-1 text-[12px] text-foreground">
                <input type="checkbox" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} />
                {m.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-muted-foreground">No workspace members yet. Add people in the People section first.</p>
        )}
      </div>
      {teams.length === 0 ? (
        <div className="px-5 py-4"><EmptyBlock icon={Users} title="No teams yet" description="Create your first team." /></div>
      ) : (
        <div className="divide-y divide-border/60">
          {teams.map((t) => (
            <div key={t.id} className="flex items-center justify-between px-5 py-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">{t.name}</p>
                {t.description ? <p className="text-[12px] text-muted-foreground">{t.description}</p> : null}
                <p className="text-[11px] text-muted-foreground">
                  {(t.member_ids || []).length === 0 ? "No members" : (t.member_ids || []).map(memberName).join(", ")}
                </p>
              </div>
              <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={() => remove(t.id)}>Delete</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
