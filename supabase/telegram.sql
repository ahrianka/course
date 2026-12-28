-- Telegram-бот для адміністраторів (Edge Function tg-bot). Запускати після payments.sql, можна повторно.
-- Функції tg_* викликає лише сервер (service_role), і кожна сама перевіряє, що чат належить чинному адміністратору.
-- Пошти й телефони навмисно не віддаються: Telegram зберігає листування поза ЄС.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table if not exists private.tg_chats (
  chat_id bigint primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists tg_chats_user on private.tg_chats (user_id);
-- Одноразові коди для підключення. Зберігаємо лише хеш.
create table if not exists private.tg_codes (
  hash bytea primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists private.tg_bot (
  one boolean primary key default true check (one),
  username text not null
);
alter table private.tg_chats enable row level security;
alter table private.tg_codes enable row level security;
alter table private.tg_bot enable row level security;
revoke all on private.tg_chats, private.tg_codes, private.tg_bot from public, anon, authenticated;

-- ---------- підключення з панелі ----------

create or replace function public.t_tg_state() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object('bot', (select username from private.tg_bot),
    'linked', (select count(*) from private.tg_chats where user_id = auth.uid()));
end $$;

create or replace function public.t_tg_link() returns text
language plpgsql security definer set search_path = '' as $$
declare v text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  perform private.require_admin();
  delete from private.tg_codes where user_id = auth.uid() or expires_at < now();
  insert into private.tg_codes values (sha256(convert_to(v, 'UTF8')), auth.uid(), now() + interval '15 minutes');
  return v;
end $$;

create or replace function public.t_tg_unlink() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from private.tg_chats where user_id = auth.uid();
end $$;

-- ---------- для бота ----------

create or replace function private.tg_user(p_chat bigint) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select c.user_id into v from private.tg_chats c join public.teachers t on t.user_id = c.user_id and t.is_admin where c.chat_id = p_chat;
  if v is null then raise exception 'no_access'; end if;
  return v;
end $$;

create or replace function public.tg_link(p_chat bigint, p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  delete from private.tg_codes where hash = sha256(convert_to(p_code, 'UTF8')) and expires_at > now() returning user_id into v;
  if v is null or not exists (select 1 from public.teachers where user_id = v and is_admin) then return false; end if;
  insert into private.tg_chats (chat_id, user_id) values (p_chat, v)
    on conflict (chat_id) do update set user_id = excluded.user_id, created_at = now();
  return true;
end $$;

create or replace function public.tg_unlink(p_chat bigint) returns void
language sql security definer set search_path = '' as $$ delete from private.tg_chats where chat_id = p_chat $$;

create or replace function private.tg_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(full_name), ''), 'Без імені') from public.profiles where id = p_user
$$;

-- Учні: підтвердили пошту й не викладачі.
create or replace function private.tg_students() returns table (id uuid, access boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.access from public.profiles p join auth.users u on u.id = p.id
   where u.email_confirmed_at is not null and not exists (select 1 from public.teachers t where t.user_id = p.id)
$$;

create or replace function private.tg_payment(y public.payments) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', y.id, 'name', private.tg_name(y.user_id), 'title', y.title, 'amount', y.amount, 'due', y.due_on,
    'paid', y.paid_on, 'late', y.paid_on is null and y.due_on < private.today(), 'group', (select g.name from public.groups g where g.id = y.group_id))
$$;

create or replace function private.tg_report_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'date', private.today(),
    'students', (select count(*) from private.tg_students() where access),
    'groups', (select count(*) from public.groups),
    'works', (select count(*) from public.attempts a join public.tests t on t.id = a.test_id where a.status = 'submitted' and not t.is_hidden),
    'leads', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'plan', plan) order by created_at) from public.leads where created_at > now() - interval '24 hours'), '[]'),
    'shut', coalesce((select jsonb_agg(private.tg_name(id)) from private.tg_students() where not access), '[]'),
    'paid', coalesce((select jsonb_agg(private.tg_payment(y) order by y.marked_at) from public.payments y where y.paid_on is not null and y.marked_at > now() - interval '24 hours'), '[]'),
    'late', coalesce((select jsonb_agg(private.tg_payment(y) order by y.due_on, private.tg_name(y.user_id), y.id) from public.payments y where y.paid_on is null and y.due_on < private.today()), '[]'),
    'soon', coalesce((select jsonb_agg(private.tg_payment(y) order by y.due_on, private.tg_name(y.user_id), y.id) from public.payments y where y.paid_on is null and y.due_on between private.today() and private.today() + 7), '[]'),
    'unplanned', (select count(distinct m.user_id) from public.group_members m join private.tg_students() s on s.id = m.user_id where not exists (select 1 from public.payments y where y.user_id = m.user_id)))
$$;

create or replace function public.tg_report(p_chat bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tg_user(p_chat);
  return private.tg_report_data();
end $$;

-- Групи й окремо учні без групи (id = null).
create or replace function public.tg_groups(p_chat bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tg_user(p_chat);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'students', x.n) order by x.id is null, x.name) from (
    select g.id, g.name, (select count(*) from public.group_members m join private.tg_students() s on s.id = m.user_id where m.group_id = g.id) n from public.groups g
    union all
    select null, null, count(*) from private.tg_students() s where not exists (select 1 from public.group_members m where m.user_id = s.id) having count(*) > 0) x), '[]');
end $$;

create or replace function public.tg_group(p_chat bigint, p_group uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tg_user(p_chat);
  return jsonb_build_object('name', (select name from public.groups where id = p_group),
    'teacher', (select private.tg_name(teacher_id) from public.groups where id = p_group),
    'students', coalesce((select jsonb_agg(jsonb_build_object('name', private.tg_name(s.id), 'access', s.access,
        'payments', coalesce((select jsonb_agg(private.tg_payment(y) order by y.due_on, y.id) from public.payments y where y.user_id = s.id), '[]')) order by private.tg_name(s.id), s.id)
      from private.tg_students() s where case when p_group is null then not exists (select 1 from public.group_members m where m.user_id = s.id)
        else exists (select 1 from public.group_members m where m.user_id = s.id and m.group_id = p_group) end), '[]'));
end $$;

create or replace function public.tg_unpaid(p_chat bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tg_user(p_chat);
  return coalesce((select jsonb_agg(private.tg_payment(y) order by y.due_on, private.tg_name(y.user_id), y.id) from public.payments y where y.paid_on is null), '[]');
end $$;

create or replace function public.tg_leads(p_chat bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tg_user(p_chat);
  return coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'plan', x.plan, 'at', x.created_at) order by x.created_at desc)
    from (select * from public.leads order by created_at desc limit 20) x), '[]');
end $$;

create or replace function public.tg_payment(p_chat bigint, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.tg_user(p_chat);
  return (select private.tg_payment(y) from public.payments y where y.id = p_id);
end $$;

create or replace function public.tg_pay(p_chat bigint, p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid := private.tg_user(p_chat);
begin
  update public.payments set paid_on = case when p_on then private.today() end, marked_by = v, marked_at = now()
   where id = p_id and (paid_on is not null) <> p_on;
  return (select private.tg_payment(y) from public.payments y where y.id = p_id);
end $$;

-- ---------- щоденний звіт і налаштування ----------

-- Секрет, яким база підписує свої виклики функції. Створюється один раз і лежить лише у Vault.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'tg_bot_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'tg_bot_key');
  end if;
end $$;

create or replace function public.tg_is_key(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'tg_bot_key' and decrypted_secret = p_key)
$$;

create or replace function public.tg_set_bot(p_username text) returns void
language sql security definer set search_path = '' as $$
  insert into private.tg_bot (username) values (p_username) on conflict (one) do update set username = excluded.username
$$;

-- Кому слати щоденний звіт, разом із даними.
create or replace function public.tg_daily() returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('report', private.tg_report_data(), 'chats', coalesce((
    select jsonb_agg(c.chat_id) from private.tg_chats c join public.teachers t on t.user_id = c.user_id and t.is_admin), '[]'))
$$;

-- p_do: 'setup' (webhook і меню, після зміни токена) або 'daily'
create or replace function private.tg_call(p_do text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(url := 'https://amxxdiucrhwnneuaontn.supabase.co/functions/v1/tg-bot', body := jsonb_build_object('do', p_do),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-bot-key', (select decrypted_secret from vault.decrypted_secrets where name = 'tg_bot_key')),
    timeout_milliseconds := 30000)
$$;

-- О 9:00 за Варшавою. Cron рахує в UTC, тому пробуємо о 7 і о 8, а спрацьовує той запуск, коли у Варшаві дев'ята.
select cron.schedule('tg-daily', '0 7,8 * * *',
  $$select private.tg_call('daily') where extract(hour from now() at time zone 'Europe/Warsaw') = 9$$);

do $$
declare f text;
begin
  foreach f in array array['t_tg_state()', 't_tg_link()', 't_tg_unlink()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['tg_link(bigint,text)', 'tg_unlink(bigint)', 'tg_report(bigint)', 'tg_groups(bigint)', 'tg_group(bigint,uuid)', 'tg_unpaid(bigint)',
    'tg_leads(bigint)', 'tg_payment(bigint,uuid)', 'tg_pay(bigint,uuid,boolean)', 'tg_is_key(text)', 'tg_set_bot(text)', 'tg_daily()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['tg_user(bigint)', 'tg_name(uuid)', 'tg_students()', 'tg_payment(public.payments)', 'tg_report_data()', 'tg_call(text)'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
end $$;
