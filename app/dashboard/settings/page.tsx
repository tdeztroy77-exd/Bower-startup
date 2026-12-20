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
import { TaskTypesManager } from "@/components/settings/task-types-manager"
import { ChatManager } from "@/components/settings/chat-manager"
import { DeleteAccountButton } from "@/components/settings/delete-account-button"
import { SmsSettingsCard } from "@/components/sms-settings-card"
import { ChangePasswordForm } from "@/components/settings/change-password-form"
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

const spaces = [
  { name: "Maintenance", owner: "Dez Troy", shared: "Everyone in workspace" },
  { name: "Finance", owner: "Dez Troy", shared: "Finance team" },
]

const taskTypes = ["Task", "Bug", "Feature", "Maintenance request"]

const connectedApps = ["Slack", "Google Calendar", "QuickBooks", "Stripe"]

// Only services with real credentials or stored links count as connected.
const connectionConfigured: Record<string, boolean> = {
  Slack: false,
  "Google Calendar": false,
  QuickBooks: false,
  Stripe: Boolean(process.env.STRIPE_SECRET_KEY),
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

  const [propertiesCount, tenantsCount, paymentsCount] = await Promise.all([
    supabase.from("properties").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("tenants").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("rent_payments").select("id", { count: "exact", head: true }).eq("user_id", user.id),
  ])

  const { data: auditLogs } = section === "admin-audit"
    ? await supabase.from("audit_log").select("action, target_type, target_id, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20)
    : { data: [] }

  const { data: teamMembers } = section === "admin-roles"
    ? await supabase.from("team_members").select("id, name, email, role, status, job_title, avatar_url").order("name")
    : { data: [] }

  const { data: dbSpaces } = section === "features-spaces"
    ? await supabase.from("spaces").select("id, name, description, created_at").eq("user_id", user.id).order("created_at", { ascending: false })
    : { data: [] }

  const { data: dbTaskTypes } = section === "features-task-types"
    ? await supabase.from("task_types").select("id, name, created_at").eq("user_id", user.id).order("created_at", { ascending: false })
    : { data: [] }

  const { data: dbChatMessages } = section === "my-chat"
    ? await supabase.from("chat_messages").select("id, body, created_at").eq("user_id", user.id).is("deleted_at", null).order("created_at", { ascending: true })
    : { data: [] }

  const { data: upgradeSub } = section === "admin-upgrade"
    ? await supabase.from("subscriptions").select("plan_code, plans(name)").eq("user_id", user.id).maybeSingle()
    : { data: null }

  const { data: dbConnections } = section === "admin-connections"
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
        <div className="px-5 py-4">
          <p className="text-[13px] text-muted-foreground">Create teams and assign shared spaces, tasks and reports.</p>
        </div>
      </SettingsCard>
)}

      {section === "admin-upgrade" && (
<SettingsCard id="admin-upgrade" title="Upgrade" description="Plan limits and premium features.">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[13.5px] font-medium text-foreground">Current plan: {(upgradeSub as any)?.plans?.name || (upgradeSub as any)?.plan_code || "Starter"}</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Upgrade for more spaces, automations and storage.</p>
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

      {section === "admin-roles" && (
<SettingsCard id="admin-roles" title="Roles & permissions" description="Control what each role can do.">
        <div className="divide-y divide-border/60">
          {(teamMembers || []).length === 0 ? (
            <div className="px-5 py-4">
              <p className="text-[13px] text-muted-foreground">No team members found for this workspace.</p>
            </div>
          ) : (
            (teamMembers || []).map((m: any) => (
              <div key={m.id} className="flex items-center justify-between px-5 py-3">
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
                <span className="text-[12px] font-medium text-muted-foreground">{m.role}</span>
              </div>
            ))
          )}
        </div>
      </SettingsCard>
)}

      {section === "admin-audit" && (
<SettingsCard id="admin-audit" title="Audit logs" description="Track changes made in the workspace.">
        <div className="divide-y divide-border/60">
          {(auditLogs || []).length === 0 ? (
            <div className="px-5 py-4">
              <p className="text-[13px] text-muted-foreground">No admin actions recorded yet.</p>
            </div>
          ) : (
            (auditLogs || []).map((log: any, i: number) => (
              <div key={i} className="flex items-center justify-between px-5 py-3">
                <div>
                  <p className="text-[13.5px] font-medium text-foreground">{log.action}</p>
                  <p className="text-[12px] text-muted-foreground">{log.target_type || ""}{log.target_id ? ` · ${log.target_id}` : ""}</p>
                </div>
                <span className="text-[11px] text-muted-foreground">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      </SettingsCard>
)}

      {section === "admin-connections" && (
<SettingsCard id="admin-connections" title="Connections" description="Connected services and accounts.">
        <div className="divide-y divide-border/60">
          <GoogleConnection
            connected={((dbConnections as any) || []).some((c: any) => c.provider === "google")}
            accountEmail={(((dbConnections as any) || []).find((c: any) => c.provider === "google")?.account_email) || null}
          />
          {connectedApps.filter((a) => a !== "Google Calendar").map((app) => (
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
            <p className="mt-0.5 text-[12px] leading-5 text-muted-foreground">Keep your account secure by enabling 2FA via SMS or an authenticator app.</p>
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2">
                <span className="text-[13px]">Text message (SMS)</span>
                <Switch defaultChecked={false} />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2">
                <span className="text-[13px]">Authenticator app (TOTP)</span>
                <Switch defaultChecked={false} />
              </div>
            </div>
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
      </SettingsCard>
)}


      {section === "integrations-apps" && (
<SettingsCard id="integrations-apps" title="App center" description="Install and manage integrations.">
        <div className="divide-y divide-border/60">
          {connectedApps.map((app) => (
            <div key={app} className="flex items-center justify-between gap-3 px-5 py-3">
              <p className="text-[13.5px] font-medium text-foreground">{app}</p>
              <div className="flex items-center gap-2">
                {connectionConfigured[app] ? (
                  <>
                    <StatusPill tone="success" dot>Connected</StatusPill>
                    <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
                      <Link href="/dashboard/billing">Open billing</Link>
                    </Button>
                  </>
                ) : (
                  <StatusPill tone="neutral" dot>Not connected</StatusPill>
                )}
              </div>
            </div>
          ))}
          <div className="px-5 py-4">
            <p className="text-[12px] text-muted-foreground">More apps appear here when their connection is ready.</p>
          </div>
        </div>
      </SettingsCard>
)}

      {section === "integrations-import-export" && (
<SettingsCard id="integrations-import-export" title="Imports & exports" description="Bring in tasks, docs and chats from another tool or a file.">
        <div className="divide-y divide-border/60">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <p className="text-[13.5px] font-medium text-foreground">Import data</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">Bring tasks, docs and chats from another tool or file.</p>
            </div>
            <Button asChild size="sm" className="rounded-lg"><Link href="/dashboard/settings/backup">Import</Link></Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <p className="text-[13.5px] font-medium text-foreground">Export data</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">Download a snapshot of this workspace.</p>
            </div>
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm" className="rounded-lg bg-card"><a href="/api/export?format=json" download>JSON</a></Button>
              <Button asChild variant="outline" size="sm" className="rounded-lg bg-card"><a href="/api/export?format=csv" download>CSV</a></Button>
            </div>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Accounting export</p>
            <p className="mb-3 mt-0.5 text-[12px] text-muted-foreground">Balanced double-entry journal for an accountant.</p>
            <AccountingExport />
          </div>
        </div>
      </SettingsCard>
)}

      {section === "integrations-email" && (
<SettingsCard id="integrations-email" title="Email integration" description="Send and receive emails without leaving Bower.">
        <form action={updatePreferences} className="divide-y divide-border/60">
          <SettingRow label="Enable email integration" hint="Send and receive email in this workspace.">
            <div className="flex sm:justify-end"><input type="hidden" name="email_integration_enabled" value="off" /><Switch name="email_integration_enabled" defaultChecked={savedPrefs.email_integration_enabled !== "off"} /></div>
          </SettingRow>
          <SettingRow label="Enabled in" hint="Choose which spaces can send and receive email.">
            <Select name="email_integration_space" defaultValue={savedPrefs.email_integration_space || "maintenance"}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(spaces || []).map((space: any) => <SelectItem key={space.name} value={space.name.toLowerCase()}>{space.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow label="Post email replies as" hint="How replies are posted.">
            <Select name="email_reply_mode" defaultValue={savedPrefs.email_reply_mode || "comments"}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="comments">Comments</SelectItem>
                <SelectItem value="tasks">Tasks</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
          <div className="px-5 py-4">
            <p className="text-[13px] text-muted-foreground">No email accounts linked yet.</p>
            <Button type="submit" size="sm" className="mt-3 rounded-lg">Save</Button>
          </div>
        </form>
      </SettingsCard>
)}


      {section === "my-preferences" && (
<SettingsCard id="my-preferences" title="Preferences" description="Personal information, appearance, language and typing.">
        <form action={updatePreferences} className="divide-y divide-border/60">
          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Profile</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Your personal information and account security settings.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="text-[12px]">Avatar</Label>
                <div className="mt-1 grid size-12 place-items-center rounded-2xl bg-secondary text-[16px] font-semibold text-primary">{avatarInitial}</div>
              </div>
              <div>
                <Label className="text-[12px]">Full name</Label>
                <Input defaultValue={profile?.full_name || ""} className="mt-1" />
              </div>
              <div>
                <Label className="text-[12px]">Email</Label>
                <Input defaultValue={user.email || ""} disabled className="mt-1 bg-muted" />
              </div>
              <div>
                <Label className="text-[12px]">Password</Label>
                <Button variant="outline" size="sm" className="mt-1 rounded-lg bg-card">Change password</Button>
              </div>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Appearance</p>
            <div className="mt-3 space-y-3">
              <SettingRow label="Theme color" hint="Choose a preferred theme.">
                <Select name="theme_color" defaultValue="default"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">Default</SelectItem></SelectContent></Select>
              </SettingRow>
              <SettingRow label="Color mode" hint="Light, dark or auto.">
                <Select name="color_mode" defaultValue="light"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="light">Light</SelectItem><SelectItem value="dark">Dark</SelectItem><SelectItem value="auto">Auto</SelectItem></SelectContent></Select>
              </SettingRow>
              <SettingRow label="High contrast mode" hint="High contrast for increased accessibility.">
                <div className="flex sm:justify-end"><input type="hidden" name="high_contrast_mode" value="off" /><Switch name="high_contrast_mode" defaultChecked={savedPrefs.high_contrast_mode === "on"} /></div>
              </SettingRow>
              <SettingRow label="Brain" hint="Pick the look the mascot wears.">
                <Select name="brain" defaultValue="default"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">Default</SelectItem><SelectItem value="classic">Classic</SelectItem><SelectItem value="pencil">Pencil</SelectItem><SelectItem value="headset">Headset</SelectItem><SelectItem value="coffee">Coffee mug</SelectItem></SelectContent></Select>
              </SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Language & region</p>
            <div className="mt-3 space-y-3">
              <SettingRow label="Language"><Select name="language" defaultValue="en"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="en">English</SelectItem></SelectContent></Select></SettingRow>
              <SettingRow label="Timezone"><Select name="timezone" defaultValue="Africa/Nairobi"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Africa/Nairobi">East Africa Time</SelectItem><SelectItem value="UTC">UTC</SelectItem></SelectContent></Select></SettingRow>
              <SettingRow label="Notify me of timezone changes"><div className="flex sm:justify-end"><input type="hidden" name="notify_timezone_changes" value="off" /><Switch name="notify_timezone_changes" defaultChecked={savedPrefs.notify_timezone_changes !== "off"} /></div></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Time & date format</p>
            <div className="mt-3 space-y-3">
              <SettingRow label="Start of the calendar week"><Select name="start_of_week" defaultValue="monday"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="sunday">Sunday</SelectItem><SelectItem value="monday">Monday</SelectItem></SelectContent></Select></SettingRow>
              <SettingRow label="Time format"><Select name="time_format" defaultValue="24"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="24">24 hour</SelectItem><SelectItem value="12">12 hour</SelectItem></SelectContent></Select></SettingRow>
              <SettingRow label="Date format"><Select name="date_format" defaultValue="DD/MM/YYYY"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem><SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem><SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem></SelectContent></Select></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Choose where Bower opens</p>
            <div className="mt-3">
              <SettingRow label="Opens to"><Select name="opens_to" defaultValue="home"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="home">Home</SelectItem><SelectItem value="tasks">Tasks</SelectItem></SelectContent></Select></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Writing & shortcuts</p>
            <div className="mt-3 space-y-2">
              <SettingRow label="Don't post comments with Enter" hint="Use Control Enter to send comments."><div className="flex sm:justify-end"><input type="hidden" name="comments_enter_to_send" value="off" /><Switch name="comments_enter_to_send" defaultChecked={savedPrefs.comments_enter_to_send === "on"} /></div></SettingRow>
              <SettingRow label="Markdown" hint="Format as you type with Markdown."><div className="flex sm:justify-end"><input type="hidden" name="markdown_enabled" value="off" /><Switch name="markdown_enabled" defaultChecked={savedPrefs.markdown_enabled !== "off"} /></div></SettingRow>
              <SettingRow label="Keyboard shortcuts" hint="Use keyboard shortcuts to navigate."><div className="flex sm:justify-end"><input type="hidden" name="keyboard_shortcuts" value="off" /><Switch name="keyboard_shortcuts" defaultChecked={savedPrefs.keyboard_shortcuts !== "off"} /></div></SettingRow>
              <SettingRow label="Block select all" hint="Press Control A to select all text."><div className="flex sm:justify-end"><input type="hidden" name="block_select_all" value="off" /><Switch name="block_select_all" defaultChecked={savedPrefs.block_select_all !== "off"} /></div></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Talk to text</p>
            <div className="mt-3 space-y-3">
              <SettingRow label="Writing style"><Select defaultValue="cleaned"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="cleaned">Cleaned up and easy to read</SelectItem></SelectContent></Select></SettingRow>
              <SettingRow label="Dictation language"><Select defaultValue="en"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="en">English</SelectItem></SelectContent></Select></SettingRow>
              <SettingRow label="Voice commands" hint="Say commands while you talk."><div className="flex sm:justify-end"><input type="hidden" name="voice_commands" value="off" /><Switch name="voice_commands" defaultChecked={savedPrefs.voice_commands !== "off"} /></div></SettingRow>
              <SettingRow label="Instructions" hint="Anything else to follow when dictating." align="start">
                <Textarea defaultValue="Use British spelling. No emoji." />
              </SettingRow>
              <SettingRow label="Use what you're working on" hint="Names from the current item help spell words."><div className="flex sm:justify-end"><input type="hidden" name="use_working_context" value="off" /><Switch name="use_working_context" defaultChecked={savedPrefs.use_working_context !== "off"} /></div></SettingRow>
              <SettingRow label="Learn from my corrections" hint="Add corrected terms to your dictionary."><div className="flex sm:justify-end"><input type="hidden" name="learn_from_corrections" value="off" /><Switch name="learn_from_corrections" defaultChecked={savedPrefs.learn_from_corrections !== "off"} /></div></SettingRow>
              <SettingRow label="Dictionary" hint="No words yet."><Button variant="outline" size="sm" className="rounded-lg bg-card">Manage</Button></SettingRow>
              <SettingRow label="Microphone shortcut" hint="Hold to talk in a comment."><Input defaultValue="Alt V" /></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Feedback & delight</p>
            <div className="mt-3 space-y-2">
              <SettingRow label="Toast messages" hint="Show a short message after each action."><div className="flex sm:justify-end"><input type="hidden" name="toast_messages" value="off" /><Switch name="toast_messages" defaultChecked={savedPrefs.toast_messages !== "off"} /></div></SettingRow>
              <SettingRow label="Inbox quotes" hint="Show celebratory quotes."><div className="flex sm:justify-end"><input type="hidden" name="inbox_quotes" value="off" /><Switch name="inbox_quotes" defaultChecked={savedPrefs.inbox_quotes === "on"} /></div></SettingRow>
              <SettingRow label="Celebrations" hint="Show confetti on completion."><div className="flex sm:justify-end"><input type="hidden" name="celebrations" value="off" /><Switch name="celebrations" defaultChecked={savedPrefs.celebrations === "on"} /></div></SettingRow>
              <SettingRow label="Verified checkmark" hint="Show your verified checkmark."><div className="flex sm:justify-end"><input type="hidden" name="verified_checkmark" value="off" /><Switch name="verified_checkmark" defaultChecked={savedPrefs.verified_checkmark === "on"} /></div></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Performance & desktop</p>
            <div className="mt-3 space-y-2">
              <SettingRow label="Performance mode" hint="Turn off non-essential features."><div className="flex sm:justify-end"><input type="hidden" name="performance_mode" value="off" /><Switch name="performance_mode" defaultChecked={savedPrefs.performance_mode === "on"} /></div></SettingRow>
              <SettingRow label="Detect desktop app"><div className="flex sm:justify-end"><input type="hidden" name="detect_desktop_app" value="off" /><Switch name="detect_desktop_app" defaultChecked={savedPrefs.detect_desktop_app !== "off"} /></div></SettingRow>
              <SettingRow label="Browser tab limits" hint="Set how many tabs stay active."><Input type="number" defaultValue="8" /></SettingRow>
              <SettingRow label="Use cursor pointer" hint="Pointer cursor on interactive elements."><div className="flex sm:justify-end"><input type="hidden" name="use_cursor_pointer" value="off" /><Switch name="use_cursor_pointer" defaultChecked={savedPrefs.use_cursor_pointer === "on"} /></div></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Link & mention display</p>
            <div className="mt-3 space-y-2">
              <SettingRow label="Rich link previews" hint="Paste a link and turn it into a preview card."><div className="flex sm:justify-end"><input type="hidden" name="rich_link_previews" value="off" /><Switch name="rich_link_previews" defaultChecked={savedPrefs.rich_link_previews !== "off"} /></div></SettingRow>
              <SettingRow label="Ask to add task to priorities" hint="Prompt after assigning a task."><div className="flex sm:justify-end"><input type="hidden" name="ask_add_task_priorities" value="off" /><Switch name="ask_add_task_priorities" defaultChecked={savedPrefs.ask_add_task_priorities === "on"} /></div></SettingRow>
              <SettingRow label="Show status in mentions"><div className="flex sm:justify-end"><input type="hidden" name="show_status_in_mentions" value="off" /><Switch name="show_status_in_mentions" defaultChecked={savedPrefs.show_status_in_mentions !== "off"} /></div></SettingRow>
              <SettingRow label="Show assignee in mentions"><div className="flex sm:justify-end"><input type="hidden" name="show_assignee_in_mentions" value="off" /><Switch name="show_assignee_in_mentions" defaultChecked={savedPrefs.show_assignee_in_mentions === "on"} /></div></SettingRow>
              <SettingRow label="Show custom ID in mentions"><div className="flex sm:justify-end"><input type="hidden" name="show_custom_id_in_mentions" value="off" /><Switch name="show_custom_id_in_mentions" defaultChecked={savedPrefs.show_custom_id_in_mentions === "on"} /></div></SettingRow>
              <SettingRow label="Show task IDs in mentions picker"><div className="flex sm:justify-end"><input type="hidden" name="show_task_ids_in_mentions_picker" value="off" /><Switch name="show_task_ids_in_mentions_picker" defaultChecked={savedPrefs.show_task_ids_in_mentions_picker === "on"} /></div></SettingRow>
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Marketing phone number</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">For sales outreach only. Separate from your 2FA number.</p>
            <div className="mt-3">
              <Input defaultValue="0712 123456" />
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">ClickUp support login permissions</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Allow support specialists to access your account to troubleshoot.</p>
            <div className="mt-3 flex sm:justify-start">
              <input type="hidden" name="support_login_permissions" value="off" /><Switch name="support_login_permissions" defaultChecked={savedPrefs.support_login_permissions === "on"} />
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground">Sessions</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Log out of all sessions.</p>
            <div className="mt-3">
              <SignOutAllDevicesButton />
            </div>
          </div>

          <div className="px-5 py-4">
            <p className="text-[13.5px] font-medium text-foreground text-destructive">Danger zone</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Proceed with caution.</p>
            <div className="mt-3">
              <DeleteAccountButton />
            </div>
          </div>
        </form>
        <CardFooter note="Personal preferences are saved to your account.">
          <Button type="submit" size="sm" className="rounded-lg">Save preferences</Button>
        </CardFooter>
      </SettingsCard>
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
        <ChatManager initial={(dbChatMessages as any) || []} />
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

      <div className="rounded-2xl border border-border/70 bg-card px-5 py-4 shadow-[0_1px_2px_rgba(12,20,17,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[13.5px] font-medium text-foreground">Log out</p>
            <p className="mt-0.5 text-[12px] text-muted-foreground">Sign out of this workspace.</p>
          </div>
          <Button variant="outline" size="sm" className="rounded-lg bg-card">Log out</Button>
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 pb-4 text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground/70">Bower</span>
        <span aria-hidden>·</span>
        <span>© {new Date().getFullYear()}</span>
      </footer>
    </div>
  )
}
