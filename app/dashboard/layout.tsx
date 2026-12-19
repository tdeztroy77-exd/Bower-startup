import type React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { ChevronDown, LifeBuoy } from "lucide-react"
import { DashboardSidebar, SidebarMobileTrigger, SidebarToggle } from "@/components/dashboard-sidebar"
import { IconRail } from "@/components/dashboard/icon-rail"
import { SidebarProvider } from "@/components/dashboard/sidebar-state"
import { NotificationsBell } from "@/components/notifications-bell"
import { PwaInstallPrompt } from "@/components/pwa-install-prompt"
import { TrialBanner } from "@/components/trial-banner"
import { CommandSearch } from "@/components/dashboard/command-search"
import { ThemeToggle } from "@/components/dashboard/theme-toggle"
import { UserMenu } from "@/components/dashboard/user-menu"
import { MobileTabBar } from "@/components/dashboard/mobile-tab-bar"
import { createClient } from "@/lib/supabase/server"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { decryptRow } from "@/lib/crypto/pii-columns"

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

  const userName = typeof profile?.full_name === "string" ? profile.full_name : undefined
  const companyName = company?.name || (typeof profile?.company_name === "string" ? profile.company_name : null)
  const workspaceLabel = companyName || "Your workspace"
  const email = user.email || "user@example.com"

  return (
    <SidebarProvider className="workspace-surface min-h-screen">
      {/* Full-width top bar: workspace switcher on the left, search in the
          middle, account tools on the right — the ClickUp frame. */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-border/70 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <div className="flex h-14 items-center gap-2 px-3 sm:gap-3 sm:px-4">
          <div className="flex min-w-0 shrink items-center gap-1.5 transition-[width] duration-200 ease-effect md:w-[calc(var(--bower-rail-w,64px)+var(--bower-sidebar-w,248px)-12px)]">
            <SidebarMobileTrigger userEmail={email} userName={userName} companyName={companyName} />
            <Link
              href="/dashboard/company"
              title="Workspace"
              className="group flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--brand-ink)] text-[11px] font-semibold text-white">
                {initials(workspaceLabel, email)}
              </span>
              <span className="max-w-[110px] truncate text-[14px] font-semibold tracking-[-0.01em] text-foreground sm:max-w-none">
                {workspaceLabel}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            </Link>
            <SidebarToggle />
          </div>

          <div className="flex min-w-0 flex-1 justify-center px-1 sm:px-2">
            <div className="min-w-0 flex-1 sm:max-w-[460px]">
              <CommandSearch />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <PwaInstallPrompt />
            <Button
              asChild
              variant="ghost"
              size="icon"
              className="hidden text-muted-foreground hover:text-foreground sm:inline-flex"
            >
              <Link href="/help" aria-label="Help and support">
                <LifeBuoy className="size-[18px]" />
              </Link>
            </Button>
            <ThemeToggle />
            <NotificationsBell />
            <div className="mx-1 hidden h-6 w-px bg-border sm:block" />
            <UserMenu name={userName} email={email} workspace={companyName} />
          </div>
        </div>
      </header>

      <IconRail userEmail={email} userName={userName} companyName={companyName} />
      <DashboardSidebar userEmail={email} userName={userName} companyName={companyName} />

      <div className="flex min-h-screen flex-col pt-14 transition-[padding-left] duration-200 ease-effect md:pl-[calc(var(--bower-rail-w,64px)+var(--bower-sidebar-w,248px))]">
        <main className="flex-1">
          <div className="mx-auto w-full max-w-[1520px] px-4 pb-24 pt-5 sm:px-6 md:pb-8 lg:px-10 lg:py-8">
            <TrialBanner />
            {children}
          </div>
        </main>

        <MobileTabBar />
      </div>
    </SidebarProvider>
  )
}
