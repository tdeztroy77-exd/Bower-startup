-- Chat messages for the personal chat feature
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_user_idx on public.chat_messages(user_id);
create index if not exists chat_messages_created_idx on public.chat_messages(created_at);

alter table public.chat_messages enable row level security;

drop policy if exists chat_messages_select_own on public.chat_messages;
drop policy if exists chat_messages_insert_own on public.chat_messages;
drop policy if exists chat_messages_update_own on public.chat_messages;
drop policy if exists chat_messages_delete_own on public.chat_messages;

create policy chat_messages_select_own on public.chat_messages for select using (auth.uid() = user_id);
create policy chat_messages_insert_own on public.chat_messages for insert with check (auth.uid() = user_id);
create policy chat_messages_update_own on public.chat_messages for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy chat_messages_delete_own on public.chat_messages for delete using (auth.uid() = user_id);

notify pgrst, 'reload schema';
