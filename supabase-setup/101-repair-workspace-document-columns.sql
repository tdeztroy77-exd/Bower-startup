-- 100-repair-workspace-document-columns.sql
-- Repairs schema drift between 89-workspace-document-foundation.sql (applied
-- tables) and the 90 triggers/functions that reference the newer columns:
--   * documents.updated_at is read by private.prepare_workspace_document() on
--     every UPDATE, so document edits failed with 42703.
--   * document_templates.category_id / source_document_id are read by
--     private.guard_document_template_workspace_links() on INSERT/UPDATE, so
--     creating or editing a template failed with 42703.
--   * document_categories.sort_order is inserted by /api/document-categories
--     and selected by its GET handler, so category creation failed with 42703.
-- Additive and idempotent.

begin;

alter table public.documents
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

update public.documents
set updated_at = coalesce(updated_at, created_at, now())
where updated_at is null;

alter table public.document_templates
  add column if not exists category_id uuid references public.document_categories(id) on delete set null,
  add column if not exists source_document_id uuid references public.documents(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null,
  add column if not exists archived_by uuid references auth.users(id) on delete set null,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

create index if not exists document_templates_workspace_created
  on public.document_templates (workspace_id, created_at desc)
  where archived_at is null;

alter table public.document_categories
  add column if not exists sort_order integer not null default 0,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

commit;
