-- Enable realtime for personal chat messages
do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception when duplicate_object then
  raise notice 'public.chat_messages is already in supabase_realtime';
end $$;

notify pgrst, 'reload schema';
