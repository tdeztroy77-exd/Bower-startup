import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const migration = await readFile(join(here, "../supabase-setup/82-canonical-workspaces-and-memberships.sql"), "utf8")

test("canonical workspace foundation provisions personal and company workspaces", () => {
  assert.match(migration, /create table if not exists public\.workspaces/)
  assert.match(migration, /create table if not exists public\.workspace_memberships/)
  assert.match(migration, /workspace_type in \('personal', 'company'\)/)
  assert.match(migration, /provision_personal_workspace_after_signup/)
  assert.match(migration, /provision_company_workspace_after_insert/)
  assert.match(migration, /Existing users receive their personal-workspace owner membership/)
  assert.match(migration, /on conflict \(owner_user_id\) where workspace_type = 'personal' do nothing/)
  assert.match(migration, /on conflict \(company_id\) where workspace_type = 'company' do nothing/)
})

test("pending invitations require the invited identity to accept", () => {
  assert.match(migration, /wm\.status = 'active'/)
  assert.match(migration, /wm\.accepted_at is not null/)
  assert.match(migration, /tm\.status = 'active' and tm\.accepted_at is not null/)
  assert.match(migration, /else 'invited'/)
  assert.match(migration, /workspace_memberships_acceptance_check/)
  assert.match(migration, /workspace_memberships_accept_invite/)
  assert.match(migration, /sync_team_member_workspace_membership_after_write/)
  assert.match(migration, /after insert[\\s\\S]*?or update of company_id, user_id, email, role, status, accepted_at, invited_by[\\s\\S]*?or delete on public\\.team_members/)
  assert.match(migration, /create or replace function public\\.list_active_workspace_members/)
  assert.match(migration, /private\\.is_workspace_member\\(target_workspace_id\\)/)
  assert.match(migration, /invitation_email = v_email/)
  assert.match(migration, /invited_by = excluded\\.invited_by/)
  assert.match(migration, /invitation_email_mismatch/)
  assert.match(migration, /only_company_owner_can_invite_admin/)
  assert.match(migration, /Only the invited user can accept their workspace membership/)
  assert.match(migration, /Workspace invitation email does not match the authenticated user/)
  assert.match(migration, /Invitation acceptance cannot change membership permissions or identity/)
  assert.match(migration, /old\.status is distinct from 'active'/)
  assert.match(migration, /invitation_email is not null[\s\S]*?lower\(invitation_email\) = lower\(coalesce\(auth\.jwt\(\) ->> 'email'/)
  assert.match(migration, /if tg_op = 'DELETE' then[\s\S]*?return old;/)
  assert.match(migration, /Install membership authorization after the trusted legacy backfill/)
  assert.match(migration, /before insert or update or delete on public\.workspace_memberships/)
})

test("workspace membership and company membership guards are consistent", () => {
  assert.match(migration, /Workspace owner membership cannot be removed or downgraded/)
  assert.match(migration, /Workspace identity is immutable/)
  assert.match(migration, /guard_workspace_membership_role_before_write/)
  assert.match(migration, /Only workspace owner can grant admin role/)
  assert.match(migration, /Workspace owner role is reserved for the personal workspace owner/)
  assert.match(migration, /Workspace membership identity is immutable/)
  assert.match(migration, /Only workspace owner can modify an administrator membership/)
  assert.match(migration, /Only workspace owner can remove an administrator membership/)
  assert.match(migration, /create or replace function public\.company_role/)
  assert.match(migration, /create or replace function public\.is_company_member\(target_company_id uuid\)/)
  assert.match(migration, /create or replace function public\.is_company_member\([\s\S]*?p_user uuid/)
  assert.match(migration, /select public\.company_role\(target_company_id, private\.current_bower_user_id\(\)\) is not null/)
  assert.match(migration, /select public\.company_role\(p_company_id, p_user\) is not null/)
})

test("properties use canonical workspace membership for access", () => {
  assert.match(migration, /alter table public\.properties[\s\S]*?add column if not exists workspace_id/)
  assert.match(migration, /alter column workspace_id set not null/)
  assert.match(migration, /assign_property_workspace_before_write/)
  assert.match(migration, /new\.workspace_id := v_workspace_id/)
  assert.match(migration, /create or replace function private\.can_manage_workspace_properties/)
  assert.match(migration, /properties_select_workspace_member[\s\S]*?private\.is_workspace_member\(workspace_id\)/)
  assert.match(migration, /properties_insert_workspace_member[\s\S]*?private\.is_workspace_member\(workspace_id\)/)
  assert.match(migration, /properties_update_workspace_manager[\s\S]*?private\.can_manage_workspace_properties\(workspace_id\)/)
  assert.match(migration, /properties_delete_workspace_manager[\s\S]*?private\.can_manage_workspace_properties\(workspace_id\)/)
  assert.doesNotMatch(migration, /delete from public\.(properties|companies|team_members)/i)
})

test("workspace tables are protected by RLS and least-privilege grants", () => {
  assert.match(migration, /alter table public\.workspaces enable row level security/)
  assert.match(migration, /alter table public\.workspace_memberships enable row level security/)
  assert.match(migration, /revoke all on public\.workspaces, public\.workspace_memberships from public, anon/)
  assert.match(migration, /create policy workspace_memberships_select_scoped/)
  assert.match(migration, /create policy workspace_memberships_insert_admin/)
})

test("legacy policy replacement is safe to re-run", () => {
  assert.match(migration, /drop policy if exists companies_modify_owner_authenticated on public\.companies;[\s\S]*?create policy companies_modify_owner_authenticated/)
  assert.match(migration, /drop policy if exists team_members_insert_owner_authenticated on public\.team_members;[\s\S]*?create policy team_members_insert_owner_authenticated/)
  assert.match(migration, /drop policy if exists properties_select_own_authenticated on public\.properties;[\s\S]*?create policy properties_select_own_authenticated/)
})
