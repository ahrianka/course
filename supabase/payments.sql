-- Оплати учнів. Гроші приходять переказом, тому оплату відмічає адміністратор: у панелі або в Telegram-боті.
-- Один рядок це одна частина оплати. Запускати після schema.sql, можна повторно.
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid references public.groups(id) on delete set null,
  title text not null check (title <> ''),
  amount numeric(10,2) not null check (amount > 0),
  due_on date not null,
  paid_on date,
  marked_by uuid references auth.users(id) on delete set null,
  marked_at timestamptz,
  created_at timestamptz not null default now()
);
-- Скільки вже віднято від суми за рекомендації (referrals.sql). amount це сума до сплати, вже зі знижкою.
alter table public.payments add column if not exists discount numeric(10,2) not null default 0;
create index if not exists payments_user on public.payments (user_id);
create index if not exists payments_group on public.payments (group_id);
create index if not exists payments_unpaid on public.payments (due_on) where paid_on is null;
alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;

-- «Сьогодні» для школи, а не для сервера в UTC.
create or replace function private.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Europe/Warsaw')::date $$;

create or replace function public.t_payments() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object('today', private.today(), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', y.id, 'user', y.user_id, 'group', y.group_id, 'title', y.title,
      'amount', y.amount, 'off', y.discount, 'due', y.due_on, 'paid', y.paid_on) order by y.due_on, y.created_at, y.id)
    from public.payments y), '[]'));
end $$;

-- Той самий графік одразу для кількох учнів. p_parts: [{ "title", "amount", "due" }]
create or replace function public.t_add_payments(p_users uuid[], p_group uuid, p_parts jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform private.require_admin();
  if coalesce(cardinality(p_users), 0) = 0 or jsonb_typeof(p_parts) is distinct from 'array'
     or jsonb_array_length(p_parts) not between 1 and 12 then raise exception 'bad_payment'; end if;
  insert into public.payments (user_id, group_id, title, amount, due_on)
  select u, p_group, left(btrim(x->>'title'), 80), (x->>'amount')::numeric, (x->>'due')::date
    from (select distinct unnest(p_users) u) us cross join jsonb_array_elements(p_parts) x;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.t_pay(p_ids uuid[], p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.payments set paid_on = case when p_on then private.today() end, marked_by = auth.uid(), marked_at = now()
   where id = any(p_ids) and (paid_on is not null) <> p_on;
end $$;

-- Сплачене спершу треба зняти з «оплачено», щоб не стерти його випадково.
create or replace function public.t_delete_payment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.payments where id = p_id and paid_on is null;
end $$;

do $$
declare f text;
begin
  foreach f in array array['t_payments()', 't_add_payments(uuid[],uuid,jsonb)', 't_pay(uuid[],boolean)', 't_delete_payment(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function private.today() from public, anon, authenticated;
