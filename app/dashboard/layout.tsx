import type React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { CalendarDays, LifeBuoy } from "lucide-react"
import { DashboardSidebar, SidebarMobileTrigger } from "@/components/dashboard-sidebar"
import { IconRail } from "@/components/dashboard/icon-rail"
import { SidebarProvider } from "@/components/dashboard/sidebar-state"
import { NotificationsBell } from "@/components/notifications-bell"
import { PwaInstallPrompt } from "@/components/pwa-install-prompt"
import { TrialBanner } from "@/components/trial-banner"
import { CommandSearch } from "@/components/dashboard/command-search"
import { ThemeToggle } from "@/components/dashboard/theme-toggle"
import { UserMenu } from "@/components/dashboard/user-menu"
import { WorkspaceSwitcher, type WorkspaceOption } from "@/components/dashboard/workspace-switcher"
import { listUserWorkspaces, resolveActiveWorkspace } from "@/lib/workspaces/context"
import { MobileTabBar } from "@/components/dashboard/mobile-tab-bar"
import { createClient } from "@/lib/supabase/server"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"

export const runtime = "nodejs"

export const metadata: Metadata = {
  title: { absolute: "Bower" },
  robots: { index: false, follow: false },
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

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Auth is also enforced in middleware, but we re-check here so server
  // components never see a stale session.
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    // Try to preserve the originally-requested URL so users land back
    // where they expected after signing in. Headers may not be available
    // in every runtime context, so fall back to /auth/login if so.
    let requested = "/dashboard"
    try {
      const h = await headers()
      const referer = h.get("x-pathname") || h.get("referer") || ""
      const m = referer.match(/(\/dashboard\/[^?#]*)/)
      if (m) requested = m[1]
    } catch {
      // ignore — fall back to default
    }
    const params = new URLSearchParams({ next: requested })
    redirect(`/auth/login?${params.toString()}`)
  }

  // Start the first-time 14-day trial as soon as a verified user enters the app.
  // The unique user_id constraint makes this safe on every dashboard request.
  // These independent reads share the same request context; run them together
  // so dashboard navigation does not wait on three sequential database round trips.
  const [subscriptionResult, profileResult, companyResult] = await Promise.all([
    supabase.from("subscriptions").select("id").eq("user_id", user.id).maybeSingle(),
    supabase.from("user_profiles").select("full_name, company_name").eq("user_id", user.id).maybeSingle(),
    supabase.from("companies").select("name").eq("owner_id", user.id).maybeSingle(),
  ])

  if (!subscriptionResult.data) {
    // Entitlement rows are written by a SECURITY DEFINER function; direct
    // inserts are revoked so a browser cannot create its own subscription.
    const { error: ensureError } = await supabase.rpc("ensure_subscription", { p_user: user.id })
    if (ensureError) {
      console.error("[dashboard] could not ensure a subscription", ensureError.message)
    }
  }

  const profile = profileResult.data ? decryptRow("user_profiles", profileResult.data as Record<string, unknown>) : null
  const company = companyResult.data

  // Canonical workspaces: the personal workspace plus every company workspace
  // the account owns or has accepted membership in. If the workspace tables
  // are not ready yet, fall back to the owned company name.
  let workspaceOptions: WorkspaceOption[] = []
  let activeWorkspaceId: string | null = null
  let activeWorkspaceName: string | null = null
  try {
    const [workspaces, active] = await Promise.all([
      listUserWorkspaces(supabase, user.id),
      resolveActiveWorkspace(supabase, user.id),
    ])
    workspaceOptions = workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      type: workspace.workspace_type,
      role: workspace.role,
    }))
    activeWorkspaceId = active.id
    activeWorkspaceName = active.name
  } catch (workspaceError) {
    console.error("[dashboard] could not load workspaces", workspaceError)
  }

  const userName = typeof profile?.full_name === "string" ? profile.full_name : undefined
  const avatarUrl = typeof profile?.avatar_url === "string" ? profile.avatar_url : undefined
  const companyName =
    activeWorkspaceName ||
    company?.name ||
    (typeof profile?.company_name === "string" ? profile.company_name : null)
  const workspaceLabel = companyName || "Your workspace"
  const email = user.email || "user@example.com"

  return (
    <SidebarProvider className="workspace-surface min-h-screen">
      {/* Full-width top bar: workspace switcher on the left, search in the
          middle, account tools on the right — the ClickUp frame. */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-primary/20 bg-gradient-to-r from-[var(--background)] via-[color-mix(in_srgb,var(--primary)_5%,var(--background))] to-[var(--background)] supports-[backdrop-filter]:bg-[var(--background)]/85">
        <div className="flex h-12 items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <div className="flex min-w-0 shrink items-center gap-1.5">
            <SidebarMobileTrigger userEmail={email} userName={userName} companyName={companyName} avatarUrl={avatarUrl} />
            <WorkspaceSwitcher
              workspaces={workspaceOptions}
              activeWorkspaceId={activeWorkspaceId}
              label={workspaceLabel}
              initials={initials(workspaceLabel, email)}
            />
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="hidden text-muted-foreground hover:text-foreground sm:inline-flex"
            >
              <Link href="/dashboard/company/calendar" aria-label="Calendar">
                <CalendarDays className="size-[18px]" strokeWidth={1.9} />
              </Link>
            </Button>
          </div>

          <div className="hidden min-w-0 flex-1 justify-center px-2 sm:flex">
            <div className="min-w-0 flex-1 sm:max-w-[460px]">
              <CommandSearch />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <PwaInstallPrompt />
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="hidden text-muted-foreground hover:text-foreground sm:inline-flex"
            >
              <Link href="/help" aria-label="Help and support">
                <LifeBuoy className="size-[18px]" strokeWidth={1.9} />
              </Link>
            </Button>
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <NotificationsBell />
            <div className="mx-1 hidden h-5 w-px bg-border sm:block" />
            <UserMenu name={userName} email={email} workspace={companyName} avatarUrl={avatarUrl} />
          </div>
        </div>
      </header>

      <IconRail userEmail={email} userName={userName} companyName={companyName} avatarUrl={avatarUrl} />
      <DashboardSidebar userEmail={email} userName={userName} companyName={companyName} avatarUrl={avatarUrl} />

      <div className="flex min-h-screen flex-col pt-12 transition-[padding-left] duration-300 ease-expo md:pl-[calc(var(--bower-rail-w,84px)+var(--bower-sidebar-w,264px))]">
        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1280px] px-3 pb-20 pt-3 sm:px-4 md:pb-6 lg:px-6 lg:py-5">
            <TrialBanner />
            {children}
          </div>
        </main>

        <MobileTabBar />
      </div>
    </SidebarProvider>
  )
}
