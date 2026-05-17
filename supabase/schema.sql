create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  closing_day smallint not null default 15 check (closing_day between 1 and 28),
  currency text not null default 'JPY',
  created_at timestamptz not null default now()
);

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('cash', 'bank', 'credit_card', 'e_money', 'loan')),
  balance numeric(12, 0) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('income', 'expense')),
  color text not null default '#315f9f',
  icon text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  type text not null check (type in ('income', 'expense', 'transfer', 'debt_payment')),
  amount numeric(12, 0) not null check (amount > 0),
  occurred_on date not null,
  settlement_month date not null,
  note text,
  created_at timestamptz not null default now()
);

create table public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  amount numeric(12, 0) not null check (amount > 0),
  frequency text not null default 'monthly' check (frequency in ('monthly', 'bimonthly', 'yearly')),
  due_day smallint not null check (due_day between 1 and 31),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('revolving', 'cashing', 'loan')),
  principal_balance numeric(12, 0) not null default 0 check (principal_balance >= 0),
  annual_rate numeric(5, 2) not null default 0 check (annual_rate >= 0),
  monthly_payment numeric(12, 0) not null default 0 check (monthly_payment >= 0),
  payment_day smallint not null default 27 check (payment_day between 1 and 31),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.debt_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  type text not null check (type in ('borrow', 'payment', 'interest_adjustment')),
  amount numeric(12, 0) not null check (amount > 0),
  occurred_on date not null,
  note text,
  created_at timestamptz not null default now()
);

create index accounts_user_id_idx on public.accounts(user_id);
create index categories_user_id_type_idx on public.categories(user_id, type);
create index transactions_user_month_idx on public.transactions(user_id, settlement_month);
create index transactions_user_occurred_on_idx on public.transactions(user_id, occurred_on desc);
create index recurring_items_user_active_idx on public.recurring_items(user_id, active);
create index debts_user_active_idx on public.debts(user_id, active);
create index debt_events_debt_occurred_on_idx on public.debt_events(debt_id, occurred_on desc);

alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.recurring_items enable row level security;
alter table public.debts enable row level security;
alter table public.debt_events enable row level security;

create policy "profiles are owned by user" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

create policy "accounts are owned by user" on public.accounts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "categories are owned by user" on public.categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "transactions are owned by user" on public.transactions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "recurring items are owned by user" on public.recurring_items
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "debts are owned by user" on public.debts
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "debt events are owned by user" on public.debt_events
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
