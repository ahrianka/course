-- Мапа контенту й реклами. Бачать і змінюють лише викладачі та адміністратори: таблиця закрита,
-- кожна функція спершу перевіряє роль. Самі плани лежать тільки в базі, бо репозиторій публічний.
-- Запускати після schema.sql і payments.sql (private.today), можна повторно.
create table if not exists public.content_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('post', 'task', 'ad', 'have', 'idea')),  -- допис, справа, реклама, уже зроблене, варіант на вибір
  level text not null default 'all' check (level in ('a', 'b2', 'all')),
  goal text not null default 'see' check (goal in ('see', 'trust', 'act')),  -- побачили, повірили, записались
  status text not null default 'todo' check (status in ('todo', 'doing', 'ready', 'done')),
  format text not null default '' check (length(format) <= 40),
  places text[] not null default '{}' check (places <@ array['ig', 'tt', 'fb']),
  day date,
  until date,
  title text not null check (btrim(title) <> '' and length(title) <= 160),
  body jsonb not null default '{}' check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 16000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (until is null or day is not null and until >= day)
);
create index if not exists content_items_day on public.content_items (day);
-- Запас варіантів: body.slot це день, на який варіант пропонуємо, body.for це платформа.
alter table public.content_items drop constraint if exists content_items_kind_check;
alter table public.content_items add constraint content_items_kind_check check (kind in ('post', 'task', 'ad', 'have', 'idea'));
create index if not exists content_items_slot on public.content_items ((body->>'slot')) where kind = 'idea';
create index if not exists content_items_by on public.content_items (updated_by);
alter table public.content_items enable row level security;
revoke all on public.content_items from anon, authenticated;

create or replace function private.content_json(c public.content_items) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'kind', c.kind, 'level', c.level, 'goal', c.goal, 'status', c.status, 'format', c.format,
    'places', c.places, 'day', c.day, 'until', c.until, 'title', c.title, 'body', c.body)
$$;

create or replace function public.t_content() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return jsonb_build_object('today', private.today(), 'rows', coalesce((
    select jsonb_agg(private.content_json(c) order by c.day nulls last, c.created_at, c.title) from public.content_items c where c.kind <> 'idea'), '[]'));
end $$;

-- Варіанти за дні від і до: увесь запас завеликий, щоб тягнути його щоразу.
create or replace function public.t_ideas(p_from date, p_until date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(private.content_json(c) order by c.body->>'slot', c.created_at, c.title) from public.content_items c
    where c.kind = 'idea' and c.body->>'slot' between p_from::text and p_until::text), '[]');
end $$;

-- Ставить запис на платформу й день або знімає (p_day порожній). Без жодної дати допис повертається в запас.
create or replace function private.content_place(p_id uuid, p_place text, p_day date, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.content_items; m jsonb := '{}'; b jsonb; old text; lo text; ok text; pl text;
begin
  select * into r from public.content_items where id = p_id for update;
  if r.kind = 'post' and r.day is not null then
    foreach pl in array r.places loop m := m || jsonb_build_object(pl, coalesce(nullif(r.body->>pl, ''), r.day::text)); end loop;
  end if;
  old := m->>p_place; b := r.body - array['ig', 'tt', 'fb'];
  ok := btrim(replace(' ' || coalesce(b->>'ok', '') || ' ', ' ' || p_place || ' ', ' '));
  if p_day is null then
    m := m - p_place;
    if old is not null and position(p_place || ':' || old in coalesce(b->>'alt', '')) = 0 then b := b || jsonb_build_object('alt', btrim(coalesce(b->>'alt', '') || ' ' || p_place || ':' || old)); end if;
  else
    m := m || jsonb_build_object(p_place, p_day::text);
    if p_ok then ok := btrim(ok || ' ' || p_place); end if;
  end if;
  b := b || jsonb_build_object('ok', ok);
  select min(value) into lo from jsonb_each_text(m);
  if lo is null then
    b := b || jsonb_build_object('slot', coalesce(b->>'slot', old, r.day::text), 'for', coalesce(b->>'for', p_place));
  else
    select b || coalesce(jsonb_object_agg(key, value) filter (where value <> lo), '{}') into b from jsonb_each_text(m);
  end if;
  update public.content_items set kind = case when lo is null then 'idea' else 'post' end, day = lo::date, until = null,
    places = array(select key from jsonb_each_text(m) order by 1), body = b, updated_by = auth.uid(), updated_at = now() where id = p_id;
end $$;

-- Вибір варіанта. Якщо він уже стоїть на іншому дні, записи міняються місцями; інакше попередній повертається в запас.
-- body.extra перелічує платформи, де допис іде додатково до основного того дня: вибір його не чіпає.
create or replace function public.t_pick_content(p_id uuid, p_day date, p_place text, p_ok boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.content_items; h uuid; old date; touched uuid[] := array[p_id]; swapped boolean := false;
begin
  perform private.require_teacher();
  if p_place is null or p_place not in ('ig', 'tt', 'fb') then raise exception 'bad_content'; end if;
  perform pg_advisory_xact_lock(hashtext('content_pick'));
  select * into r from public.content_items where id = p_id and kind in ('post', 'idea') for update;
  if not found then raise exception 'content_gone'; end if;
  if r.kind = 'post' and p_place = any(r.places) then old := coalesce(nullif(r.body->>p_place, '')::date, r.day); end if;
  if p_day is not null then
    for h in select c.id from public.content_items c where c.kind = 'post' and c.id <> p_id and c.format <> 'Сторіс' and p_place = any(c.places)
      and position(p_place in coalesce(c.body->>'extra', '')) = 0
      and coalesce(nullif(c.body->>p_place, ''), c.day::text) = p_day::text order by c.created_at loop
      perform private.content_place(h, p_place, case when not swapped and old is not null and old <> p_day then old end, false);
      swapped := true; touched := touched || h;
    end loop;
  end if;
  update public.content_items set body = body || jsonb_build_object('extra', btrim(replace(body->>'extra', p_place, ''))) where id = p_id and body ? 'extra';
  perform private.content_place(p_id, p_place, p_day, coalesce(p_ok, false));
  return (select jsonb_agg(private.content_json(c)) from public.content_items c where c.id = any(touched));
end $$;

-- p_id порожній: новий запис. Інакше змінюються лише ті поля, які прийшли, тож дві людини не затирають правок одна одній.
create or replace function public.t_save_content(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.content_items; k text;
begin
  perform private.require_teacher();
  if jsonb_typeof(p) is distinct from 'object' or (p ? 'body' and jsonb_typeof(p->'body') <> 'object') then raise exception 'bad_content'; end if;
  if p_id is null then
    r.id := gen_random_uuid(); r.kind := 'post'; r.level := 'all'; r.goal := 'see'; r.status := 'todo'; r.format := ''; r.places := '{}'; r.body := '{}'; r.created_at := now();
  else
    select * into r from public.content_items where id = p_id for update;
    if not found then raise exception 'content_gone'; end if;
  end if;
  begin
    if p ? 'kind' then r.kind := p->>'kind'; end if;
    if p ? 'level' then r.level := p->>'level'; end if;
    if p ? 'goal' then r.goal := p->>'goal'; end if;
    if p ? 'status' then r.status := p->>'status'; end if;
    if p ? 'format' then r.format := coalesce(btrim(p->>'format'), ''); end if;
    if p ? 'title' then r.title := btrim(p->>'title'); end if;
    if p ? 'day' then r.day := nullif(p->>'day', '')::date; end if;
    if p ? 'until' then r.until := nullif(p->>'until', '')::date; end if;
    if p ? 'places' then r.places := array(select distinct jsonb_array_elements_text(p->'places') order by 1); end if;
    if p ? 'body' then
      for k in select jsonb_object_keys(p->'body') loop
        if k not in ('hook', 'about', 'why', 'timing', 'caption', 'who', 'gate', 'daily', 'audience', 'stop', 'file', 'note', 'script', 'edit', 'checked', 'slot', 'ig', 'tt', 'fb') then raise exception 'bad_content'; end if;
        -- ig, tt, fb: своя дата виходу на цій платформі, якщо вона не збігається зі спільною day.
        if k in ('ig', 'tt', 'fb', 'slot') and nullif(p->'body'->>k, '') is not null then perform (p->'body'->>k)::date; end if;
      end loop;
      r.body := r.body || (p->'body');
    end if;
    r.updated_by := auth.uid(); r.updated_at := now();
    if p_id is null then insert into public.content_items select r.*;
    else update public.content_items set (kind, level, goal, status, format, places, day, until, title, body, updated_by, updated_at)
      = (r.kind, r.level, r.goal, r.status, r.format, r.places, r.day, r.until, r.title, r.body, r.updated_by, r.updated_at) where id = p_id; end if;
  exception when check_violation or not_null_violation or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then raise exception 'bad_content';
  end;
  return r.id;
end $$;

create or replace function public.t_delete_content(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  delete from public.content_items where id = p_id;
end $$;

do $$
declare f text;
begin
  revoke all on function private.content_json(public.content_items), private.content_place(uuid, text, date, boolean) from public, anon, authenticated;
  foreach f in array array['t_content()', 't_save_content(uuid,jsonb)', 't_delete_content(uuid)', 't_ideas(date,date)', 't_pick_content(uuid,date,text,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
