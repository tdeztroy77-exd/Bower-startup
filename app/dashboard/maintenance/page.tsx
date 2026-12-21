"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useApiData } from "@/lib/hooks/use-api-data"
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  Wrench,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { StatCard } from "@/components/dashboard/stat-card"
import { StatusPill } from "@/components/dashboard/status-pill"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { apiFetch } from "@/lib/api/client"
import { cn, formatCurrency, formatDate, tenantName } from "@/lib/utils"

type PriorityTone = "danger" | "warning" | "info" | "neutral"
type StatusTone = "success" | "warning" | "info" | "neutral" | "brand"

interface MaintenanceRequestRow {
  id: string
  title: string | null
  description: string | null
  status: string | null
  priority: string | null
  category: string | null
  created_at: string | null
  scheduled_date: string | null
  estimated_cost: number | null
  contractor_name: string | null
  properties?: { name?: string | null; address?: string | null } | null
  property_units?: { unit_code?: string | null; name?: string | null } | null
  tenants?: { full_name?: string | null; first_name?: string | null; last_name?: string | null } | null
}

/** Urgent reads as an alarm, high as a caution, medium as information. */
function priorityTone(priority?: string | null): PriorityTone {
  switch ((priority || "").toLowerCase()) {
    case "urgent":
      return "danger"
    case "high":
      return "warning"
    case "medium":
      return "info"
    default:
      return "neutral"
  }
}

/** Status is a workflow position, not an error — `open` stays informational. */
function statusPillTone(status?: string | null): StatusTone {
  switch ((status || "").toLowerCase()) {
    case "completed":
      return "success"
    case "in_progress":
      return "brand"
    case "open":
      return "info"
    default:
      return "neutral"
  }
}

function statusLabel(status?: string | null) {
  return (status || "unknown").replace(/_/g, " ")
}

function RequestCard({ request }: { request: MaintenanceRequestRow }) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5 transition-colors hover:bg-secondary/40">
      <span
        className={cn(
          "h-8 w-1 shrink-0 rounded-full",
          request.status === "completed"
            ? "bg-success"
            : request.status === "in_progress"
              ? "bg-primary"
              : request.priority === "urgent"
                ? "bg-destructive"
                : "bg-warning",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="truncate text-[13px] font-semibold text-foreground">
            {request.title || "Untitled request"}
          </h3>
          <StatusPill tone={statusPillTone(request.status)} dot className="shrink-0">
            {statusLabel(request.status)}
          </StatusPill>
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {request.properties?.name || "No property linked"}
          {request.property_units?.unit_code ? ` · Unit ${request.property_units.unit_code}` : ""}
          {request.category ? ` · ${request.category}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <StatusPill tone={priorityTone(request.priority)}>{request.priority || "not set"}</StatusPill>
        <span className="text-[11px] tabular text-muted-foreground">{formatDate(request.created_at)}</span>
        {request.estimated_cost ? (
          <span className="text-[11px] font-medium tabular text-foreground">{formatCurrency(request.estimated_cost)}</span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button asChild variant="ghost" size="sm" className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground">
          <Link href={`/dashboard/maintenance/${request.id}`}>View</Link>
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground">
          <Link href={`/dashboard/maintenance/${request.id}/edit`}>Edit</Link>
        </Button>
      </div>
    </li>
  )
}

function RequestGrid({ requests }: { requests: MaintenanceRequestRow[] }) {
  return (
    <ul className="divide-y divide-border/60">
      {requests.map((request) => (
        <RequestCard key={request.id} request={request} />
      ))}
    </ul>
  )
}

export default function MaintenancePage() {
  const [maintenanceRequests, setMaintenanceRequests] = useState<MaintenanceRequestRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const fetchMaintenanceRequests = async () => {
      try {
        const data = await apiFetch<MaintenanceRequestRow[]>("/api/maintenance")
        setMaintenanceRequests(data || [])
      } catch (err: any) {
        console.error("[bower] fetch maintenance error", err)
        setError(err.message || "Failed to load maintenance requests")
      } finally {
        setLoading(false)
      }
    }
    fetchMaintenanceRequests()
  }, [])

  const openRequests = maintenanceRequests.filter((req: any) => req.status === "open")
  const inProgressRequests = maintenanceRequests.filter((req: any) => req.status === "in_progress")
  const completedRequests = maintenanceRequests.filter((req: any) => req.status === "completed")
  const urgentOpen = maintenanceRequests.filter(
    (req: any) =>
      (req.priority || "").toLowerCase() === "urgent" &&
      req.status !== "completed" &&
      req.status !== "cancelled",
  )

  const tabTriggerClass =
    "h-8 flex-none rounded-lg px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=active]:bg-secondary data-[state=active]:text-secondary-foreground data-[state=active]:shadow-none"

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Service"
        title="Maintenance"
        description="Work orders across your portfolio — triage by priority, track the fix, close the loop."
        actions={
          <Button asChild size="sm" className="rounded-lg">
            <Link href="/dashboard/maintenance/new">
              <Plus /> New request
            </Link>
          </Button>
        }
      />

      {error ? (
        <div className="rounded-xl border border-destructive/25 bg-destructive/[0.05] px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-[124px] animate-pulse bg-muted/40"
              />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-[236px] animate-pulse bg-muted/40"
              />
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="border-y border-border/60 bg-border/60 grid gap-px sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Open requests"
              value={openRequests.length}
              icon={Wrench}
              hint={openRequests.length === 0 ? "Nothing waiting" : "Awaiting assignment"}
            />
            <StatCard
              label="In progress"
              value={inProgressRequests.length}
              icon={Clock}
              hint={inProgressRequests.length === 0 ? "No work under way" : "Work under way"}
            />
            <StatCard
              label="Urgent"
              value={urgentOpen.length}
              icon={AlertTriangle}
              hint={urgentOpen.length === 0 ? "Nothing urgent" : "Open or in progress"}
            />
            <StatCard
              label="Completed"
              value={completedRequests.length}
              icon={CheckCircle2}
              hint={`${maintenanceRequests.length} requests logged`}
            />
          </div>

          <Tabs defaultValue="open" className="gap-4">
            <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-border/60 bg-transparent p-1">
              <TabsTrigger value="open" className={tabTriggerClass}>
                Open
                <span className="tabular text-[11px] opacity-70">{openRequests.length}</span>
              </TabsTrigger>
              <TabsTrigger value="in_progress" className={tabTriggerClass}>
                In progress
                <span className="tabular text-[11px] opacity-70">{inProgressRequests.length}</span>
              </TabsTrigger>
              <TabsTrigger value="completed" className={tabTriggerClass}>
                Completed
                <span className="tabular text-[11px] opacity-70">{completedRequests.length}</span>
              </TabsTrigger>
              <TabsTrigger value="all" className={tabTriggerClass}>
                All requests
                <span className="tabular text-[11px] opacity-70">{maintenanceRequests.length}</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="open">
              {openRequests.length > 0 ? (
                <RequestGrid requests={openRequests} />
              ) : (
                <Panel bodyClassName="p-0">
                  <EmptyBlock
                    icon={CheckCircle2}
                    title="No open requests"
                    description="Everything has been triaged. New requests land here the moment they are logged."
                    actionHref="/dashboard/maintenance/new"
                    actionLabel="Create request"
                  />
                </Panel>
              )}
            </TabsContent>

            <TabsContent value="in_progress">
              {inProgressRequests.length > 0 ? (
                <RequestGrid requests={inProgressRequests} />
              ) : (
                <Panel bodyClassName="p-0">
                  <EmptyBlock
                    icon={Clock}
                    title="Nothing in progress"
                    description="Requests you move into progress appear here with their contractor and schedule."
                  />
                </Panel>
              )}
            </TabsContent>

            <TabsContent value="completed">
              {completedRequests.length > 0 ? (
                <RequestGrid requests={completedRequests} />
              ) : (
                <Panel bodyClassName="p-0">
                  <EmptyBlock
                    icon={CheckCircle2}
                    title="No completed work yet"
                    description="Closed work orders are kept here with their final cost and completion date."
                  />
                </Panel>
              )}
            </TabsContent>

            <TabsContent value="all">
              {maintenanceRequests.length > 0 ? (
                <RequestGrid requests={maintenanceRequests} />
              ) : (
                <Panel bodyClassName="p-0">
                  <EmptyBlock
                    icon={Wrench}
                    title="No maintenance requests yet"
                    description="Maintenance requests."
                    actionHref="/dashboard/maintenance/new"
                    actionLabel="Create first request"
                  />
                </Panel>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  )
}
