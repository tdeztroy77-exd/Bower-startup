-- Soft-delete support for chat messages
alter table public.chat_messages
  add column if not exists deleted_at timestamptz;

create index if not exists chat_messages_deleted_idx on public.chat_messages(deleted_at);

notify pgrst, 'reload schema';
