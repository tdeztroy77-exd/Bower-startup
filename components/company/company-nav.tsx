"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { apiFetch } from "@/lib/api/client"

const SECTIONS = [
  { name: "People", href: "/dashboard/company", exact: true },
  { name: "Allocation", href: "/dashboard/company/allocation", exact: false },
  { name: "Chat", href: "/dashboard/company/chat", exact: false },
  { name: "Calendar", href: "/dashboard/company/calendar", exact: false },
  { name: "Management requests", href: "/dashboard/company/management-requests", exact: false },
]

type CompanyContextOption = { id: string; name: string; role: string }
type ActiveCompanyResponse = { activeCompanyId: string | null; workspaces: CompanyContextOption[] }

/** Company section navigation and the active company-workspace selector. */
export function CompanyNav({ className }: { className?: string }) {
  const pathname = usePathname()
  const router = useRouter()
  const [workspaces, setWorkspaces] = useState<CompanyContextOption[]>([])
  const [activeCompanyId, setActiveCompanyId] = useState("")
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    apiFetch<ActiveCompanyResponse>("/api/company/active")
      .then((result) => {
        if (!active) return
        setWorkspaces(result.workspaces ?? [])
        setActiveCompanyId(result.activeCompanyId ?? "")
      })
      .catch(() => {
        if (active) {
          setWorkspaces([])
          setActiveCompanyId("")
        }
      })
    return () => { active = false }
  }, [])

  async function switchWorkspace(companyId: string) {
    if (!companyId || companyId === activeCompanyId || switching) return
    setSwitching(true)
    setSwitchError(null)
    try {
      await apiFetch("/api/company/active", { method: "POST", body: { company_id: companyId } })
      setActiveCompanyId(companyId)
      router.refresh()
    } catch (error) {
      setSwitchError(error instanceof Error ? error.message : "Could not switch company workspace")
    } finally {
      setSwitching(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70">
      <nav
        aria-label="Company sections"
        className={cn("flex items-center gap-1 overflow-x-auto", className)}
      >
        {SECTIONS.map((section) => {
          const active = section.exact
            ? pathname === section.href
            : pathname === section.href || pathname.startsWith(section.href + "/")

          return (
            <Link
              key={section.href}
              href={section.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative whitespace-nowrap px-3.5 py-2.5 text-[13px] font-medium transition-colors duration-200",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                active
                  ? "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-[2px] after:rounded-full after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {section.name}
            </Link>
          )
        })}
      </nav>
      {workspaces.length > 1 ? (
        <label className="flex items-center gap-2 pb-1 text-xs text-muted-foreground">
          <span>Company workspace</span>
          <select
            aria-label="Active company workspace"
            value={activeCompanyId}
            disabled={switching}
            onChange={(event) => void switchWorkspace(event.target.value)}
            className="h-9 max-w-[220px] rounded-lg border border-input bg-background px-2 text-sm text-foreground"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name}
              </option>
            ))}
          </select>
          {switchError ? <span role="alert" className="text-xs text-destructive">{switchError}</span> : null}
        </label>
      ) : null}
    </div>
  )
}
