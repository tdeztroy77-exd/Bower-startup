"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Briefcase, Check, ChevronDown, Loader2, Settings, UserRound } from "lucide-react"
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

/** Top-bar workspace menu backed by the canonical workspaces API. */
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

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Switch workspace"
          className="group flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[var(--brand-ink)] text-[10px] font-semibold text-white">
            {initials}
          </span>
          <span
            title={label}
            className="line-clamp-2 max-w-[150px] whitespace-normal break-words text-left text-[13px] font-semibold leading-[1.15] tracking-[-0.01em] text-foreground sm:max-w-[240px]"
          >
            {label}
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Workspaces
        </DropdownMenuLabel>
        {workspaces.length === 0 ? (
          <p className="px-2 py-2 text-[12px] leading-5 text-muted-foreground">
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
                className={active ? "flex items-start gap-2.5 bg-muted/50" : "flex items-start gap-2.5"}
              >
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-secondary text-primary">
                  {workspace.type === "company" ? (
                    <Briefcase className="size-3.5" />
                  ) : (
                    <UserRound className="size-3.5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-foreground">
                    {workspace.name}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {workspace.type === "company" ? "Company workspace" : "Personal workspace"} · {workspace.role}
                  </span>
                </span>
                {busy ? (
                  <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-muted-foreground" />
                ) : active ? (
                  <Check className="mt-0.5 size-3.5 shrink-0 text-foreground" />
                ) : null}
              </DropdownMenuItem>
            )
          })
        )}
        {error ? (
          <p role="alert" className="px-2 py-1.5 text-[11.5px] leading-4 text-destructive">
            {error}
          </p>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/dashboard/settings?section=my-workspaces">
            <Settings className="size-4" />
            Manage workspaces
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/dashboard/company">
            <Briefcase className="size-4" />
            Open company workspace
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
