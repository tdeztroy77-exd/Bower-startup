import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { decryptRow } from "@/lib/crypto/pii-columns"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Shield } from "lucide-react"
import { redirect } from "next/navigation"
import { StatusPill } from "@/components/dashboard/status-pill"
import { WorkspaceSwitchButton, type WorkspaceOption } from "@/components/dashboard/workspace-switcher"
import { listUserWorkspaces, resolveActiveWorkspace } from "@/lib/workspaces/context"
import { AccountingExport } from "@/components/accounting-export"
import { SpacesManager } from "@/components/settings/spaces-manager"
import { GoogleConnection } from "@/components/settings/google-connection"
import { SlackConnection } from "@/components/settings/slack-connection"
import { QuickBooksConnection } from "@/components/settings/quickbooks-connection"
import { TaskTypesManager } from "@/components/settings/task-types-manager"
import { ChatManager } from "@/components/settings/chat-manager"
import { AuditLogsManager } from "@/components/settings/audit-logs-manager"
import { RolesManager } from "@/components/settings/roles-manager"
import { DeleteAccountButton } from "@/components/settings/delete-account-button"
import { SmsSettingsCard } from "@/components/sms-settings-card"
import { ChangePasswordForm } from "@/components/settings/change-password-form"
import { TwoFactorManager } from "@/components/settings/two-factor-manager"
import { AutomationsManager } from "@/components/settings/automations-manager"
import { TimeEntriesManager } from "@/components/settings/time-entries-manager"
import { WorkSchedulesManager } from "@/components/settings/work-schedules-manager"
import { PaybillAccountForm } from "@/components/paybill-account-form"
import { TeamManager } from "@/components/settings/team-manager"
import { ThemePreference } from "@/components/settings/theme-preference"
import { isEmailConfigured, fromAddress } from "@/lib/email/send"
import { SignOutAllDevicesButton } from "@/components/settings/sign-out-all-devices-button"
import {
  updateProfile,
  updatePreferences,
  updateNotifications,
} from "@/lib/actions/settings"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

function SettingsCard({
  id,
  title,
  description,
  children,
}: {
  id?: string
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="mb-3 px-1">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
        {description ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{description}</p> : null}
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[0_1px_2px_rgba(12,20,17,0.04)]">
        {children}
      </div>
    </section>
  )
}

function SettingRow({
  label,
  hint,
  htmlFor,
  children,
  align = "center",
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: React.ReactNode
  align?: "center" | "start"
}) {
  return (
    <div
      className={
        align === "start"
          ? "grid gap-2.5 px-5 py-5 sm:grid-cols-[230px_minmax(0,1fr)] sm:items-start sm:gap-8"
          : "grid gap-2.5 px-5 py-4 sm:grid-cols-[230px_minmax(0,1fr)] sm:items-center sm:gap-8"
      }
    >
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className="text-[13.5px] font-medium text-foreground">
          {label}
        </Label>
        {hint ? <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="min-w-0 sm:max-w-[440px]">{children}</div>
    </div>
  )
}

function CardFooter({ note, children }: { note: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/25 px-5 py-3.5">
      <p className="text-[12px] text-muted-foreground">{note}</p>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

function CategoryTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mt-8 mb-3 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
      {children}
    </h3>
  )
}

const connectedApps: string[] = []

const appConnections = [
  { key: "google", name: "Google Calendar", description: "Add company events to your calendar." },
  { key: "slack", name: "Slack", description: "Send workspace notifications to Slack." },
  { key: "quickbooks", name: "QuickBooks", description: "Connection for your accountant's books." },
]

// Only services with real credentials or stored links count as connected.
const connectionConfigured: Record<string, boolean> = {
  Slack: false,
  "Google Calendar": false,
  QuickBooks: false,
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>
}) {
  const { section: selectedSection } = await searchParams
  const section = selectedSection || "admin-general"
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect("/auth/login")
  }

  const { data: encryptedProfile } = await supabase
    .from("user_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle()
  const profile = encryptedProfile ? decryptRow("user_profiles", encryptedProfile as Record<string, any>) : null

  const safeQuery = async <T,>(fn: () => Promise<{ data: T | null }>): Promise<T | null> => {
    try {
      return (await fn()).data
    } catch {
      return null
    }
  }

  const company = await safeQuery<{ name: string }>(() =>
    supabase.from("companies").select("name").eq("owner_id", user.id).maybeSingle(),
  )
  const workspaceName = company?.name || profile?.company_name || ""

  // Real workspaces for this account: the personal workspace plus company workspaces.
  let userWorkspaces: WorkspaceOption[] = []
  let activeWorkspaceId: string | null = null
  try {
    const [listed, active] = await Promise.all([
      listUserWorkspaces(supabase, user.id),
      resolveActiveWorkspace(supabase, user.id),
    ])
    userWorkspaces = listed.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      type: workspace.workspace_type,
      role: workspace.role,
    }))
    activeWorkspaceId = active.id
  } catch (workspaceError) {
    console.error("[settings] could not load workspaces", workspaceError)
  }
  const activeWorkspaceLabel =
    userWorkspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name ||
    workspaceName ||
    "Your workspace"
  const notificationPreferences = (profile?.notification_preferences as Record<string, boolean> | null) || {}
  const savedPrefs = (profile?.preferences as Record<string, string> | null) || {}
  const emailReady = isEmailConfigured()

  const [propertiesCount, tenantsCount, paymentsCount] = await Promise.all([
    supabase.from("properties").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("tenants").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("rent_payments").select("id", { count: "exact", head: true }).eq("user_id", user.id),
  ])

  const { data: auditLogs } = section === "admin-audit"
    ? await supabase.from("audit_log").select("action, target_type, target_id, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20)
    : { data: [] }
  const auditHasMore = section === "admin-audit" && (auditLogs?.length ?? 0) >= 20

  const { data: teamMembers } = section === "admin-roles" || section === "admin-team"
    ? await supabase.from("team_members").select("id, name, email, role, status, job_title, avatar_url").order("name")
    : { data: [] }

  const { data: dbTeams } = section === "admin-team"
    ? await supabase.from("teams").select("id, name, description, member_ids, created_at").eq("user_id", user.id).order("created_at", { ascending: false })
    : { data: [] }

  const { data: dbSpaces } = section === "features-spaces"
    ? await supabase.from("spaces").select("id, name, description, created_at").eq("user_id", user.id).order("created_at", { ascending: false })
    : { data: [] }

  const { data: dbTaskTypes } = section === "features-task-types"
    ? await supabase.from("task_types").select("id, name, created_at").eq("user_id", user.id).order("created_at", { ascending: false })
    : { data: [] }

  const { data: dbChatMessages } = section === "my-chat"
    ? await supabase.from("chat_messages").select("id, body, created_at").eq("user_id", user.id).is("deleted_at", null).order("created_at", { ascending: true }).limit(50)
    : { data: [] }
  const chatHasMore = section === "my-chat" && (dbChatMessages?.length ?? 0) >= 50

  const { data: upgradeSub } = section === "admin-upgrade"
    ? await supabase.from("subscriptions").select("plan_code, plans(name)").eq("user_id", user.id).maybeSingle()
    : { data: null }

  const { data: dbConnections } = section === "admin-connections" || section === "integrations-apps"
    ? await supabase.from("oauth_connections").select("provider, account_email, expires_at").eq("user_id", user.id)
    : { data: [] }

  const notificationRows = [
    { name: "rent_alerts", title: "Rent payment alerts", description: "When rent falls due or a payment is received.", enabled: notificationPreferences.rent_alerts ?? true },
    { name: "maintenance_alerts", title: "Maintenance requests", description: "New work orders raised by tenants.", enabled: notificationPreferences.maintenance_alerts ?? true },
    { name: "lease_alerts", title: "Lease expiry warnings", description: "Thirty days before a lease ends.", enabled: notificationPreferences.lease_alerts ?? true },
    { name: "financial_reports", title: "Monthly reports", description: "A financial summary at the close of each month.", enabled: notificationPreferences.financial_reports ?? false },
  ]

  const workspaceCounts = [
    { label: "Properties", value: propertiesCount.count || 0 },
    { label: "Tenants", value: tenantsCount.count || 0 },
    { label: "Payment records", value: paymentsCount.count || 0 },
  ]

  const avatarInitial = (workspaceName || profile?.full_name || user.email || "B").trim().charAt(0).toUpperCase()

  return (
    <div className="mx-auto max-w-[1040px] space-y-6">

      {section === "admin-general" && (
<SettingsCard id="admin-general" title="General" description="Who you are and how the workspace is named.">
        <form action={updateProfile}>
          <div className="divide-y divide-border/60">
            <SettingRow label="Workspace avatar" hint="Shown in the sidebar and top bar.">
              <div className="grid size-14 place-items-center rounded-2xl bg-[var(--brand-ink)] text-[19px] font-semibold text-white">
                {avatarInitial}
              </div>
            </SettingRow>
            <SettingRow label="Full name" htmlFor="full_name" hint="Your name on records you create.">
              <Input id="full_name" name="full_name" defaultValue={profile?.full_name || ""} placeholder="e.g. Wanjiku Kamau" required />
            </SettingRow>
            <SettingRow label="Email address" htmlFor="email" hint="Email cannot be changed here.">
              <Input id="email" type="email" defaultValue={user.email || ""} disabled className="bg-muted" />
            </SettingRow>
            <SettingRow label="Phone number" htmlFor="phone">
              <Input id="phone" name="phone" defaultValue={profile?.phone || ""} placeholder="+254 700 000 000" />
            </SettingRow>
            <SettingRow label="Workspace name" htmlFor="company_name" hint="Shown in the sidebar and on every report.">
              <Input id="company_name" name="company_name" defaultValue={workspaceName} placeholder="e.g. Wangari Properties" required />
            </SettingRow>
            <SettingRow label="City" htmlFor="city"><Input id="city" name="city" defaultValue={profile?.city || ""} placeholder="Nairobi" /></SettingRow>
            <SettingRow label="County" htmlFor="county"><Input id="county" name="county" defaultValue={profile?.county || ""} placeholder="Nairobi County" /></SettingRow>
            <SettingRow label="Address" htmlFor="address"><Input id="address" name="address" defaultValue={profile?.address || ""} placeholder="Street, building, floor" /></SettingRow>
          </div>
          <CardFooter note="Changes are visible to your team immediately.">
            <Button type="submit" size="sm" className="rounded-lg">Save changes</Button>
          </CardFooter>
        </form>
      </SettingsCard>
)}

      {section === "admin-people" && (
<SettingsCard id="admin-people" title="People" description="Invite, manage and remove workspace members.">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[13px] text-muted-foreground">Manage members, roles and access from the People page.</p>
          <Button asChild size="sm" className="rounded-lg"><Link href="/dashboard/company">Open people</Link></Button>
        </div>
      </SettingsCard>
)}

      {section === "admin-team" && (
<SettingsCard id="admin-team" title="Team" description="Team structure and shared ownership.">
        <TeamManager initial={(dbTeams as any) || []} members={(teamMembers as any) || []} />
      </SettingsCard>
)}

      {section === "admin-upgrade" && (
<SettingsCard id="admin-upgrade" title="Upgrade" description="Plan limits and premium features.">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[13.5px] font-medium text-foreground">Current plan: {(upgradeSub as any)?.plans?.name || (upgradeSub as any)?.plan_code || "Starter"}</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Starter is KES 1,190 a month. Pro is KES 2,490 and adds e-sign, SMS, late fees, automations and new AI tools.</p>
          </div>
          <Button asChild size="sm" className="rounded-lg"><Link href="/dashboard/billing">Upgrade plan</Link></Button>
        </div>
      </SettingsCard>
)}

      {section === "admin-billing" && (
<SettingsCard id="admin-billing" title="Billing" description="Payment method, invoices and plan usage.">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[13px] text-muted-foreground">Manage billing and view invoices.</p>
          <Button asChild variant="outline" size="sm" className="rounded-lg bg-card"><Link href="/dashboard/billing">Open billing</Link></Button>
        </div>
      </SettingsCard>
)}

      {section === "admin-payment-accounts" && (
<SettingsCard id="admin-payment-accounts" title="M-Pesa payment accounts" description="Paybill and Till accounts used to collect rent from tenants.">
        <div className="p-5">
          <PaybillAccountForm />
        </div>
      </SettingsCard>
)}

      {section === "admin-roles" && (
<SettingsCard id="admin-roles" title="Roles & permissions" description="Control what each role can do.">
        <RolesManager initial={(teamMembers as any) || []} />
      </SettingsCard>
)}

      {section === "admin-audit" && (
<SettingsCard id="admin-audit" title="Audit logs" description="Track changes made in the workspace.">
        <AuditLogsManager initial={(auditLogs as any) || []} initialHasMore={auditHasMore} />
      </SettingsCard>
)}

      {section === "admin-connections" && (
<SettingsCard id="admin-connections" title="Connections" description="Connected services and accounts.">
        <div className="divide-y divide-border/60">
          <GoogleConnection
            connected={((dbConnections as any) || []).some((c: any) => c.provider === "google")}
            accountEmail={(((dbConnections as any) || []).find((c: any) => c.provider === "google")?.account_email) || null}
          />
          <SlackConnection
            connected={((dbConnections as any) || []).some((c: any) => c.provider === "slack")}
            accountEmail={(((dbConnections as any) || []).find((c: any) => c.provider === "slack")?.account_email) || null}
          />
          <QuickBooksConnection
            connected={((dbConnections as any) || []).some((c: any) => c.provider === "quickbooks")}
            accountEmail={(((dbConnections as any) || []).find((c: any) => c.provider === "quickbooks")?.account_email) || null}
          />
          {connectedApps.map((app) => (
            <div key={app} className="flex items-center justify-between px-5 py-3">
              <p className="text-[13.5px] font-medium text-foreground">{app}</p>
              {connectionConfigured[app] ? (
                <StatusPill tone="success" dot>Connected</StatusPill>
              ) : (
                <StatusPill tone="neutral" dot>Not connected</StatusPill>
              )}
            </div>
          ))}
        </div>
      </SettingsCard>
)}

      {section === "admin-security" && (
<SettingsCard id="admin-security" title="Security" description="Password, account protection and active sessions.">
        <div className="divide-y divide-border/60">
          <div className="p-5"><ChangePasswordForm /></div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary"><Shield className="size-4" /></span>
              <div>
                <p className="text-[13.5px] font-medium text-foreground">Account protection</p>
                <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">Sign-in and stored data are encrypted in transit and at rest.</p>
              </div>
            </div>
            <StatusPill tone="success" dot>Protected</StatusPill>
          </div>
          <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[13.5px] font-medium text-foreground">Active sessions</p>
              <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">Sign out everywhere if you no longer trust a device.</p>
            </div>
            <SignOutAllDevicesButton />
          </div>
          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Two-factor authentication</p>
            <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">Protect your account with an authenticator app (TOTP).</p>
            <TwoFactorManager />
          </div>
        </div>
      </SettingsCard>
)}


      {section === "features-automations" && (
<SettingsCard id="features-automations" title="Automations" description="Rules that run when work changes.">
        <form action={updatePreferences} className="divide-y divide-border/60">
          <SettingRow label="Enable automations" hint="Run automated actions on task changes.">
            <div className="flex sm:justify-end"><input type="hidden" name="automations_enabled" value="off" /><Switch name="automations_enabled" defaultChecked={savedPrefs.automations_enabled !== "off"} /></div>
          </SettingRow>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p className="text-[13px] text-muted-foreground">Create and manage automation rules.</p>
            <Button type="submit" size="sm" className="rounded-lg">Save</Button>
          </div>
        </form>
        <AutomationsManager />
      </SettingsCard>
)}

      {section === "features-spaces" && (
<SettingsCard id="features-spaces" title="Spaces" description="Team spaces and shared access.">
        <SpacesManager initial={(dbSpaces as any) || []} />
      </SettingsCard>
)}

      {section === "features-task-types" && (
<SettingsCard id="features-task-types" title="Task types" description="Custom types used across the workspace.">
        <TaskTypesManager initial={(dbTaskTypes as any) || []} />
      </SettingsCard>
)}

      {section === "features-time-tracking" && (
<SettingsCard id="features-time-tracking" title="Time tracking" description="Set workspace-wide rules for how time is tracked, rounded, locked and approved.">
        <form action={updatePreferences} className="divide-y divide-border/60">
          <SettingRow label="Enable time tracking" hint="Allow time entries on tasks.">
            <div className="flex sm:justify-end"><input type="hidden" name="time_tracking_enabled" value="off" /><Switch name="time_tracking_enabled" defaultChecked={savedPrefs.time_tracking_enabled !== "off"} /></div>
          </SettingRow>
          <SettingRow label="Rounding" hint="Round tracked time to the nearest increment.">
            <Select name="time_tracking_rounding" defaultValue={savedPrefs.time_tracking_rounding || "15"}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 minute</SelectItem>
                <SelectItem value="5">5 minutes</SelectItem>
                <SelectItem value="15">15 minutes</SelectItem>
                <SelectItem value="30">30 minutes</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label="Lock time entries" hint="Prevent edits after approval.">
            <div className="flex sm:justify-end"><input type="hidden" name="time_tracking_lock" value="off" /><Switch name="time_tracking_lock" defaultChecked={savedPrefs.time_tracking_lock !== "off"} /></div>
          </SettingRow>
          <SettingRow label="Require approval" hint="Managers approve tracked time.">
            <div className="flex sm:justify-end"><input type="hidden" name="time_tracking_approval" value="off" /><Switch name="time_tracking_approval" defaultChecked={savedPrefs.time_tracking_approval !== "off"} /></div>
          </SettingRow>
          <div className="px-5 py-4">
            <Button type="submit" size="sm" className="rounded-lg">Save</Button>
          </div>
        </form>
        <TimeEntriesManager />
      </SettingsCard>
)}

      {section === "features-work-schedules" && (
<SettingsCard id="features-work-schedules" title="Work schedules" description="Working hours and availability.">
        <form action={updatePreferences} className="divide-y divide-border/60">
          <SettingRow label="Work week" hint="Days considered working days.">
            <Select name="work_week" defaultValue={savedPrefs.work_week || "mon-fri"}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mon-fri">Monday to Friday</SelectItem>
                <SelectItem value="mon-sat">Monday to Saturday</SelectItem>
                <SelectItem value="custom">Custom</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label="Daily hours" hint="Expected hours per working day.">
            <Input name="daily_hours" type="number" defaultValue={savedPrefs.daily_hours || "8"} />
          </SettingRow>
          <div className="px-5 py-4">
            <Button type="submit" size="sm" className="rounded-lg">Save</Button>
          </div>
        </form>
        <WorkSchedulesManager />
      </SettingsCard>
)}


      {section === "integrations-apps" && (
<SettingsCard id="integrations-apps" title="App center" description="Connect the tools this workspace already uses.">
        <div className="divide-y divide-border/60">
          {appConnections.map((app) => {
            const connected = ((dbConnections as any[]) || []).some((c) => c.provider === app.key)
            return (
              <div key={app.key} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-foreground">{app.name}</p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">{app.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  {connected ? (
                    <StatusPill tone="success" dot>Connected</StatusPill>
                  ) : (
                    <StatusPill tone="neutral" dot>Not connected</StatusPill>
                  )}
                  <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
                    <Link href="/dashboard/settings?section=admin-connections">{connected ? "Manage" : "Connect"}</Link>
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </SettingsCard>
)}

      {section === "integrations-email" && (
<SettingsCard id="integrations-email" title="Email" description="How Bower sends email on behalf of this workspace.">
        <div className="divide-y divide-border/60">
          <SettingRow label="Outgoing email" hint="Used for invitations, signature requests and signed copies.">
            <div className="flex items-center justify-between gap-3">
              <StatusPill tone={emailReady ? "success" : "neutral"} dot>{emailReady ? "Ready" : "Not configured"}</StatusPill>
              <span className="truncate text-[12px] text-muted-foreground">{fromAddress()}</span>
            </div>
          </SettingRow>
          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">What Bower sends</p>
            <ul className="mt-2 space-y-1.5 text-[12.5px] leading-5 text-muted-foreground">
              <li>Workspace invitations to new team members.</li>
              <li>Signature requests to tenants and other signers.</li>
              <li>The signed copy to both parties once a document is signed.</li>
            </ul>
            {!emailReady ? (
              <p className="mt-3 text-[12px] leading-5 text-muted-foreground">
                Add RESEND_API_KEY and a verified EMAIL_FROM address on the server to turn email sending on.
                Until then, Bower records each message as not sent instead of pretending it went out.
              </p>
            ) : null}
          </div>
          <form action={updatePreferences} className="divide-y divide-border/60">
            <SettingRow label="Email me a signed copy" hint="Send the owner a copy when a tenant signs a document.">
              <div className="flex sm:justify-end">
                <input type="hidden" name="email_sign_copy_to_owner" value="off" />
                <Switch name="email_sign_copy_to_owner" defaultChecked={savedPrefs.email_sign_copy_to_owner !== "off"} />
              </div>
            </SettingRow>
            <div className="px-5 py-4">
              <Button type="submit" size="sm" className="rounded-lg">Save</Button>
            </div>
          </form>
        </div>
      </SettingsCard>
)}

      {section === "my-preferences" && (
        <>
<SettingsCard id="my-preferences" title="Preferences" description="Your profile, how Bower looks, and how money and dates are shown.">
        <form action={updatePreferences} className="divide-y divide-border/60">
          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Profile</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Your name and contact details on records you create.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="pref_full_name" className="text-[12px]">Full name</Label>
                <Input id="pref_full_name" name="full_name" defaultValue={profile?.full_name || ""} placeholder="e.g. Wanjiku Kamau" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="pref_phone" className="text-[12px]">Phone number</Label>
                <Input id="pref_phone" name="phone" defaultValue={profile?.phone || ""} placeholder="+254 700 000 000" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="pref_email" className="text-[12px]">Email</Label>
                <Input id="pref_email" defaultValue={user.email || ""} disabled className="mt-1 bg-muted" />
              </div>
              <div>
                <Label className="text-[12px]">Password</Label>
                <Button asChild variant="outline" size="sm" className="mt-1 rounded-lg bg-card">
                  <Link href="/dashboard/settings?section=admin-security">Change password</Link>
                </Button>
              </div>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Appearance</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Light, dark, or follow your device. This is the same setting as the top-bar switch.</p>
            <div className="mt-3"><ThemePreference /></div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Money &amp; dates</p>
            <div className="mt-3 space-y-3">
              <SettingRow label="Currency" hint="Used on reports, statements and rent amounts.">
                <Select name="currency" defaultValue={profile?.currency || "KES"}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="KES">Kenyan shilling (KES)</SelectItem>
                    <SelectItem value="USD">US dollar (USD)</SelectItem>
                    <SelectItem value="UGX">Ugandan shilling (UGX)</SelectItem>
                    <SelectItem value="TZS">Tanzanian shilling (TZS)</SelectItem>
                    <SelectItem value="NGN">Nigerian naira (NGN)</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <SettingRow label="Timezone" hint="Used for due dates, reminders and timestamps.">
                <Select name="timezone" defaultValue={profile?.timezone || "Africa/Nairobi"}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Africa/Nairobi">East Africa Time (Nairobi)</SelectItem>
                    <SelectItem value="Africa/Kampala">East Africa Time (Kampala)</SelectItem>
                    <SelectItem value="Africa/Dar_es_Salaam">East Africa Time (Dar es Salaam)</SelectItem>
                    <SelectItem value="Africa/Lagos">West Africa Time (Lagos)</SelectItem>
                    <SelectItem value="Africa/Johannesburg">South Africa Standard Time</SelectItem>
                    <SelectItem value="UTC">UTC</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <SettingRow label="Date format">
                <Select name="date_format" defaultValue={profile?.date_format || "DD/MM/YYYY"}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                    <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                    <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <SettingRow label="Time format">
                <Select name="time_format" defaultValue={savedPrefs.time_format || "24"}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="24">24 hour</SelectItem>
                    <SelectItem value="12">12 hour</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
              <SettingRow label="First day of the week">
                <Select name="start_of_week" defaultValue={savedPrefs.start_of_week || "monday"}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monday">Monday</SelectItem>
                    <SelectItem value="sunday">Sunday</SelectItem>
                  </SelectContent>
                </Select>
              </SettingRow>
            </div>
          </div>

          <CardFooter note="Personal preferences are saved to your account.">
            <Button type="submit" size="sm" className="rounded-lg">Save preferences</Button>
          </CardFooter>
        </form>
</SettingsCard>

<SettingsCard title="Shortcuts" description="Jump to the settings you use most.">
        <div className="grid gap-px bg-border/60 sm:grid-cols-2">
          {[
            { href: "/dashboard/settings?section=my-notifications", title: "Notifications", detail: "Rent alerts, maintenance and monthly reports." },
            { href: "/dashboard/settings?section=my-workspaces", title: "Workspaces", detail: "Switch or review your workspaces." },
            { href: "/dashboard/settings?section=admin-security", title: "Security", detail: "Password, two-factor and active sessions." },
            { href: "/dashboard/settings/backup", title: "Backups", detail: "Download or restore workspace data." },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="block bg-card px-5 py-4 transition-colors hover:bg-muted/40">
              <p className="text-[13.5px] font-medium text-foreground">{item.title}</p>
              <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">{item.detail}</p>
            </Link>
          ))}
        </div>
</SettingsCard>

<SettingsCard title="Account" description="Sign out everywhere, or close your account.">
        <div className="divide-y divide-border/60">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <p className="text-[13.5px] font-medium text-foreground">Active sessions</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">Sign out everywhere if you no longer trust a device.</p>
            </div>
            <SignOutAllDevicesButton />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <p className="text-[13.5px] font-medium text-destructive">Delete account</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">Permanently remove your account and its data. This cannot be undone.</p>
            </div>
            <DeleteAccountButton />
          </div>
        </div>
</SettingsCard>
        </>
)}

      {section === "my-notifications" && (
<SettingsCard id="my-notifications" title="Notifications" description="Choose which inbox, email, browser and mobile notifications you receive.">
        <form action={updateNotifications}>
          <div className="divide-y divide-border/60">
            {notificationRows.map((item) => (
              <SettingRow key={item.name} label={item.title} hint={item.description} htmlFor={item.name}>
                <div className="flex sm:justify-end">
                  <Switch id={item.name} name={item.name} defaultChecked={item.enabled} />
                </div>
              </SettingRow>
            ))}
          </div>
          <CardFooter note={`Email delivery, sent to ${user.email}.`}>
            <Button type="submit" size="sm" className="rounded-lg">Update notifications</Button>
          </CardFooter>
        </form>
        <div className="border-t border-border/60 p-5">
          <p className="text-[13.5px] font-medium text-foreground">SMS reminders</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">For tenants who have no email address.</p>
          <div className="mt-3"><SmsSettingsCard /></div>
        </div>
      </SettingsCard>
)}

      {section === "my-workspaces" && (
<SettingsCard id="my-workspaces" title="Workspaces" description="The workspaces your account can open, and the active one.">
        <div className="divide-y divide-border/60">
          {userWorkspaces.length === 0 ? (
            <div className="px-5 py-4">
              <p className="text-[13px] leading-5 text-muted-foreground">
                No workspaces were found for this account. Open the company page to set up a workspace.
              </p>
            </div>
          ) : (
            userWorkspaces.map((workspace) => (
              <div key={workspace.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="break-words text-[13.5px] font-medium text-foreground">{workspace.name}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {workspace.type === "company" ? "Company workspace" : "Personal workspace"} · {workspace.role}
                  </p>
                </div>
                {workspace.id === activeWorkspaceId ? (
                  <StatusPill tone="success" dot>Active</StatusPill>
                ) : (
                  <WorkspaceSwitchButton workspaceId={workspace.id} />
                )}
              </div>
            ))
          )}
          <div className="px-5 py-4">
            <Button asChild size="sm" className="rounded-lg">
              <Link href="/dashboard/company">Open company workspace</Link>
            </Button>
            <p className="mt-2 text-[12px] text-muted-foreground">
              Create a new company workspace from the company page.
            </p>
          </div>
        </div>
        <div id="workspace-settings" className="border-t border-border/60 px-5 py-4">
          <p className="text-[13.5px] font-medium text-foreground">Workspace settings</p>
          <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">
            Active workspace: <span className="font-medium text-foreground">{activeWorkspaceLabel}</span>. Rename it,
            update its address and manage its people from the pages below.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
              <Link href="/dashboard/settings?section=admin-general">General settings</Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
              <Link href="/dashboard/company">People &amp; access</Link>
            </Button>
          </div>
        </div>
      </SettingsCard>
)}

      {section === "my-chat" && (
<SettingsCard id="my-chat" title="Chat" description="Your personal chat messages.">
        <ChatManager initial={(dbChatMessages as any) || []} initialHasMore={chatHasMore} />
      </SettingsCard>
)}

      {section === "my-backups" && (
<SettingsCard id="my-backups" title="Backups" description="Backup and restore workspace data.">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[13px] text-muted-foreground">Create, download and restore workspace backups.</p>
          <Button asChild size="sm" className="rounded-lg"><Link href="/dashboard/settings/backup">Open backup manager</Link></Button>
        </div>
      </SettingsCard>
)}


      {section === "help-center" && (
<SettingsCard id="help-center" title="Help center" description="Documentation and support.">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[13px] text-muted-foreground">Read guides and contact support.</p>
          <Button asChild variant="outline" size="sm" className="rounded-lg bg-card"><Link href="/help">Open help center</Link></Button>
        </div>
      </SettingsCard>
)}

    </div>
  )
}
