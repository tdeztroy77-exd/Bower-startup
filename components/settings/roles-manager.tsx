"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { Users } from "lucide-react"
import { StatusPill } from "@/components/dashboard/status-pill"

type Member = { id: string; name: string | null; email: string | null; role: string; status: string | null; job_title: string | null; avatar_url: string | null }

const ROLES = ["admin", "manager", "agent", "accountant", "viewer"]

export function RolesManager({ initial }: { initial: Member[] }) {
  const [members, setMembers] = useState<Member[]>(initial)

  async function changeRole(id: string, role: string) {
    const res = await fetch(`/api/team-members/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.member) {
      setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, role: data.member.role } : m)))
    }
  }

  if (members.length === 0) {
    return <div className="px-5 py-4"><EmptyBlock icon={Users} title="No team members found" description="No team members for this workspace." /></div>
  }

  return (
    <div className="divide-y divide-border/60">
      {members.map((m) => (
        <div key={m.id} className="flex items-center justify-between px-5 py-3 gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar className="size-8 shrink-0">
              {m.avatar_url ? <AvatarImage src={m.avatar_url} alt="" /> : null}
              <AvatarFallback className="bg-secondary text-[11px] font-semibold text-primary">
                {(m.name || m.email || "?").trim().charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-foreground">{m.name || m.email}</p>
              <p className="text-[12px] text-muted-foreground">{m.job_title || m.role} · {m.status || "active"}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Select defaultValue={m.role} onValueChange={(v) => void changeRole(m.id, v)}>
              <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
            <StatusPill tone="neutral" dot>{m.role}</StatusPill>
          </div>
        </div>
      ))}
    </div>
  )
}
