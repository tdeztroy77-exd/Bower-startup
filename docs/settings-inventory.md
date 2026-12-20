# Settings and connections inventory

Source: `app/dashboard/settings/page.tsx`, `components/dashboard-sidebar.tsx`,
`lib/actions/settings.ts`, `lib/sms/provider.ts`, `lib/mpesa/daraja.ts`,
`lib/stripe.ts`, `components/sms-settings-card.tsx`, `components/backup-manager.tsx`.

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
| `admin-team` | Team | PLACEHOLDER | Static text; "Create teams" has no handler. |
| `admin-upgrade` | Upgrade | PLACEHOLDER | Hardcoded "Current plan: Starter"; "Upgrade plan" button has no handler. |
| `admin-billing` | Billing | REAL (link) | Opens `/dashboard/billing`. |
| `admin-roles` | Roles & permissions | PLACEHOLDER | Five roles with "Edit" buttons that do nothing. |
| `admin-audit` | Audit logs | PLACEHOLDER | "Recent admin actions will appear here"; no data source. |
| `admin-connections` | Connections | PARTIAL | Status is now honest: only Stripe shows Connected, and only when `STRIPE_SECRET_KEY` is set. No connect/disconnect action yet. |
| `admin-security` | Security | PARTIAL | Change password + sign-out-all-devices are real (Firebase). 2FA switches (SMS/TOTP) have no backend. |

### Features

| Section | Title | Status | Notes |
|---|---|---|---|
| `features-automations` | Automations | PLACEHOLDER | Switch `defaultChecked` not persisted; "Open automations manager" no handler. |
| `features-spaces` | Spaces | PLACEHOLDER | Hardcoded `spaces`; "Edit"/"Create space" no handlers. |
| `features-task-types` | Task types | PLACEHOLDER | Hardcoded `taskTypes`; "Edit"/"Add task type" no handlers. |
| `features-time-tracking` | Time tracking | PLACEHOLDER | Switches/selects not persisted. |
| `features-work-schedules` | Work schedules | PLACEHOLDER | Select/input not persisted. |

### Integrations

| Section | Title | Status | Notes |
|---|---|---|---|
| `integrations-apps` | App center | PARTIAL | Status is honest (Stripe conditional on env; others Not connected). No install action yet. |
| `integrations-import-export` | Imports & exports | PARTIAL | JSON/CSV export (`/api/export`) and accounting export are real. "Import" button has no handler. |
| `integrations-email` | Email integration | PLACEHOLDER | Switches not persisted; "Link email account" no handler; "No email accounts linked yet" always. |

### My settings

| Section | Title | Status | Notes |
|---|---|---|---|
| `my-preferences` | Preferences | PLACEHOLDER | No form action; "Save preferences" button does nothing; cosmetic switches only. |
| `my-notifications` | Notifications | REAL | `updateNotifications` writes `notification_preferences`. SMS card is real (`/api/sms/settings`). |
| `my-workspaces` | Workspaces | REAL | Lists canonical workspaces (`listUserWorkspaces`), marks the active one, switches via `/api/workspaces/active`. |
| `my-chat` | Chat | PLACEHOLDER | Switches not persisted. |
| `my-backups` | Backups | PLACEHOLDER | "Create backup"/"Restore" buttons do nothing. (Real backup UI exists at `/dashboard/settings/backup`.) |

### Help

| Section | Title | Status | Notes |
|---|---|---|---|
| `help-center` | Help center | REAL (link) | Opens `/help`. |

### Separate pages

| Route | Status | Notes |
|---|---|---|
| `/dashboard/settings/backup` | REAL | `BackupManager` with list, schedule (`auto_backup`, `auto_backup_frequency`), runs. |
| `/dashboard/settings/system` | n/a | Not present in current tree. |

## Connection types

### UI-listed (admin-connections / integrations-apps)

Connection state is now honest: Stripe shows Connected only when `STRIPE_SECRET_KEY` is configured; the others show Not connected. None has a stored record or a connect/disconnect action yet.

| App | Listed as | Real integration? |
|---|---|---|
| Slack | Not connected | No |
| Google Calendar | Not connected | No |
| QuickBooks | Not connected | No |
| Stripe | Connected when `STRIPE_SECRET_KEY` is set | Partial — Stripe is used for billing (`lib/stripe.ts`, `/dashboard/billing`), but the connection card is not wired to it. |

### Real integrations (env-based, no settings UI except where noted)

| Integration | Configured via | Persisted settings | UI |
|---|---|---|---|
| Supabase (auth + storage) | env (`SUPABASE_*`) | n/a | n/a |
| M-Pesa / Daraja | env (`MPESA_*`) | `paybills`, `c2b_transactions` | `/dashboard/paybill` (real) |
| Stripe (billing) | env (`STRIPE_SECRET_KEY`) | billing tables | `/dashboard/billing` (real) |
| SMS (Africa's Talking) | env (`AFRICASTALKING_*`) | `sms_settings`, `sms_messages` | `SmsSettingsCard` (real) |
| Email | none | none | None (placeholder card) |
| Accounting export | n/a (derived) | none | `AccountingExport` (real, CSV) |

## Placeholder-only settings that need purpose

Grouped by what is missing. These are the items to make applicable or remove from the UI.

1. **Fake connection state** — `admin-connections` and `integrations-apps` claim Slack/Google Calendar/QuickBooks/Stripe are connected. Either store real connection records (OAuth tokens, status) or show "Not connected" with a real connect action.
2. **Team/roles/audit** — `admin-team`, `admin-roles`, `admin-audit` have no data model. Either implement (teams, role permissions, audit log table) or remove the sections.
3. **Upgrade/billing upsell** — `admin-upgrade` has no plan/billing logic. Wire to `/dashboard/billing` or the subscription tables (`subscriptions`, `subscription_payments`).
4. **Automations** — no automation rules table or runner. Either implement or remove.
5. **Spaces** — no spaces table or sharing model. Either implement or remove.
6. **Task types** — no custom task-type storage. Either implement or remove.
7. **Time tracking / work schedules** — no time-entry or schedule storage. Either implement or remove.
8. **Email integration** — no email account linking. Either implement (OAuth) or remove.
9. **Preferences** — `my-preferences` collects theme, language, timezone, format, shortcuts, etc. with no persistence. Wire to `user_profiles` (extend columns) or a `user_preferences` JSON column.
10. **Workspaces** — DONE: top bar has a real workspace switcher and `my-workspaces` lists real canonical workspaces. Migration 82 is applied on the live database (`workspaces`, `workspace_memberships`, property ownership policies); every existing account has a personal workspace plus its company workspace(s).
11. **Chat** — no chat storage in settings context (chat tables may exist). Wire or remove.
12. **Backups (my-backups)** — duplicate stub; point it at the real `/dashboard/settings/backup` page or remove.
13. **2FA** — switches have no backend. Implement TOTP/SMS OTP or remove.
14. **Import** — button has no handler. Wire to an import endpoint or remove.

## Real settings that already have effect (keep as-is)

- `admin-general` (profile + company)
- `admin-people`, `admin-billing`, `help-center` (links)
- `my-notifications` (notification preferences + SMS card)
- `/dashboard/settings/backup`
- `integrations-import-export` (export + accounting export)
- `admin-security` (password + session revocation)
- SMS settings (`SmsSettingsCard`)
- Paybill accounts (`/dashboard/paybill`)