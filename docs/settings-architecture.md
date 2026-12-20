# Settings: Architecture Plan

## 1. Goal

Make every item in `/dashboard/settings` do real work, or remove it. Today most switches and buttons are UI-only.

## 2. Database audit (partial migrations)

Applied migrations 63-91 to production. Skipped:

- Migration 68 and 69 (household integrity triggers): unescaped apostrophes in `raise exception` messages. Non-blocking; RLS still enforces boundaries.
- Migration 81 (retire legacy PII columns): blocked by project docs until encrypted backfill is verified.
- `preferred_name` index in migration 63: column absent.
- `public.finalize_document_esign` (migration 90-document-version-signatures.sql): migration file contains a corrupted regex line (`'reload schema'` injected into `p_signed_checksum !~ '^[0-9a-f]{64}, ...'`). Function is missing; e-signing flow calls it and will fail. Needs manual review before applying.

Tables and functions from 82-91 that exist: workspaces, workspace_memberships, property_portfolios, property_portfolio_properties, property_ownership_transfers, documents, document_versions, document_templates, document_deliveries, esign_requests, esign_events, and all public functions except `finalize_document_esign`.

## 3. Settings features that are UI-only (not supported by the platform)

### Admin
- People: links to company page (works).
- Team: no team table or logic.
- Upgrade: no plan upgrade flow (Stripe not wired for upgrades).
- Roles & permissions: UI list only; no permission model beyond company_role.
- Audit logs: placeholder; no audit table queried.
- Connections: Slack, Google Calendar, QuickBooks show "Not connected"; only Stripe wired.
- Security: 2FA switches do nothing.

### Features
- Automations: no automation engine or rules table.
- Spaces: hardcoded list; no spaces table.
- Task types: hardcoded; no task types table.
- Time tracking: no time entries table.
- Work schedules: no work schedule logic.

### Integrations
- App center: hardcoded app list.
- Imports: button does nothing (Export works via /api/export).
- Email integration: no email provider wired.

### My settings
- Preferences: partial. Profile save works (updateProfile). Appearance, language, timezone, date format, typing, talk-to-text, performance, link/mention display are UI-only.
- Notifications: works (updateNotifications).
- Workspaces: works.
- Chat: no chat backend.
- Backups: buttons do nothing (backups table exists).

### Other
- Brain mascot, talk-to-text, marketing phone, ClickUp support login, delete account: UI-only.

## 4. Architectural plan (build order)

Phase 1 - Make existing settings persist (small):
- Wire preferences form to updatePreferences; add name attributes to selects.
- Add columns to user_profiles for preferences (theme, language, timezone, date_format, etc.) if missing.
- Add delete-account action.

Phase 2 - Permissions and audit (medium):
- Add audit_log table + write on admin actions.
- Implement role/permission checks using company_role; make Roles page editable.

Phase 3 - Integrations (medium):
- Wire Slack/Google Calendar/QuickBooks OAuth using existing gravity_index pattern.
- Email integration: connect an email provider; store in integrations table.

Phase 4 - New domains (large):
- Spaces: add spaces table, link to properties/tasks.
- Task types: add task_types table.
- Time tracking: add time_entries table + approval flow.
- Automations: add automations + automation_runs tables + worker.
- Backups: wire Create/Restore to existing backups/backup_runs tables.

Phase 5 - Remove unused UI:
- Remove settings items with no plan to build (Brain mascot, talk-to-text, marketing phone, ClickUp support login) unless needed.

## 5. Headers

Remove the redundant in-page "Settings" title since the sidebar already labels the section. Apply the same to other sections where a page title repeats the sidebar label.
