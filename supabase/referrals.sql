-- Рекомендації: друг платить на 50 zł менше, а той, хто привів, на 100 zł менше за кожного друга.
-- Запускати після leads.sql і payments.sql, можна повторно.
-- Код отримує кожен, хто надіслав заявку або має акаунт учня. Знижку в оплату вносить адміністратор кнопкою в панелі,
-- бо на цю частину вже могла бути виставлена фактура.
create table if not exists public.ref_codes (
  code text primary key,
  email text unique,
  user_id uuid unique references auth.users(id) on delete cascade,
  name text not null default '',
  created_at timestamptz not null default now()
);
-- Один друг може прийти лише від однієї людини. Суми записуються в рядок, тому зміна умов не зачепить старих рекомендацій.
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  code text not null references public.ref_codes(code) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  friend_email text not null unique,
  friend_id uuid unique references auth.users(id) on delete cascade,
  friend_name text not null default '',
  friend_sum numeric(10,2) not null default 50 check (friend_sum > 0),
  owner_sum numeric(10,2) not null default 100 check (owner_sum > 0),
  -- Частина оплати, з якої вже віднято знижку. Якщо частину видалили, знижка знову чекає.
  friend_payment uuid references public.payments(id) on delete set null,
  owner_payment uuid references public.payments(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists referrals_code on public.referrals (code);
create index if not exists referrals_lead on public.referrals (lead_id);
create index if not exists referrals_friend_payment on public.referrals (friend_payment);
create index if not exists referrals_owner_payment on public.referrals (owner_payment);
alter table public.ref_codes enable row level security;
alter table public.referrals enable row level security;
revoke all on public.ref_codes, public.referrals from public, anon, authenticated;

-- 6 знаків без схожих між собою (0 і O, 1, I і L).
create or replace function private.ref_new_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; v text;
begin
  loop
    b := extensions.gen_random_bytes(6);
    select string_agg(substr(abc, get_byte(b, i) % length(abc) + 1, 1), '') into v from generate_series(0, 5) i;
    exit when not exists (select 1 from public.ref_codes where code = v);
  end loop;
  return v;
end $$;

-- Акаунт із цією поштою, підтверджений і не викладацький.
create or replace function private.ref_user(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) and u.email_confirmed_at is not null
     and not exists (select 1 from public.teachers t where t.user_id = u.id) limit 1
$$;

-- Код людини: спершу за акаунтом, потім за поштою із заявки, інакше новий.
create or replace function private.ref_code_of(p_user uuid, p_email text, p_name text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text; mail text := nullif(lower(btrim(p_email)), '');
begin
  perform pg_advisory_xact_lock(hashtext('ref_codes'));
  if p_user is not null then
    select code into v from public.ref_codes where user_id = p_user;
    if v is not null then return v; end if;
    update public.ref_codes set user_id = p_user, name = coalesce(nullif(p_name, ''), name) where email = mail and user_id is null returning code into v;
    if v is not null then return v; end if;
    -- Адресу вже зайняв код іншого акаунта: свій код без пошти.
    if exists (select 1 from public.ref_codes where email = mail) then mail := null; end if;
  else
    select code into v from public.ref_codes where email = mail;
    if v is not null then return v; end if;
  end if;
  insert into public.ref_codes (code, email, user_id, name) values (private.ref_new_code(), mail, p_user, coalesce(p_name, '')) returning code into v;
  return v;
end $$;

-- Записує, хто кого привів. Не рахуємо: себе самого, того, хто вже платив, і зустрічну рекомендацію.
create or replace function private.ref_add(p_code text, p_email text, p_user uuid, p_name text, p_lead uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare c public.ref_codes; mail text := lower(btrim(p_email)); owner uuid;
begin
  select * into c from public.ref_codes where code = upper(btrim(p_code));
  if c.code is null then return false; end if;
  owner := coalesce(c.user_id, private.ref_user(c.email));
  if c.email = mail or (owner is not null and (owner = p_user or exists (select 1 from auth.users where id = owner and lower(email) = mail))) then return false; end if;
  if p_user is not null and exists (select 1 from public.payments where user_id = p_user and paid_on is not null) then return false; end if;
  if exists (select 1 from public.referrals r join public.ref_codes f on f.code = r.code
              where (f.email = mail or f.user_id = p_user) and (r.friend_email = c.email or r.friend_id = owner
                or r.friend_email = (select lower(email) from auth.users where id = owner))) then return false; end if;
  insert into public.referrals (code, lead_id, friend_email, friend_id, friend_name) values (c.code, p_lead, mail, p_user, coalesce(p_name, ''))
    on conflict do nothing;
  return found;
end $$;

-- ---------- для форми на сайті (функція lead) ----------

create or replace function public.ref_ok(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.ref_codes where code = upper(btrim(p_code))) $$;

-- Після збереження заявки: код для неї самої і, якщо прийшла за посиланням, запис рекомендації.
create or replace function public.ref_lead(p_lead uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leads; r public.referrals; own text;
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null then raise exception 'lead_not_found'; end if;
  own := private.ref_code_of(private.ref_user(l.email), l.email, l.name);
  if coalesce(p_code, '') <> '' then perform private.ref_add(p_code, l.email, private.ref_user(l.email), l.name, l.id); end if;
  -- Повторна заявка тієї самої людини теж має показати, що знижка збережена.
  select * into r from public.referrals where friend_email = lower(l.email);
  return jsonb_build_object('code', own, 'off', r.friend_sum, 'owner', (
    select coalesce(nullif(p.full_name, ''), c.name) || ' (' || coalesce(nullif(p.email, ''), c.email, c.code) || ')'
      from public.ref_codes c left join public.profiles p on p.id = coalesce(c.user_id, private.ref_user(c.email)) where c.code = r.code));
end $$;

-- ---------- для учня ----------

create or replace function public.my_referral() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if private.is_teacher() then return null; end if;
  select private.ref_code_of(uid, u.email, p.full_name) into v from auth.users u join public.profiles p on p.id = u.id where u.id = uid and u.email_confirmed_at is not null;
  if v is null then return null; end if;
  -- Лише кількість: імен і оплат друзів учень не бачить.
  return (select jsonb_build_object('code', v, 'friends', count(*),
      'paid', count(*) filter (where exists (select 1 from public.payments y where y.user_id = coalesce(r.friend_id, private.ref_user(r.friend_email)) and y.paid_on is not null)),
      'given', coalesce(sum(r.owner_sum) filter (where r.owner_payment is not null), 0))
    from public.referrals r where r.code = v);
end $$;

-- ---------- для панелі ----------

-- Найближча неоплачена частина, з якої можна відняти таку суму.
create or replace function private.ref_next(p_user uuid, p_sum numeric) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.payments where user_id = p_user and paid_on is null and amount > p_sum order by due_on, created_at, id limit 1
$$;

create or replace function public.t_referrals() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'at', x.created_at, 'paid', x.paid,
      'friend', jsonb_build_object('user', x.f, 'name', coalesce(nullif(pf.full_name, ''), nullif(x.friend_name, ''), x.friend_email), 'email', x.friend_email,
        'sum', x.friend_sum, 'given', (select jsonb_build_object('title', y.title, 'paid', y.paid_on is not null) from public.payments y where y.id = x.friend_payment),
        'next', (select jsonb_build_object('title', y.title, 'due', y.due_on, 'amount', y.amount) from public.payments y where y.id = private.ref_next(x.f, x.friend_sum))),
      'owner', jsonb_build_object('user', x.o, 'name', coalesce(nullif(po.full_name, ''), nullif(x.name, ''), x.email, x.code), 'email', coalesce(po.email, x.email),
        'sum', x.owner_sum, 'given', (select jsonb_build_object('title', y.title, 'paid', y.paid_on is not null) from public.payments y where y.id = x.owner_payment),
        'next', (select jsonb_build_object('title', y.title, 'due', y.due_on, 'amount', y.amount) from public.payments y where y.id = private.ref_next(x.o, x.owner_sum)))
      ) order by x.created_at desc, x.id)
    from (select r.*, c.name, c.email, z.f, z.o, exists (select 1 from public.payments y where y.user_id = z.f and y.paid_on is not null) paid
            from public.referrals r join public.ref_codes c on c.code = r.code
            cross join lateral (select coalesce(r.friend_id, private.ref_user(r.friend_email)) f, coalesce(c.user_id, private.ref_user(c.email)) o) z) x
    left join public.profiles pf on pf.id = x.f left join public.profiles po on po.id = x.o), '[]');
end $$;

-- p_who: 'friend' або 'owner'. p_on = false повертає суму назад, доки частину не оплачено.
create or replace function public.t_ref_give(p_id uuid, p_who text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.referrals; f uuid; who uuid; amt numeric; pay uuid;
begin
  perform private.require_admin();
  if p_who is null or p_who not in ('friend', 'owner') or p_on is null then raise exception 'bad_referral'; end if;
  select * into r from public.referrals where id = p_id for update;
  if r.id is null then raise exception 'ref_gone'; end if;
  pay := case p_who when 'friend' then r.friend_payment else r.owner_payment end;
  amt := case p_who when 'friend' then r.friend_sum else r.owner_sum end;
  if p_on = (pay is not null) then return; end if;
  if p_on then
    f := coalesce(r.friend_id, private.ref_user(r.friend_email));
    if p_who = 'friend' then who := f;
    else
      if not exists (select 1 from public.payments where user_id = f and paid_on is not null) then raise exception 'ref_not_paid'; end if;
      select coalesce(user_id, private.ref_user(email)) into who from public.ref_codes where code = r.code;
    end if;
    pay := private.ref_next(who, amt);
    update public.payments set amount = amount - amt, discount = discount + amt where id = pay and paid_on is null and amount > amt;
    if not found then raise exception 'ref_no_payment'; end if;
  else
    update public.payments set amount = amount + amt, discount = discount - amt where id = pay and paid_on is null;
    if not found then raise exception 'ref_paid'; end if;
    pay := null;
  end if;
  if p_who = 'friend' then update public.referrals set friend_payment = pay, friend_id = coalesce(friend_id, f) where id = p_id;
  else update public.referrals set owner_payment = pay where id = p_id; end if;
end $$;

-- Коли друг прийшов без посилання або зареєструвався з іншої пошти.
create or replace function public.t_add_referral(p_owner uuid, p_friend uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o record; f record;
begin
  perform private.require_admin();
  select u.id, u.email, p.full_name into o from auth.users u join public.profiles p on p.id = u.id where u.id = p_owner and not exists (select 1 from public.teachers where user_id = u.id);
  select u.id, u.email, p.full_name into f from auth.users u join public.profiles p on p.id = u.id where u.id = p_friend and not exists (select 1 from public.teachers where user_id = u.id);
  if o.id is null or f.id is null or o.id = f.id then raise exception 'bad_referral'; end if;
  if not private.ref_add(private.ref_code_of(o.id, o.email, o.full_name), f.email, f.id, f.full_name, null) then raise exception 'ref_refused'; end if;
end $$;

create or replace function public.t_delete_referral(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.referrals where id = p_id and friend_payment is null and owner_payment is null;
  if not found and exists (select 1 from public.referrals where id = p_id) then raise exception 'ref_used'; end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['my_referral()', 't_referrals()', 't_ref_give(uuid,text,boolean)', 't_add_referral(uuid,uuid)', 't_delete_referral(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['ref_ok(text)', 'ref_lead(uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['ref_new_code()', 'ref_user(text)', 'ref_code_of(uuid,text,text)', 'ref_add(text,text,uuid,text,uuid)', 'ref_next(uuid,numeric)'] loop
    execute format('revoke all on function private.%s from public, anon, authenticated', f);
  end loop;
end $$;
