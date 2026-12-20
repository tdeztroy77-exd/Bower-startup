"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { ClipboardList } from "lucide-react"

type Log = { action: string; target_type: string | null; target_id: string | null; created_at: string }

export function AuditLogsManager({ initial, initialHasMore = false }: { initial: Log[]; initialHasMore?: boolean }) {
  const [logs, setLogs] = useState<Log[]>(initial)
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [loadingMore, setLoadingMore] = useState(false)

  async function loadMore() {
    if (!hasMore || loadingMore || logs.length === 0) return
    setLoadingMore(true)
    const cursor = logs[logs.length - 1].created_at
    const res = await fetch(`/api/audit-logs?cursor=${encodeURIComponent(cursor)}&limit=20`)
    const data = await res.json().catch(() => ({}))
    if (res.ok) {
      const next = data.logs ?? []
      setLogs((prev) => [...prev, ...next])
      setHasMore(Boolean(data.nextCursor))
    }
    setLoadingMore(false)
  }

  const exportBar = (
    <div className="flex gap-2 px-5 py-3">
      <a href="/api/audit-logs/export?format=csv" className="text-[12px] text-muted-foreground underline">Export CSV</a>
      <a href="/api/audit-logs/export?format=json" className="text-[12px] text-muted-foreground underline">Export JSON</a>
    </div>
  )

  if (logs.length === 0) {
    return <div><div className="px-5 py-3 flex gap-2"><a href="/api/audit-logs/export?format=csv" className="text-[12px] text-muted-foreground underline">Export CSV</a><a href="/api/audit-logs/export?format=json" className="text-[12px] text-muted-foreground underline">Export JSON</a></div><div className="px-5 py-4"><EmptyBlock icon={ClipboardList} title="No admin actions recorded yet" description="Actions will appear here." /></div></div>
  }

  return (
    <div>
      {exportBar}
      <div className="divide-y divide-border/60">
      {logs.map((log, i) => (
        <div key={i} className="flex items-center justify-between px-5 py-3">
          <div>
            <p className="text-[13.5px] font-medium text-foreground">{log.action}</p>
            <p className="text-[12px] text-muted-foreground">{log.target_type || ""}{log.target_id ? ` · ${log.target_id}` : ""}</p>
          </div>
          <span className="text-[11px] text-muted-foreground">{new Date(log.created_at).toLocaleString()}</span>
        </div>
      ))}
      {hasMore ? (
        <div className="px-5 py-3">
          <Button variant="outline" size="sm" className="rounded-lg bg-card" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading..." : "Load more"}
          </Button>
        </div>
      ) : null}
      </div>
    </div>
  )
}
