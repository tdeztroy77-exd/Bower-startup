"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import {
  Archive,
  ArrowDownUp,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Contact,
  CreditCard,
  Database,
  FileStack,
  FileText,
  GitMerge,
  Grid3x3,
  Handshake,
  LayoutDashboard,
  Layers,
  LifeBuoy,
  Mail,
  MessageSquare,
  Plug,
  Sparkles,
  Tag,
  Timer,
  Zap,
  LogOut,
  Map,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Scale,
  Settings,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  StickyNote,
  Users,
  Wallet,
  Wrench,
} from "lucide-react"
import { SignOutButton } from "@/components/auth/sign-out-button"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { useSidebarState } from "@/components/dashboard/sidebar-state"

type NavChild = { name: string; href: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }

type NavItem = {
  name: string
  href: string
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  /** Sub-pages shown while the parent section is open. */
  children?: NavChild[]
}

type NavGroup = { label: string; items: NavItem[] }

const navGroups: NavGroup[] = [
  {
    label: "Portfolio",
    items: [
      { name: "Overview", href: "/dashboard", icon: LayoutDashboard },
      { name: "Properties", href: "/dashboard/properties", icon: Building2 },
      { name: "Property map", href: "/dashboard/properties/map", icon: Map },
      { name: "Landlords", href: "/dashboard/landlords", icon: Handshake },
      { name: "Portfolios", href: "/dashboard/portfolios", icon: Layers },
      { name: "Tenants", href: "/dashboard/tenants", icon: Users },
      { name: "Contacts", href: "/dashboard/contacts", icon: Contact },
    ],
  },
  {
    label: "Money",
    items: [
      { name: "Finances", href: "/dashboard/finances", icon: Wallet },
      { name: "Paybill", href: "/dashboard/paybill", icon: Smartphone },
      { name: "Reconciliation", href: "/dashboard/reconciliation", icon: GitMerge },
      { name: "Billing", href: "/dashboard/billing", icon: CreditCard },
    ],
  },
  {
    label: "Operations",
    items: [
      { name: "Maintenance", href: "/dashboard/maintenance", icon: Wrench },
      { name: "Quotations", href: "/dashboard/quotations", icon: ClipboardList },
      { name: "Damages", href: "/dashboard/damages", icon: ShieldAlert },
      { name: "Documents", href: "/dashboard/documents", icon: FileText },
      { name: "Notes", href: "/dashboard/notes", icon: StickyNote },
      { name: "Templates", href: "/dashboard/templates", icon: FileStack },
      { name: "Reports", href: "/dashboard/reports", icon: BarChart3 },
    ],
  },
  {
    label: "Organisation",
    items: [
      {
        name: "Company",
        href: "/dashboard/company",
        icon: Briefcase,
        children: [
          { name: "Allocation", href: "/dashboard/company/allocation", icon: Scale },
          { name: "Calendar", href: "/dashboard/company/calendar", icon: CalendarDays },
        ],
      },
      { name: "Settings", href: "/dashboard/settings", icon: Settings },
    ],
  },
]

/** Contextual sidebar shown inside Settings, like ClickUp's "All settings". */
const settingsGroups: NavGroup[] = [
  {
    label: "Admin",
    items: [
      { name: "General", href: "/dashboard/settings?section=admin-general", icon: Settings },
      { name: "People", href: "/dashboard/settings?section=admin-people", icon: Users },
      { name: "Team", href: "/dashboard/settings?section=admin-team", icon: Users },
      { name: "Upgrade", href: "/dashboard/settings?section=admin-upgrade", icon: Sparkles },
      { name: "Billing", href: "/dashboard/settings?section=admin-billing", icon: CreditCard },
      { name: "Roles & permissions", href: "/dashboard/settings?section=admin-roles", icon: Shield },
      { name: "Audit logs", href: "/dashboard/settings?section=admin-audit", icon: ClipboardList },
      { name: "Connections", href: "/dashboard/settings?section=admin-connections", icon: Plug },
      { name: "Security", href: "/dashboard/settings?section=admin-security", icon: ShieldAlert },
    ],
  },
  {
    label: "Features",
    items: [
      { name: "Automations", href: "/dashboard/settings?section=features-automations", icon: Zap },
      { name: "Spaces", href: "/dashboard/settings?section=features-spaces", icon: Layers },
      { name: "Task types", href: "/dashboard/settings?section=features-task-types", icon: Tag },
      { name: "Time tracking", href: "/dashboard/settings?section=features-time-tracking", icon: Timer },
      { name: "Work schedules", href: "/dashboard/settings?section=features-work-schedules", icon: CalendarDays },
    ],
  },
  {
    label: "Integrations",
    items: [
      { name: "App center", href: "/dashboard/settings?section=integrations-apps", icon: Grid3x3 },
      { name: "Imports & exports", href: "/dashboard/settings?section=integrations-import-export", icon: ArrowDownUp },
      { name: "Email", href: "/dashboard/settings?section=integrations-email", icon: Mail },
    ],
  },
  {
    label: "My settings",
    items: [
      { name: "Preferences", href: "/dashboard/settings?section=my-preferences", icon: SlidersHorizontal },
      { name: "Notifications", href: "/dashboard/settings?section=my-notifications", icon: Bell },
      { name: "Workspaces", href: "/dashboard/settings?section=my-workspaces", icon: Briefcase },
      { name: "Chat", href: "/dashboard/settings?section=my-chat", icon: MessageSquare },
      { name: "Backups", href: "/dashboard/settings?section=my-backups", icon: Archive },
    ],
  },
  {
    label: "Help",
    items: [
      { name: "Help center", href: "/help", icon: LifeBuoy },
      { name: "Log out", href: "/auth/logout", icon: LogOut },
    ],
  },
]

const ALL_GROUPS = navGroups.map((group) => group.label)

interface SidebarProps {
  userEmail?: string
  userName?: string
  companyName?: string | null
}

function initials(name?: string | null, email?: string): string {
  const src = (name || email || "").trim()
  if (!src) return "?"
  return (
    src
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("") || "?"
  )
}

function isActiveRoute(pathname: string, href: string) {
  const base = href.split("#")[0]
  if (base === "/dashboard") return pathname === "/dashboard"
  return pathname === base || pathname.startsWith(`${base}/`)
}

function isActiveHref(pathname: string, href: string) {
  if (href.includes("#")) return pathname === href.split("#")[0]
  if (href === "/dashboard/settings") return pathname === "/dashboard/settings"
  return isActiveRoute(pathname, href)
}

/** The group that owns the current route, so its section stays open. */
function activeGroupFor(pathname: string): string | null {
  for (const group of navGroups) {
    for (const item of group.items) {
      if (isActiveRoute(pathname, item.href)) return group.label
      if (item.children?.some((child) => isActiveRoute(pathname, child.href))) return group.label
    }
  }
  return null
}

function sectionTitleFor(pathname: string): string {
  if (pathname === "/dashboard") return "Home"
  for (const group of navGroups) {
    for (const item of group.items) {
      if (isActiveRoute(pathname, item.href)) return item.name
      if (item.children?.some((child) => isActiveRoute(pathname, child.href))) return item.name
    }
  }
  return "Workspace"
}

function SidebarContent({
  userEmail,
  userName,
  companyName,
  collapsed = false,
  onNavigate,
}: SidebarProps & {
  collapsed?: boolean
  onNavigate?: () => void
 }) {
  const pathname = usePathname() || "/dashboard"
  const settingsMode = pathname.startsWith("/dashboard/settings")
  const groups = settingsMode ? settingsGroups : navGroups
  const [openGroups, setOpenGroups] = useState<string[]>(ALL_GROUPS)

  // Keep the section that owns the current page open as the route changes.
  useEffect(() => {
    const activeGroup = activeGroupFor(pathname)
    if (!activeGroup) return
    setOpenGroups((previous) => (previous.includes(activeGroup) ? previous : [...previous, activeGroup]))
  }, [pathname])

  const toggleGroup = (label: string) => {
    setOpenGroups((previous) =>
      previous.includes(label) ? previous.filter((entry) => entry !== label) : [...previous, label],
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
        <h2 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">
          {settingsMode ? "All settings" : sectionTitleFor(pathname)}
        </h2>
        {settingsMode ? null : (
          <Link
            href="/dashboard/properties/new"
            onClick={onNavigate}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-foreground px-2.5 text-[12px] font-semibold text-background transition-opacity hover:opacity-85"
          >
            <Plus className="size-3.5" strokeWidth={2.4} />
            Create
          </Link>
        )}
      </div>

      <ScrollArea className="min-h-0 flex-1 px-2.5 pb-2">
        <nav aria-label="Dashboard navigation" className="flex flex-col pb-2 pt-1">
          {groups.map((group) => {
            const open = settingsMode || collapsed || openGroups.includes(group.label)
            return (
              <div key={group.label} className="pb-1">
                {collapsed ? (
                  <span className="sr-only">{group.label}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.label)}
                    aria-expanded={open}
                    className="group flex w-full items-center justify-between rounded-md px-2.5 pb-1 pt-3 text-[11px] font-semibold tracking-[-0.01em] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring/60"
                  >
                    <span>{group.label}</span>
                    <ChevronDown
                      className={cn(
                        "size-3.5 transition-transform duration-150",
                        !open && "-rotate-90",
                      )}
                    />
                  </button>
                )}

                {open ? (
                  <div className="flex flex-col gap-0.5">
                    {group.items.map((item) => {
                      const active =
                        settingsMode && (item.href.includes("#") || item.href.includes("?"))
                          ? false
                          : isActiveHref(pathname, item.href)
                      const childActive = item.children?.some((child) =>
                        isActiveRoute(pathname, child.href),
                      )
                      return (
                        <div key={item.name}>
                          <Link
                            href={item.href}
                            onClick={onNavigate}
                            aria-current={active ? "page" : undefined}
                            aria-label={collapsed ? item.name : undefined}
                            title={collapsed ? item.name : undefined}
                            className={cn(
                              "group relative flex items-center rounded-lg font-medium transition-colors duration-150",
                              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring/60",
                              collapsed
                                ? "mx-auto size-10 justify-center"
                                : "min-h-9 gap-2.5 px-2.5 py-1.5 text-[13.5px]",
                              active
                                ? "bg-muted font-semibold text-foreground"
                                : "text-sidebar-foreground hover:bg-muted/60 hover:text-foreground",
                            )}
                          >
                            <item.icon
                              className={cn(
                                "shrink-0",
                                collapsed ? "size-[19px]" : "size-[17px]",
                                active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
                              )}
                              strokeWidth={1.9}
                            />
                            {collapsed ? null : <span className="truncate">{item.name}</span>}
                          </Link>

                          {/* Sub-pages, only while the section is open. */}
                          {!collapsed && item.children?.length && (active || childActive) ? (
                            <div className="ml-[18px] mt-0.5 flex flex-col gap-0.5 border-l border-sidebar-border pl-2.5">
                              {item.children.map((child) => {
                                const childIsActive = isActiveRoute(pathname, child.href)
                                return (
                                  <Link
                                    key={child.name}
                                    href={child.href}
                                    onClick={onNavigate}
                                    aria-current={childIsActive ? "page" : undefined}
                                    className={cn(
                                      "relative flex min-h-8 items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors duration-150",
                                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring/60",
                                      childIsActive
                                        ? "bg-muted font-semibold text-foreground"
                                        : "text-sidebar-foreground hover:bg-muted/60 hover:text-foreground",
                                    )}
                                  >
                                    <child.icon
                                      className={cn(
                                        "size-4 shrink-0",
                                        childIsActive ? "text-primary" : "text-muted-foreground",
                                      )}
                                      strokeWidth={1.9}
                                    />
                                    <span className="truncate">{child.name}</span>
                                  </Link>
                                )
                              })}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            )
          })}
        </nav>
      </ScrollArea>

      <div className="shrink-0 border-t border-sidebar-border p-2.5">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <Link
              href="/help"
              onClick={onNavigate}
              aria-label="Help and support"
              title="Help and support"
              className="grid size-10 place-items-center rounded-lg text-sidebar-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              <LifeBuoy className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
            </Link>
            <Avatar className="size-8 shrink-0">
              <AvatarFallback className="bg-secondary text-[11px] font-semibold text-primary">
                {initials(userName, userEmail)}
              </AvatarFallback>
            </Avatar>
            <SignOutButton
              ariaLabel="Sign out"
              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="size-4" />
            </SignOutButton>
          </div>
        ) : (
          <>
            <Link
              href="/dashboard/settings"
              onClick={onNavigate}
              className="mb-1.5 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium text-sidebar-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            >
              <LifeBuoy className="size-[17px] text-muted-foreground" strokeWidth={1.9} />
              Help &amp; support
            </Link>

            <div className="flex items-center gap-2.5 rounded-xl bg-muted/50 p-2">
              <Avatar className="size-8 shrink-0">
                <AvatarFallback className="bg-secondary text-[11px] font-semibold text-primary">
                  {initials(userName, userEmail)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-semibold leading-4 text-foreground">
                  {userName || companyName || "Your workspace"}
                </p>
                <p className="truncate text-[11px] leading-4 text-muted-foreground">{userEmail}</p>
              </div>
              <SignOutButton
                ariaLabel="Sign out"
                className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
              >
                <LogOut className="size-4" />
              </SignOutButton>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function DashboardSidebar({ userEmail, userName, companyName }: SidebarProps) {
  const { collapsed } = useSidebarState()

  return (
    <aside
      className={cn(
        "fixed bottom-0 left-[var(--bower-rail-w,64px)] top-14 z-30 hidden overflow-hidden border-sidebar-border bg-sidebar transition-[width] duration-200 ease-effect md:block",
        collapsed ? "w-0 border-r-0" : "w-[var(--bower-sidebar-w,248px)] border-r",
      )}
    >
      <div className="flex h-full min-w-[248px] flex-col pt-2">
        <SidebarContent
          userEmail={userEmail}
          userName={userName}
          companyName={companyName}
        />
      </div>
    </aside>
  )
}

/** Desktop sidebar toggle used in the workspace top bar. */
export function SidebarToggle() {
  const { collapsed, toggle } = useSidebarState()
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
      title={collapsed ? "Show sidebar" : "Hide sidebar"}
      onClick={toggle}
      className="hidden size-8 shrink-0 text-muted-foreground hover:text-foreground md:inline-flex"
    >
      {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
    </Button>
  )
}

/** Mobile-only nav trigger used inside the workspace top bar. */
export function SidebarMobileTrigger({ userEmail, userName, companyName }: SidebarProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const pathname = usePathname()

  // Close the sheet whenever the route changes (covers link clicks that
  // navigate without firing onNavigate, e.g. browser back/forward).
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  // Return focus to the trigger when the sheet closes so keyboard users
  // do not lose their place.
  useEffect(() => {
    if (!open) {
      triggerRef.current?.focus()
    }
  }, [open])

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Open navigation"
        aria-expanded={open}
        className="size-8 shrink-0 md:hidden"
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[280px] border-r border-border p-0">
          <SidebarContent
            userEmail={userEmail}
            userName={userName}
            companyName={companyName}
            onNavigate={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}
