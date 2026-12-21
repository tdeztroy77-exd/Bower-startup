# Settings and connections inventory

Source: `app/dashboard/settings/page.tsx`, `components/dashboard-sidebar.tsx`,
`components/settings/*`, `lib/actions/settings.ts`, `lib/email/send.ts`,
`lib/sms/provider.ts`, `lib/mpesa/daraja.ts`, `lib/stripe.ts`.

Status key:
- **REAL** — reads and writes a real data source; has an effect.
- **PARTIAL** — some controls are wired, some are not.
- **PLACEHOLDER** — UI only; no persistence, no handler, or hardcoded data.

## Settings sections (sidebar: "All settings")

### Admin

| Section (`?section=`) | Title | Status | Notes |
|---|---|---|---|
| `admin-general` | General | REAL | `updateProfile` writes `user_profiles` + `companies`. |
| `admin-people` | People | REAL (link) | Opens `/dashboard/company` (real member management). |
| `admin-team` | Team | REAL | `teams` table (101), `/api/teams` + `/api/teams/[id]`, `TeamManager`. |
| `admin-upgrade` | Upgrade | REAL (link) | Reads `subscriptions` + `plans`; opens `/dashboard/billing`. |
| `admin-billing` | Billing | REAL (link) | Opens `/dashboard/billing`. |
| `admin-roles` | Roles & permissions | REAL | `RolesManager` writes `team_members.role` through `/api/company/members`. |
| `admin-audit` | Audit logs | REAL | `AuditLogsManager` reads `/api/audit-logs` with cursor pagination. |
| `admin-connections` | Connections | REAL | Google, Slack and QuickBooks OAuth (stored in `oauth_connections`) plus Stripe when `STRIPE_SECRET_KEY` is set. |
| `admin-security` | Security | REAL | Password, sign-out-all-devices and TOTP two-factor (`/api/2fa`), all via Firebase/Supabase. |

### Features

| Section | Title | Status | Notes |
|---|---|---|---|
| `features-automations` | Automations | REAL | `automations` + `automation_runs` (98); `AutomationsManager` + `/api/automations`. |
| `features-spaces` | Spaces | REAL | `spaces` table (92); `SpacesManager` + `/api/spaces`. |
| `features-task-types` | Task types | REAL | `task_types` table (92); `TaskTypesManager` + `/api/task-types`. |
| `features-time-tracking` | Time tracking | REAL | `time_entries` (99); preferences persist; `TimeEntriesManager` + `/api/time-entries`. |
| `features-work-schedules` | Work schedules | REAL | `work_schedules` (100); preferences persist; `WorkSchedulesManager` + `/api/work-schedules`. |

### Integrations

| Section | Title | Status | Notes |
|---|---|---|---|
| `integrations-apps` | App center | REAL | Shows real state of Google, Slack, QuickBooks (`oauth_connections`) and Stripe (env); links to Connections or Billing. |
| `integrations-import-export` | Imports & exports | REAL | JSON/CSV export, accounting export, and backup import at `/dashboard/settings/backup`. |
| `integrations-email` | Email | REAL | Shows outgoing mail status (`RESEND_API_KEY` / `EMAIL_FROM`) and what Bower sends (invitations, signature requests, signed copies). Owner copy switch persists. |

### My settings

| Section | Title | Status | Notes |
|---|---|---|---|
| `my-preferences` | Preferences | REAL | Profile (name, phone, password link), theme (bound to `next-themes`), currency, timezone, date/time format, first day of week. Save button is inside the form. `updatePreferences` only writes submitted columns and merges the `preferences` jsonb. |
| `my-notifications` | Notifications | REAL | `updateNotifications` writes `notification_preferences`. SMS card is real (`/api/sms/settings`). |
| `my-workspaces` | Workspaces | REAL | Lists canonical workspaces, marks the active one, switches via `/api/workspaces/active`. |
| `my-chat` | Chat | REAL | `chat_messages` (93/95/96) with realtime; `ChatManager` + `/api/chat-messages`. |
| `my-backups` | Backups | REAL (link) | Opens `/dashboard/settings/backup`. |

### Help

| Section | Title | Status | Notes |
|---|---|---|---|
| `help-center` | Help center | REAL (link) | Opens `/help`. |

## Connection types

| App | Configured via | Persisted | UI |
|---|---|---|---|
| Google Calendar | OAuth (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`) | `oauth_connections` | App center + Connections |
| Slack | OAuth (`SLACK_CLIENT_ID`/`SLACK_CLIENT_SECRET`) | `oauth_connections` | App center + Connections |
| QuickBooks | OAuth (`QUICKBOOKS_CLIENT_ID`/`QUICKBOOKS_CLIENT_SECRET`) | `oauth_connections` | App center + Connections |
| Stripe | env (`STRIPE_SECRET_KEY`) | billing tables | App center + Billing |
| Supabase | env (`SUPABASE_*`) | n/a | n/a |
| M-Pesa / Daraja | env (`MPESA_*`) | `paybills`, `c2b_transactions` | `/dashboard/paybill` |
| SMS (Africa's Talking) | env (`AFRICASTALKING_*`) | `sms_settings`, `sms_messages` | SMS card; delivery receipts at `/api/webhooks/sms` |
| Email (Resend) | env (`RESEND_API_KEY`, `EMAIL_FROM`) | `document_deliveries` | Email section |

## Removed placeholder-only settings

The earlier ClickUp-copied fields were removed or replaced with real Bower
settings: Brain mascot, talk-to-text, marketing phone, ClickUp support login,
inbox quotes, celebrations, verified checkmark, browser tab limits, mentions
display, performance mode, desktop detection, link previews and the
non-existent "Tasks" destination.

## Migrations still to apply on the live database

`92-settings-tables-rls.sql` through `104-property-late-fee-policy.sql`
(`p_2026_12_003` through `p_2026_12_015` in `lib/system.ts`). Apply them with
the migration runner or the Supabase SQL editor.
