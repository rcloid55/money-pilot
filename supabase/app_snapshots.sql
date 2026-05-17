create table if not exists public.app_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_snapshots enable row level security;

drop policy if exists "app snapshots are owned by user" on public.app_snapshots;

create policy "app snapshots are owned by user" on public.app_snapshots
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
