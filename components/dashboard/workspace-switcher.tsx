"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowDownUp,
  Briefcase,
  Check,
  ChevronDown,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Plus,
  Settings,
  Sparkles,
  UserPlus,
  UserRound,
  UsersRound,
  Zap,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { apiFetch } from "@/lib/api/client"

export type WorkspaceOption = {
  id: string
  name: string
  type: "personal" | "company"
  role: string
}

type SubscriptionStatus = {
  is_active: boolean
  is_trialing: boolean
  trial_expired: boolean
  days_left: number
  plan: string | null
  plan_name: string | null
}

function planLabel(status: SubscriptionStatus | null): string {
  if (!status) return "Workspace"
  if (status.plan_name) return status.plan_name
  if (status.is_trialing && status.days_left > 0) {
    return `Trial · ${status.days_left} ${status.days_left === 1 ? "day" : "days"} left`
  }
  if (status.is_active) return "Active plan"
  return "No paid plan"
}

/** Workspace-level shortcuts shown in the "Manage" list of the workspace menu. */
const manageLinks = [
  {
    name: "Apps",
    href: "/dashboard/settings?section=integrations-apps",
    icon: LayoutGrid,
  },
  { name: "Templates", href: "/dashboard/templates", icon: LayoutTemplate },
  {
    name: "Automations",
    href: "/dashboard/settings?section=features-automations",
    icon: Zap,
  },
  {
    name: "Import & export",
    href: "/dashboard/settings?section=integrations-import-export",
    icon: ArrowDownUp,
  },
  { name: "Team & roles", href: "/dashboard/company", icon: UsersRound },
]

function useWorkspaceSwitch() {
  const router = useRouter()
  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function switchTo(workspaceId: string) {
    if (switchingId) return
    setSwitchingId(workspaceId)
    setError(null)
    try {
      await apiFetch("/api/workspaces/active", {
        method: "POST",
        body: { workspace_id: workspaceId },
      })
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch workspace")
    } finally {
      setSwitchingId(null)
    }
  }

  return { switchingId, error, switchTo }
}

/**
 * Top-bar workspace menu backed by the canonical workspaces API.
 *
 * The card holds the workspace identity, plan status, the upgrade action, quick
 * links, the real workspace list to switch between, and workspace-level tools.
 */
export function WorkspaceSwitcher({
  workspaces,
  activeWorkspaceId,
  label,
  initials,
}: {
  workspaces: WorkspaceOption[]
  activeWorkspaceId: string | null
  label: string
  initials: string
}) {
  const { switchingId, error, switchTo } = useWorkspaceSwitch()
  const [status, setStatus] = useState<SubscriptionStatus | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open || status) return
    let cancelled = false
    fetch("/api/subscription")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && data) setStatus(data as SubscriptionStatus)
      })
      .catch(() => {
        // The header still shows a neutral plan label if this read fails.
      })
    return () => {
      cancelled = true
    }
  }, [open, status])

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Switch workspace"
          aria-label={`Switch workspace: ${label}`}
          className="group flex min-w-0 items-center gap-1.5 rounded-full bg-muted/60 py-1 pl-1 pr-2 text-left transition-colors duration-150 ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:pr-2.5"
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[var(--brand-ink)] text-[10px] font-semibold text-white">
            {initials}
          </span>
          <span
            title={label}
            className="line-clamp-2 max-w-[130px] whitespace-normal break-words text-[13px] font-semibold leading-[1.15] tracking-[-0.01em] text-foreground sm:max-w-[220px]"
          >
            {label}
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-[transform,color] duration-150 ease-out group-data-[state=open]:rotate-180 group-hover:text-foreground" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        sideOffset={8}
        className="max-h-[calc(100vh-76px)] w-[292px] overflow-y-auto rounded-[14px] border-border/80 p-2 shadow-[var(--shadow-lift)]"
      >
        {/* Workspace identity and plan */}
        <div className="flex items-center gap-3 px-1.5 pb-3 pt-1">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[var(--brand-ink)] text-[13px] font-semibold text-white">
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-[14px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
              {label}
            </p>
            <p className="mt-0.5 truncate text-[11.5px] leading-4 text-muted-foreground">
              {planLabel(status)}
            </p>
          </div>
        </div>

        <DropdownMenuItem
          asChild
          className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-foreground px-3 text-[13px] font-semibold text-background hover:bg-foreground/90 focus:bg-foreground/90 focus:text-background"
        >
          <Link href="/dashboard/billing">
            <Sparkles className="size-3.5" strokeWidth={2} />
            Upgrade
          </Link>
        </DropdownMenuItem>

        <div className="mt-2 flex gap-2">
          <DropdownMenuItem
            asChild
            className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-muted/60 px-2 text-[12.5px] font-medium text-foreground hover:bg-muted focus:bg-muted focus:text-foreground"
          >
            <Link href="/dashboard/settings">
              <Settings className="size-3.5 text-muted-foreground" strokeWidth={1.9} />
              Settings
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            asChild
            className="flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-muted/60 px-2 text-[12.5px] font-medium text-foreground hover:bg-muted focus:bg-muted focus:text-foreground"
          >
            <Link href="/dashboard/company">
              <UserPlus className="size-3.5 text-muted-foreground" strokeWidth={1.9} />
              Invite users
            </Link>
          </DropdownMenuItem>
        </div>

        <DropdownMenuSeparator className="my-2.5 bg-border/70" />

        <DropdownMenuLabel className="px-1.5 pb-1 pt-0 text-[11px] font-medium tracking-normal text-muted-foreground">
          Workspaces
        </DropdownMenuLabel>
        {workspaces.length === 0 ? (
          <p className="px-1.5 py-2 text-[12px] leading-5 text-muted-foreground">
            No workspaces were found for this account yet. Open the company page to set one up.
          </p>
        ) : (
          workspaces.map((workspace) => {
            const active = workspace.id === activeWorkspaceId
            const busy = switchingId === workspace.id
            return (
              <DropdownMenuItem
                key={workspace.id}
                onSelect={(event) => {
                  event.preventDefault()
                  if (!active && switchingId === null) void switchTo(workspace.id)
                }}
                className={
                  active
                    ? "flex cursor-pointer items-start gap-2.5 rounded-lg px-1.5 py-2 focus:bg-muted/50"
                    : "flex cursor-pointer items-start gap-2.5 rounded-lg px-1.5 py-2 focus:bg-muted/60"
                }
              >
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-secondary text-primary">
                  {workspace.type === "company" ? (
                    <Briefcase className="size-3.5" strokeWidth={1.9} />
                  ) : (
                    <UserRound className="size-3.5" strokeWidth={1.9} />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-[1.3] text-foreground">
                    {workspace.name}
                  </span>
                  <span className="block truncate text-[11px] leading-4 text-muted-foreground">
                    {workspace.type === "company" ? "Company workspace" : "Personal workspace"} · {workspace.role}
                  </span>
                </span>
                {busy ? (
                  <Loader2 className="mt-1 size-3.5 shrink-0 animate-spin text-muted-foreground" />
                ) : active ? (
                  <Check className="mt-1 size-3.5 shrink-0 text-foreground" />
                ) : null}
              </DropdownMenuItem>
            )
          })
        )}
        {error ? (
          <p role="alert" className="px-1.5 py-1.5 text-[11.5px] leading-4 text-destructive">
            {error}
          </p>
        ) : null}

        <DropdownMenuSeparator className="my-2.5 bg-border/70" />

        <DropdownMenuLabel className="px-1.5 pb-1 pt-0 text-[11px] font-medium tracking-normal text-muted-foreground">
          Manage
        </DropdownMenuLabel>
        {manageLinks.map((item) => (
          <DropdownMenuItem
            key={item.name}
            asChild
            className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-2 text-[13px] font-medium text-foreground/85 focus:bg-muted/60 focus:text-foreground"
          >
            <Link href={item.href}>
              <item.icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.9} />
              {item.name}
            </Link>
          </DropdownMenuItem>
        ))}

        <DropdownMenuItem
          asChild
          className="mt-2 flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] font-medium text-foreground hover:bg-muted focus:bg-muted focus:text-foreground"
        >
          <Link href="/dashboard/company#create-workspace">
            <Plus className="size-3.5" strokeWidth={2} />
            Create Workspace
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Switch button used in the settings workspaces list. */
export function WorkspaceSwitchButton({ workspaceId }: { workspaceId: string }) {
  const { switchingId, error, switchTo } = useWorkspaceSwitch()

  return (
    <span className="inline-flex items-center gap-2">
      {error ? (
        <span role="alert" className="text-[11.5px] text-destructive">
          {error}
        </span>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="rounded-lg bg-card"
        disabled={switchingId !== null}
        onClick={() => void switchTo(workspaceId)}
      >
        {switchingId === workspaceId ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
        Switch
      </Button>
    </span>
  )
}
