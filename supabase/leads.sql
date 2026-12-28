-- Заявки з форми на головній сторінці. Пише лише функція lead (service role);
-- політик RLS немає навмисно: ні гості, ні учні таблицю не бачать.
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  phone text,
  plan text,
  exam text,
  level text,
  score text,
  source text,
  utm jsonb not null default '{}'::jsonb,
  mailed boolean not null default false
);
alter table public.leads enable row level security;
revoke all on public.leads from anon, authenticated;
grant select, insert, update, delete on public.leads to service_role;
create index if not exists leads_created_at_idx on public.leads (created_at desc);
