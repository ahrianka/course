-- Платформа тестів DELE B2: схема для Supabase.
-- Учень не має прямого доступу до таблиць. Усе йде через функції нижче,
-- тому ключі, автоматичні бали й оцінки не потрапляють у браузер до публікації.
-- Файл можна запускати повторно.

create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.teachers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
-- Адміністратор це викладач із повними правами: призначає викладачів, веде групи, відкриває доступ учням.
alter table public.teachers add column if not exists is_admin boolean not null default false;
-- Доступ учня. Хто вже був до появи поля, лишається з доступом, нові чекають, доки адміністратор його відкриє.
alter table public.profiles add column if not exists access boolean not null default true;
alter table public.profiles alter column access set default false;
-- Чи надсилати учневі лист про перевірену роботу. Вимикає сам учень у профілі.
alter table public.profiles add column if not exists mail_results boolean not null default true;
-- Коли надіслано лист про відкритий доступ. Хто мав доступ до появи листа, той його не чекає.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'welcomed_at') then
    alter table public.profiles add column welcomed_at timestamptz;
    update public.profiles set welcomed_at = now() where access;
  end if;
end $$;
create table if not exists public.tests (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  title text not null,
  content jsonb not null,
  is_open boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.tests add column if not exists is_hidden boolean not null default false;
alter table public.tests add column if not exists created_by uuid references auth.users(id) on delete set null;
create table if not exists public.test_secrets (
  test_id text primary key references public.tests(id) on delete cascade,
  access_code text not null check (length(access_code) >= 6),
  keys jsonb not null default '{"lectura":{},"auditiva":{}}'
);
-- Тексти записів {доріжка: текст}. Лежать поруч із ключами: у вмісті тесту учень прочитав би їх до відповіді.
alter table public.test_secrets add column if not exists texts jsonb not null default '{}';
create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  test_id text not null references public.tests(id),
  status text not null default 'in_progress' check (status in ('in_progress','submitted','published')),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  published_at timestamptz,
  unique (user_id, test_id)
);
alter table public.attempts add column if not exists notified_at timestamptz;
create table if not exists public.attempt_sections (
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  section text not null check (section in ('lectura','auditiva','escrita','oral')),
  started_at timestamptz not null default now(),
  deadline timestamptz not null,
  finished_at timestamptz,
  answers jsonb not null default '{}',
  plays jsonb not null default '{}',
  primary key (attempt_id, section)
);
create table if not exists public.grades (
  attempt_id uuid primary key references public.attempts(id) on delete cascade,
  escrita jsonb not null default '{}',
  oral jsonb not null default '{}',
  escrita_comment text not null default '',
  oral_comment text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
-- Хто веде групу. Викладач бачить лише свої групи.
alter table public.groups add column if not exists teacher_id uuid references auth.users(id) on delete set null;
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (group_id, user_id)
);
-- Що дано всій групі: хто приєднається пізніше, отримає те саме.
create table if not exists public.group_tests (
  group_id uuid not null references public.groups(id) on delete cascade,
  test_id text not null references public.tests(id) on delete cascade,
  primary key (group_id, test_id)
);

-- Попередні спроби частин, які викладач дав пройти ще раз. Чинна спроба завжди одна й лежить в attempt_sections.
-- grade: бали, оцінки, коментар і ключі, якими вони були тоді. was: стан роботи до першого відкриття.
-- shown_at: коли учень побачив результат цієї спроби, null означає, що не бачив.
create table if not exists public.attempt_past (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  section text not null,
  old jsonb not null,
  grade jsonb not null default '{}',
  was jsonb not null,
  shown_at timestamptz,
  at timestamptz not null default now()
);
create index if not exists past_attempt on public.attempt_past (attempt_id);
alter table public.attempt_past enable row level security;
revoke all on public.attempt_past from anon, authenticated;

create index if not exists attempts_test on public.attempts (test_id);
create index if not exists attempts_status on public.attempts (status);
create index if not exists members_user on public.group_members (user_id);
create index if not exists groups_teacher on public.groups (teacher_id);
create index if not exists group_tests_test on public.group_tests (test_id);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_tests enable row level security;
revoke all on public.groups, public.group_members, public.group_tests from anon, authenticated;
alter table public.profiles enable row level security;
alter table public.teachers enable row level security;
alter table public.tests enable row level security;
alter table public.test_secrets enable row level security;
alter table public.attempts enable row level security;
alter table public.attempt_sections enable row level security;
alter table public.grades enable row level security;
revoke all on public.profiles, public.teachers, public.tests, public.test_secrets,
  public.attempts, public.attempt_sections, public.grades from anon, authenticated;

-- ---------- внутрішні функції ----------

create or replace function private.is_teacher() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teachers where user_id = (select auth.uid()))
$$;

create or replace function private.require_teacher() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_teacher() then raise exception 'not_teacher'; end if;
end $$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teachers where user_id = (select auth.uid()) and is_admin)
$$;

create or replace function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_admin'; end if;
end $$;

-- Чи може викладач бачити цю людину: адміністратор усіх, викладач себе й учнів своїх груп.
create or replace function private.is_mine(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (private.is_teacher() and (p_user = (select auth.uid()) or exists (
    select 1 from public.group_members m join public.groups g on g.id = m.group_id
     where m.user_id = p_user and g.teacher_id = (select auth.uid()))))
$$;

-- Усі, кого бачить поточний викладач: адміністратор усіх, викладач себе й учнів своїх груп.
create or replace function private.my_people() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.is_admin() then return query select id from public.profiles;
  elsif private.is_teacher() then return query select (select auth.uid()) union select m.user_id from public.group_members m join public.groups g on g.id = m.group_id where g.teacher_id = (select auth.uid());
  end if;
end $$;

create or replace function private.require_work(p_attempt uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if not exists (select 1 from public.attempts where id = p_attempt and private.is_mine(user_id)) then raise exception 'not_yours'; end if;
end $$;

create or replace function private.require_group(p_group uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if not private.is_admin() and not exists (select 1 from public.groups where id = p_group and teacher_id = (select auth.uid())) then raise exception 'not_yours'; end if;
end $$;

-- Учень із закритим доступом не може починати й відкривати матеріали. Викладачів це не стосується.
create or replace function private.has_access() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_teacher() or exists (select 1 from public.profiles where id = (select auth.uid()) and access)
$$;

create or replace function private.require_access() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_access() then raise exception 'no_access'; end if;
end $$;

create or replace function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120), coalesce(new.email, ''))
  on conflict (id) do nothing;
  return new;
end $$;

create or replace trigger dele_new_user after insert on auth.users
  for each row execute function private.on_new_user();

-- Ім'я й пошту людина міняє у своєму профілі через Supabase Auth, а школа бачить їх у profiles.
create or replace function private.on_user_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = coalesce(new.email, ''),
    full_name = coalesce(nullif(left(btrim(new.raw_user_meta_data->>'full_name'), 120), ''), full_name)
   where id = new.id;
  return new;
end $$;

create or replace trigger dele_user_change after update of email, raw_user_meta_data on auth.users
  for each row when (old.email is distinct from new.email or old.raw_user_meta_data->>'full_name' is distinct from new.raw_user_meta_data->>'full_name')
  execute function private.on_user_change();

-- Запас часу після дедлайну: щоб останнє збереження або запис голосу встигли дійти.
create or replace function private.grace(p_section text) returns interval
language sql immutable set search_path = '' as $$
  select case when p_section = 'oral' then interval '10 minutes' else interval '45 seconds' end
$$;

-- Закриває частини, час яких минув, і всю роботу, коли закрито всі.
create or replace function private.settle(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c jsonb; n int;
begin
  update public.attempt_sections set finished_at = deadline
   where attempt_id = p_attempt and finished_at is null
     and now() > deadline + private.grace(section);
  select coalesce(t.content->'sections', '{}') into c
    from public.attempts a join public.tests t on t.id = a.test_id where a.id = p_attempt;
  select count(*) into n from jsonb_object_keys(c);
  -- Без письма й говоріння перевіряти нічого, тому результат видно одразу.
  update public.attempts set submitted_at = now(),
     status = case when c ?| array['escrita','oral'] then 'submitted' else 'published' end,
     published_at = case when c ?| array['escrita','oral'] then null else now() end
   where id = p_attempt and status = 'in_progress' and n > 0
     and (select count(*) from public.attempt_sections s
           where s.attempt_id = p_attempt and s.finished_at is not null) >= n;
end $$;

create or replace function private.require_own_attempt(p_attempt uuid) returns public.attempts
language plpgsql security definer set search_path = '' as $$
declare a public.attempts;
begin
  select * into a from public.attempts where id = p_attempt and user_id = auth.uid();
  if not found then raise exception 'attempt_not_found'; end if;
  return a;
end $$;

-- Частина, яку учень зараз проходить. Інакше помилка.
create or replace function private.require_active(p_attempt uuid, p_section text) returns public.attempt_sections
language plpgsql security definer set search_path = '' as $$
declare s public.attempt_sections;
begin
  perform private.require_own_attempt(p_attempt);
  select * into s from public.attempt_sections
   where attempt_id = p_attempt and section = p_section for update;
  if not found then raise exception 'section_not_started'; end if;
  if s.finished_at is not null or now() > s.deadline + private.grace(p_section) then
    raise exception 'section_closed';
  end if;
  return s;
end $$;

create or replace function private.correct(p_keys jsonb, p_answers jsonb) returns integer
language sql immutable set search_path = '' as $$
  select count(*)::int from jsonb_each_text(coalesce(p_keys, '{}')) k
   where p_answers->>k.key = k.value
$$;

create or replace function private.is_rubric(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
     and (select count(*) from jsonb_each(p)) = 4
     and (select bool_and(e.key in ('c1','c2','c3','c4') and e.value in ('0','1','2','3')) from jsonb_each(p) e)
$$;

-- Критерії 0-3, середнє переводимо в 25 балів.
create or replace function private.rubric_points(p jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when private.is_rubric(p)
    then round((select sum(e.value::numeric) from jsonb_each_text(p) e) / 12 * 25, 2) end
$$;

-- Чи учень уже щось робив у цій роботі. Частину могли відкрити ще раз, тоді залишається лише попередня спроба.
create or replace function private.is_begun(p_attempt uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attempt_sections where attempt_id = p_attempt)
      or exists (select 1 from public.attempt_past where attempt_id = p_attempt)
$$;

-- Спроби, які ще можна повернути: частину відкрито знову, а учень її не почав.
create or replace function private.returnable(p_attempt uuid) returns setof public.attempt_past
language sql stable security definer set search_path = '' as $$
  select z.* from public.attempt_past z where z.attempt_id = p_attempt
    and not exists (select 1 from public.attempt_past y where y.attempt_id = z.attempt_id and y.section = z.section and y.id > z.id)
    and not exists (select 1 from public.attempt_sections s where s.attempt_id = z.attempt_id and s.section = z.section)
$$;

-- Чи поставлено оцінки за все, що перевіряє викладач.
create or replace function private.is_graded(p_attempt uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (not coalesce(t.content->'sections' ? 'escrita', false) or coalesce(private.is_rubric(g.escrita), false))
     and (not coalesce(t.content->'sections' ? 'oral', false) or coalesce(private.is_rubric(g.oral), false))
  from public.attempts a join public.tests t on t.id = a.test_id
  left join public.grades g on g.attempt_id = a.id where a.id = p_attempt
$$;

create or replace function private.scores(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.attempts; k jsonb; c jsonb; g public.grades;
  la jsonb; aa jsonb; lt int; at int; lc int; ac int; lp numeric; ap numeric; ep numeric; op numeric; total numeric; top int;
begin
  select * into a from public.attempts where id = p_attempt;
  select keys into k from public.test_secrets where test_id = a.test_id;
  select content into c from public.tests where id = a.test_id;
  select * into g from public.grades where attempt_id = p_attempt;
  select answers into la from public.attempt_sections where attempt_id = p_attempt and section = 'lectura';
  select answers into aa from public.attempt_sections where attempt_id = p_attempt and section = 'auditiva';
  lt := (c#>>'{sections,lectura,total}')::int;  at := (c#>>'{sections,auditiva,total}')::int;
  lc := private.correct(k->'lectura', la);      ac := private.correct(k->'auditiva', aa);
  lp := round(lc::numeric / nullif(lt, 0) * 25, 2);        ap := round(ac::numeric / nullif(at, 0) * 25, 2);
  ep := private.rubric_points(g.escrita);       op := private.rubric_points(g.oral);
  select case when bool_and(v.p is not null) then sum(v.p) end, count(*) * 25 into total, top
    from (values (lp, lt > 0), (ap, at > 0), (ep, c->'sections' ? 'escrita'), (op, c->'sections' ? 'oral')) v(p, used)
   where v.used;
  return jsonb_build_object(
    'lectura',  jsonb_build_object('correct', lc, 'total', lt, 'points', lp),
    'auditiva', jsonb_build_object('correct', ac, 'total', at, 'points', ap),
    'escrita',  jsonb_build_object('points', ep, 'rubric', coalesce(g.escrita, '{}')),
    'oral',     jsonb_build_object('points', op, 'rubric', coalesce(g.oral, '{}')),
    'total', total, 'max', top);
end $$;

-- ---------- профіль ----------

create or replace function public.my_profile() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  return (select jsonb_build_object('name', p.full_name, 'email', p.email, 'is_teacher', private.is_teacher(), 'is_admin', private.is_admin(),
      'access', private.has_access(), 'mail_results', p.mail_results,
      'groups', coalesce((select jsonb_agg(g.name order by g.name) from public.group_members m join public.groups g on g.id = m.group_id where m.user_id = uid), '[]'),
      'leads', coalesce((select jsonb_agg(g.name order by g.name) from public.groups g where g.teacher_id = uid), '[]'))
    from public.profiles p where p.id = uid);
end $$;

create or replace function public.my_mail(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.profiles set mail_results = coalesce(p_on, true) where id = auth.uid();
end $$;

-- ---------- функції учня ----------

create or replace function public.my_home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r record;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  for r in select id from public.attempts where user_id = uid and status = 'in_progress' loop
    perform private.settle(r.id);
  end loop;
  return jsonb_build_object(
    'now', now(),
    'is_teacher', private.is_teacher(), 'access', private.has_access(),
    -- Чи людина вже вчилась тут: закритий доступ пояснюємо їй інакше, ніж новій.
    'returning', exists (select 1 from public.attempts a where a.user_id = uid and private.is_begun(a.id)),
    'name', (select full_name from public.profiles where id = uid),
    'tests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'kind', t.content->>'kind',
        'parts', (select jsonb_object_agg(s.key, (s.value - 'tasks') || jsonb_build_object('tasks', jsonb_array_length(s.value->'tasks')))
                    from jsonb_each(t.content->'sections') s),
        'minutes', (select jsonb_object_agg(s.key, s.value->'minutes') from jsonb_each(t.content->'sections') s),
        'attempt', case when a.id is null then null else jsonb_build_object(
          'id', a.id, 'status', a.status,
          'past', (select count(*) from public.attempt_past z where z.attempt_id = a.id and z.shown_at is not null),
          'sections', coalesce((select jsonb_object_agg(s.section, jsonb_build_object(
              'deadline', s.deadline, 'finished', s.finished_at is not null))
            from public.attempt_sections s where s.attempt_id = a.id), '{}')) end
        ) order by t.created_at)
      from public.tests t left join public.attempts a on a.test_id = t.id and a.user_id = uid
      where private.has_access() and (t.is_open or a.id is not null)), '[]'));
end $$;

create or replace function public.start_attempt(p_test text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform private.require_access();
  select id into v from public.attempts where user_id = uid and test_id = p_test;
  if found then return v; end if;
  if not exists (select 1 from public.tests t join public.test_secrets s on s.test_id = t.id
                  where t.id = p_test and t.is_open
                    and upper(s.access_code) = upper(btrim(p_code))) then
    raise exception 'bad_code';
  end if;
  insert into public.attempts (user_id, test_id) values (uid, p_test)
    on conflict (user_id, test_id) do nothing;
  select id into v from public.attempts where user_id = uid and test_id = p_test;
  return v;
end $$;

create or replace function public.start_section(p_attempt uuid, p_section text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attempts; c jsonb; s public.attempt_sections;
begin
  a := private.require_own_attempt(p_attempt);
  perform private.require_access();
  select content#>array['sections', p_section] into c from public.tests where id = a.test_id;
  if c is null then raise exception 'section_not_found'; end if;
  if a.status = 'in_progress' then
    insert into public.attempt_sections (attempt_id, section, deadline)
      values (p_attempt, p_section, now() + make_interval(mins => (c->>'minutes')::int))
      on conflict do nothing;
  end if;
  s := private.require_active(p_attempt, p_section);
  return jsonb_build_object('test', a.test_id, 'content', c, 'answers', s.answers, 'plays', s.plays,
                            'deadline', s.deadline, 'now', now());
end $$;

create or replace function public.save_answers(p_attempt uuid, p_section text, p_answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_active(p_attempt, p_section);
  if jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 30000 then
    raise exception 'bad_answers';
  end if;
  update public.attempt_sections set answers = p_answers
   where attempt_id = p_attempt and section = p_section;
end $$;

create or replace function public.finish_section(p_attempt uuid, p_section text, p_answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.save_answers(p_attempt, p_section, p_answers);
  update public.attempt_sections set finished_at = now()
   where attempt_id = p_attempt and section = p_section;
  perform private.settle(p_attempt);
end $$;

-- Рахує прослуховування. false означає, що всі вже використано. Скільки їх, каже plays частини, інакше 2.
create or replace function public.register_play(p_attempt uuid, p_section text, p_track text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.attempt_sections; n int; most int;
begin
  s := private.require_active(p_attempt, p_section);
  if p_track !~ '^[a-z0-9]{1,10}$' then raise exception 'bad_track'; end if;
  n := coalesce((s.plays->>p_track)::int, 0);
  select coalesce((t.content#>>array['sections', p_section, 'plays'])::int, 2) into most
    from public.attempts a join public.tests t on t.id = a.test_id where a.id = p_attempt;
  if n >= most then return false; end if;
  update public.attempt_sections set plays = plays || jsonb_build_object(p_track, n + 1)
   where attempt_id = p_attempt and section = p_section;
  return true;
end $$;

-- Єдиний шлях учня до балів. До публікації повертає null.
-- Тексти записів тесту за частинами, з номерами питань до кожного.
create or replace function private.transcripts(p_test text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(z.key, z.list), '{}') from (
    select s.key, jsonb_agg(jsonb_build_object('title', k.v->>'title', 'text', x.texts->>(k.v->>'track'), 'from', q.a, 'to', q.b) order by k.i) list
      from public.tests t join public.test_secrets x on x.test_id = t.id
      cross join lateral jsonb_each(coalesce(t.content->'sections', '{}')) s
      cross join lateral jsonb_array_elements(s.value->'tasks') with ordinality k(v, i)
      cross join lateral (select min((n #>> '{}')::int) a, max((n #>> '{}')::int) b from jsonb_path_query(k.v, '$.blocks[*].items[*].n') n where n #>> '{}' ~ '^[0-9]{1,6}$') q
     where t.id = p_test and btrim(coalesce(x.texts->>(k.v->>'track'), '')) <> '' group by s.key) z
$$;

create or replace function public.get_result(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attempts; k jsonb;
begin
  a := private.require_own_attempt(p_attempt);
  if a.status <> 'published' then return null; end if;
  select keys into k from public.test_secrets where test_id = a.test_id;
  return jsonb_build_object(
    'title', (select title from public.tests where id = a.test_id),
    'kind', (select content->>'kind' from public.tests where id = a.test_id),
    'parts', (select jsonb_agg(p) from public.tests t, jsonb_object_keys(t.content->'sections') p where t.id = a.test_id),
    'scores', private.scores(p_attempt),
    'comments', (select jsonb_build_object('escrita', escrita_comment, 'oral', oral_comment)
                   from public.grades where attempt_id = p_attempt),
    'letter', (select answers->>'text' from public.attempt_sections
                where attempt_id = p_attempt and section = 'escrita'),
    'transcripts', private.transcripts(a.test_id),
    -- Питання й ключ лише для частин, які перевіряє сервер. Для розбору на сторінці результату.
    'keys', k,
    'content', (select jsonb_object_agg(p.key, p.value) from public.tests t, jsonb_each(t.content->'sections') p where t.id = a.test_id and k ? p.key),
    'marks', (select jsonb_object_agg(sec.key, (
        select jsonb_object_agg(q.key, jsonb_build_object(
          'answer', s.answers->>q.key, 'ok', coalesce(s.answers->>q.key = q.value, false)))
        from jsonb_each_text(sec.value) q))
      from jsonb_each(k) sec
      left join public.attempt_sections s on s.attempt_id = p_attempt and s.section = sec.key));
end $$;

-- Слова, які учень підкреслив у читанні. Доступні й після завершення частини.
-- Попередні спроби, результат яких учень уже бачив. Ключів не віддаємо, лише чи відповідь правильна.
create or replace function public.my_past(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attempts;
begin
  a := private.require_own_attempt(p_attempt);
  return jsonb_build_object('title', (select title from public.tests where id = a.test_id),
    'past', coalesce((select jsonb_agg(jsonb_build_object('section', z.section, 'finished_at', z.old->>'finished_at',
        'letter', z.old#>>'{answers,text}',
        'marks', (select jsonb_object_agg(q.key, jsonb_build_object('answer', z.old->'answers'->>q.key, 'ok', coalesce(z.old->'answers'->>q.key = q.value, false)))
                    from jsonb_each_text(z.grade->'keys') q)) || (z.grade - 'keys') order by z.id)
      from public.attempt_past z where z.attempt_id = p_attempt and z.shown_at is not null), '[]'));
end $$;

create or replace function public.my_words(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_own_attempt(p_attempt);
  return coalesce((select answers->'words' from public.attempt_sections
                    where attempt_id = p_attempt and section = 'lectura'), '[]');
end $$;

-- Матеріал для читання: тексти, посилання й файли без питань.
create or replace function public.open_material(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attempts;
begin
  a := private.require_own_attempt(p_attempt);
  perform private.require_access();
  return (select jsonb_build_object('title', title, 'blocks', content->'blocks')
            from public.tests where id = a.test_id and content->>'kind' = 'material');
end $$;

-- ---------- функції викладача ----------

create or replace function public.t_attempt(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_work(p_attempt);
  perform private.settle(p_attempt);
  return (select jsonb_build_object(
      'id', a.id, 'name', p.full_name, 'email', p.email, 'status', a.status,
      'content', t.content, 'keys', x.keys, 'scores', private.scores(a.id),
      'sections', coalesce((select jsonb_object_agg(s.section, to_jsonb(s) - 'attempt_id')
                     from public.attempt_sections s where s.attempt_id = a.id), '{}'),
      'grade', (select to_jsonb(g) from public.grades g where g.attempt_id = a.id),
      'undo', coalesce((select jsonb_agg(z.section order by z.id) from private.returnable(a.id) z), '[]'),
      'past', coalesce((select jsonb_agg(jsonb_build_object('section', z.section, 'finished_at', z.old->>'finished_at', 'answers', z.old->'answers', 'shown', z.shown_at is not null) || z.grade order by z.id)
                 from public.attempt_past z where z.attempt_id = a.id), '[]'))
    from public.attempts a join public.profiles p on p.id = a.user_id
    join public.tests t on t.id = a.test_id join public.test_secrets x on x.test_id = t.id
    where a.id = p_attempt);
end $$;

create or replace function public.t_save_grade(p_attempt uuid, p_escrita jsonb, p_oral jsonb,
  p_escrita_comment text, p_oral_comment text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_work(p_attempt);
  insert into public.grades (attempt_id, escrita, oral, escrita_comment, oral_comment)
  values (p_attempt, p_escrita, p_oral, left(p_escrita_comment, 5000), left(p_oral_comment, 5000))
  on conflict (attempt_id) do update set escrita = excluded.escrita, oral = excluded.oral,
    escrita_comment = excluded.escrita_comment, oral_comment = excluded.oral_comment, updated_at = now();
  if exists (select 1 from public.attempts where id = p_attempt and status = 'published')
     and not private.is_graded(p_attempt) then
    raise exception 'not_graded';
  end if;
  return private.scores(p_attempt);
end $$;

-- Публікує роботи. Непереверені або незавершені не чіпає; повертає, скільки змінено.
create or replace function public.t_publish(p_attempts uuid[], p_on boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform private.require_teacher();
  if p_on then
    update public.attempts a set status = 'published', published_at = now()
     where a.id = any(p_attempts) and private.is_mine(a.user_id) and a.status = 'submitted' and private.is_graded(a.id);
  else
    update public.attempts set status = 'submitted', published_at = null
     where id = any(p_attempts) and private.is_mine(user_id) and status = 'published';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- Кому ще не надіслано лист про оцінену роботу. Викликає функція notify-result від імені викладача.
create or replace function public.t_to_notify(p_attempts uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'email', u.email, 'name', p.full_name, 'title', t.title))
    from public.attempts a join auth.users u on u.id = a.user_id join public.profiles p on p.id = a.user_id
    join public.tests t on t.id = a.test_id
    where a.id = any(p_attempts) and private.is_mine(a.user_id) and p.mail_results and a.status = 'published' and a.notified_at is null), '[]');
end $$;

create or replace function public.t_notified(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_work(p_attempt);
  update public.attempts set notified_at = now() where id = p_attempt and status = 'published';
end $$;

-- Дає учневі пройти частину ще раз. Попередня спроба з відповідями, оцінкою й коментарем переходить в attempt_past і лишається там.
create or replace function public.t_reset_section(p_attempt uuid, p_section text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.attempts; g jsonb; seen timestamptz; keys jsonb;
begin
  perform private.require_work(p_attempt);
  select * into a from public.attempts where id = p_attempt for update;
  perform private.settle(p_attempt);
  select * into a from public.attempts where id = p_attempt;
  select to_jsonb(x) into g from public.grades x where x.attempt_id = p_attempt;
  select x.keys->p_section into keys from public.test_secrets x where x.test_id = a.test_id;
  -- Результат учень бачив, якщо його показали після того, як він закінчив цю частину.
  seen := coalesce(a.published_at, (select max(z.shown_at) from public.attempt_past z where z.attempt_id = p_attempt));
  insert into public.attempt_past (attempt_id, section, old, grade, was, shown_at)
    select p_attempt, p_section, to_jsonb(s),
        jsonb_build_object('score', private.scores(p_attempt)->p_section)
          || case when p_section in ('escrita', 'oral') then jsonb_build_object('comment', coalesce(g->>(p_section || '_comment'), ''))
                  else jsonb_build_object('keys', coalesce(keys, '{}')) end,
        -- Коли відкрито кілька частин, важить стан роботи до першої з них.
        coalesce((select z.was from private.returnable(p_attempt) z order by z.id limit 1),
          jsonb_build_object('status', a.status, 'submitted_at', a.submitted_at, 'published_at', a.published_at, 'notified_at', a.notified_at, 'since', now())),
        case when s.finished_at <= seen then seen end
      from public.attempt_sections s where s.attempt_id = p_attempt and s.section = p_section;
  delete from public.attempt_sections where attempt_id = p_attempt and section = p_section;
  if p_section = 'escrita' then update public.grades set escrita = '{}', escrita_comment = '', updated_at = now() where attempt_id = p_attempt;
  elsif p_section = 'oral' then update public.grades set oral = '{}', oral_comment = '', updated_at = now() where attempt_id = p_attempt; end if;
  update public.attempts set status = 'in_progress', submitted_at = null, published_at = null, notified_at = null where id = p_attempt;
end $$;

-- Робить попередню спробу знову чинною, якщо учень іще не почав частину знову.
create or replace function public.t_undo_reset(p_attempt uuid, p_section text) returns void
language plpgsql security definer set search_path = '' as $$
declare z public.attempt_past;
begin
  perform private.require_work(p_attempt);
  perform 1 from public.attempts where id = p_attempt for update;
  select * into z from private.returnable(p_attempt) r where r.section = p_section;
  if z.id is null then raise exception 'undo_late'; end if;
  insert into public.attempt_sections select (jsonb_populate_record(null::public.attempt_sections, z.old)).*;
  if p_section = 'escrita' then update public.grades set escrita = coalesce(z.grade#>'{score,rubric}', '{}'), escrita_comment = coalesce(z.grade->>'comment', '') where attempt_id = p_attempt;
  elsif p_section = 'oral' then update public.grades set oral = coalesce(z.grade#>'{score,rubric}', '{}'), oral_comment = coalesce(z.grade->>'comment', '') where attempt_id = p_attempt; end if;
  delete from public.attempt_past where id = z.id;
  -- Робота повертається у попередній стан, коли знову повна й учень тим часом нічого не переробив. Інакше її треба перевірити.
  if not exists (select 1 from public.attempts a join public.tests t on t.id = a.test_id, jsonb_object_keys(t.content->'sections') k
        where a.id = p_attempt and not exists (select 1 from public.attempt_sections s where s.attempt_id = a.id and s.section = k and s.finished_at is not null))
     and not exists (select 1 from public.attempt_sections s where s.attempt_id = p_attempt and s.started_at > (z.was->>'since')::timestamptz) then
    update public.attempts set status = z.was->>'status', submitted_at = (z.was->>'submitted_at')::timestamptz,
      published_at = (z.was->>'published_at')::timestamptz, notified_at = (z.was->>'notified_at')::timestamptz where id = p_attempt;
  end if;
  perform private.settle(p_attempt);
end $$;

-- Стара таблиця тримала спробу лише до повернення. Переносимо, що в ній є.
do $$ begin
  if to_regclass('public.attempt_undo') is not null then
    insert into public.attempt_past (attempt_id, section, old, grade, was, shown_at, at)
      select z.attempt_id, z.section, z.old,
        case when z.section in ('escrita', 'oral') then jsonb_build_object('comment', coalesce(z.grade->>'comment', ''),
               'score', jsonb_build_object('rubric', coalesce(z.grade->'marks', '{}'), 'points', private.rubric_points(z.grade->'marks')))
             else jsonb_build_object('keys', coalesce(x.keys->z.section, '{}'), 'score', jsonb_build_object('correct', private.correct(x.keys->z.section, z.old->'answers'),
               'total', c.n, 'points', round(private.correct(x.keys->z.section, z.old->'answers')::numeric / nullif(c.n, 0) * 25, 2))) end,
        z.was || jsonb_build_object('since', z.at), (z.was->>'published_at')::timestamptz, z.at
      from public.attempt_undo z join public.attempts a on a.id = z.attempt_id join public.test_secrets x on x.test_id = a.test_id
      join public.tests t on t.id = a.test_id cross join lateral (select (t.content#>>array['sections', z.section, 'total'])::int n) c order by z.at;
    drop table public.attempt_undo;
  end if;
end $$;

-- Закриває роботу, яку учень не доробив. Непройдені частини лишаються порожніми.
create or replace function public.t_close_attempt(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_work(p_attempt);
  insert into public.attempt_sections (attempt_id, section, deadline, finished_at)
    select p_attempt, k, now(), now() from public.attempts a join public.tests t on t.id = a.test_id,
      jsonb_object_keys(t.content->'sections') k where a.id = p_attempt
    on conflict (attempt_id, section) do update
      set finished_at = coalesce(public.attempt_sections.finished_at, now());
  perform private.settle(p_attempt);
end $$;

create or replace function private.missing(p_test text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'keys', coalesce((select jsonb_object_agg(s.key, (s.value->>'total')::int
               - (select count(*) from jsonb_each_text(coalesce(x.keys->s.key, '{}'))))
             from jsonb_each(t.content->'sections') s where s.value ? 'total'), '{}'),
    'audio', coalesce((select jsonb_agg(tr) from jsonb_array_elements_text(t.content->'tracks') tr
              where not exists (select 1 from storage.objects o
                where o.bucket_id = 'audio' and o.name = p_test || '/' || tr)), '[]'))
  from public.tests t join public.test_secrets x on x.test_id = t.id where t.id = p_test
$$;

create or replace function public.t_save_test(p_test text, p_code text, p_keys jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  update public.test_secrets set access_code = btrim(p_code), keys = p_keys where test_id = p_test;
end $$;

-- Тексти, питання, ключі й код разом. Склад частин і кількість питань у повному тесті незмінні,
-- у конструкторі їх можна міняти, поки ніхто не почав: від них залежать бали зданих робіт.
create or replace function public.t_save_material(p_test text, p_title text, p_code text, p_content jsonb, p_keys jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare old jsonb; s text; fixed boolean; now_s jsonb := coalesce(p_content->'sections', '{}'); old_s jsonb;
begin
  perform private.require_teacher();
  select content into old from public.tests where id = p_test for update;
  if old is null then raise exception 'test_not_found'; end if;
  if btrim(p_title) = '' then raise exception 'empty_title'; end if;
  if length(p_content::text) > 300000 or p_content->>'kind' is distinct from old->>'kind' then
    raise exception 'bad_content';
  end if;
  old_s := coalesce(old->'sections', '{}');
  fixed := old->>'kind' is null or exists (select 1 from public.attempts a where a.test_id = p_test and private.is_begun(a.id));
  if fixed and p_content->'tracks' is distinct from old->'tracks' then raise exception 'locked'; end if;
  for s in select jsonb_object_keys(old_s || now_s) loop
    if s not in ('lectura','auditiva','escrita','oral') then raise exception 'bad_content'; end if;
    if fixed and (not now_s ? s or not old_s ? s or now_s#>array[s, 'total'] is distinct from old_s#>array[s, 'total']) then
      raise exception 'locked';
    end if;
    if now_s ? s and coalesce(now_s#>>array[s, 'minutes'], '') !~ '^[1-9][0-9]{0,2}$' then raise exception 'bad_content'; end if;
  end loop;
  update public.tests set title = left(btrim(p_title), 120), content = p_content where id = p_test;
  update public.test_secrets set access_code = coalesce(btrim(p_code), access_code), keys = p_keys where test_id = p_test;
end $$;

-- Те саме разом із текстами записів. Без p_texts вони лишаються, як були.
create or replace function public.t_save_material(p_test text, p_title text, p_code text, p_content jsonb, p_keys jsonb, p_texts jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.t_save_material(p_test, p_title, p_code, p_content, p_keys);
  if coalesce(jsonb_typeof(p_texts), '') <> 'object' or length(p_texts::text) > 200000 then raise exception 'bad_content'; end if;
  -- Лише для наявних записів: текст прибраного завдання не лишається.
  update public.test_secrets set texts = coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each_text(p_texts) e
      where coalesce(p_content->'tracks', '[]') ? e.key and btrim(e.value) <> ''), '{}') where test_id = p_test;
end $$;

-- kind: немає (повний тест DELE з чотирьох частин), task (конструктор), material (без питань).
create or replace function public.t_create_test(p_title text, p_content jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := 'test-' || left(gen_random_uuid()::text, 8);
begin
  perform private.require_teacher();
  if btrim(p_title) = '' then raise exception 'empty_title'; end if;
  if not (case p_content->>'kind' when 'task' then coalesce(jsonb_typeof(p_content->'sections') = 'object', false)
           when 'material' then coalesce(jsonb_typeof(p_content->'blocks') = 'array', false)
           else p_content->>'kind' is null and coalesce(p_content->'sections' ?& array['lectura','auditiva','escrita','oral'], false) end)
     or length(p_content::text) > 300000 then raise exception 'bad_content'; end if;
  insert into public.tests (id, title, content, created_by) values (v, left(btrim(p_title), 120), p_content, auth.uid());
  insert into public.test_secrets (test_id, access_code)
    values (v, 'DELE-' || upper(left(gen_random_uuid()::text, 6)));
  return v;
end $$;

create or replace function public.t_hide_test(p_test text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  -- Приховане зникає в усіх, тому чужі роботи може прибрати лише адміністратор.
  if p_on and exists (select 1 from public.attempts where test_id = p_test and not private.is_mine(user_id)) then raise exception 'not_yours'; end if;
  update public.tests set is_hidden = p_on, is_open = is_open and not p_on where id = p_test;
end $$;

-- Усі, хто підтвердив пошту, і що кому дано.
-- Дати тест учневі або забрати. Розпочату роботу забрати не можна.
create or replace function public.t_assign(p_test text, p_users uuid[], p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if exists (select 1 from unnest(p_users) u where not private.is_mine(u)) then raise exception 'not_yours'; end if;
  if p_on then
    insert into public.attempts (user_id, test_id) select u, p_test from unnest(p_users) u
      on conflict (user_id, test_id) do nothing;
  else
    delete from public.attempts a where a.test_id = p_test and a.user_id = any(p_users)
      and not private.is_begun(a.id);
    if exists (select 1 from public.attempts where test_id = p_test and user_id = any(p_users)) then
      raise exception 'already_started';
    end if;
  end if;
end $$;

create or replace function public.t_groups() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'teacher', g.teacher_id,
      'members', coalesce((select jsonb_agg(m.user_id) from public.group_members m where m.group_id = g.id), '[]'),
      'tests', coalesce((select jsonb_agg(x.test_id) from public.group_tests x where x.group_id = g.id), '[]')) order by g.created_at)
    from public.groups g where private.is_admin() or g.teacher_id = auth.uid()), '[]');
end $$;

create or replace function public.t_save_group(p_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform private.require_admin();
  if btrim(p_name) = '' then raise exception 'empty_title'; end if;
  if v is null then insert into public.groups (name) values (left(btrim(p_name), 80)) returning id into v;
  else update public.groups set name = left(btrim(p_name), 80) where id = v; end if;
  return v;
end $$;

-- Прибирає лише групу. Учні й дані їм матеріали лишаються.
create or replace function public.t_delete_group(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  delete from public.groups where id = p_id;
end $$;

create or replace function public.t_group_member(p_group uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_on then
    insert into public.group_members (group_id, user_id) values (p_group, p_user) on conflict do nothing;
    insert into public.attempts (user_id, test_id) select p_user, x.test_id from public.group_tests x where x.group_id = p_group
      on conflict (user_id, test_id) do nothing;
  else
    delete from public.group_members where group_id = p_group and user_id = p_user;
  end if;
end $$;

-- Дати групі або забрати. Розпочаті роботи лишаються, як і дане через іншу групу.
create or replace function public.t_group_test(p_group uuid, p_test text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_group(p_group);
  if p_on then
    insert into public.group_tests (group_id, test_id) values (p_group, p_test) on conflict do nothing;
    insert into public.attempts (user_id, test_id) select m.user_id, p_test from public.group_members m where m.group_id = p_group
      on conflict (user_id, test_id) do nothing;
  else
    delete from public.group_tests where group_id = p_group and test_id = p_test;
    delete from public.attempts a where a.test_id = p_test
      and a.user_id in (select user_id from public.group_members where group_id = p_group)
      and not private.is_begun(a.id)
      and not exists (select 1 from public.group_members m join public.group_tests x on x.group_id = m.group_id
                       where m.user_id = a.user_id and x.test_id = p_test);
  end if;
end $$;

-- ---------- адміністратор ----------

-- Хто я в панелі: від цього залежить, які кнопки показати.
-- Уся група одним збереженням: або проходить усе, або нічого. Викладач міняє лише те, що дано групі.
create or replace function public.t_put_group(p_id uuid, p_name text, p_teacher uuid, p_members uuid[], p_tests text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; u uuid; x text;
begin
  if private.is_admin() then
    v := public.t_save_group(p_id, p_name);
    perform public.t_group_teacher(v, p_teacher);
    for u in select user_id from public.group_members where group_id = v and user_id <> all(p_members) loop
      perform public.t_group_member(v, u, false);
    end loop;
  else
    perform private.require_group(v);
  end if;
  for x in select test_id from public.group_tests where group_id = v and test_id <> all(p_tests) loop
    perform public.t_group_test(v, x, false);
  end loop;
  if private.is_admin() then
    for u in select unnest(p_members) except select user_id from public.group_members where group_id = v loop
      perform public.t_group_member(v, u, true);
    end loop;
  end if;
  for x in select unnest(p_tests) except select test_id from public.group_tests where group_id = v loop
    perform public.t_group_test(v, x, true);
  end loop;
  return v;
end $$;

-- Кому дано матеріал: зміни для груп і людей одним збереженням.
create or replace function public.t_give(p_test text, p_groups_on uuid[], p_groups_off uuid[], p_users_on uuid[], p_users_off uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  perform private.require_teacher();
  foreach g in array p_groups_off loop perform public.t_group_test(g, p_test, false); end loop;
  perform public.t_assign(p_test, p_users_off, false);
  foreach g in array p_groups_on loop perform public.t_group_test(g, p_test, true); end loop;
  perform public.t_assign(p_test, p_users_on, true);
end $$;

-- Групи й завдання однієї людини одним збереженням. Групи змінює лише адміністратор: це перевіряє t_group_member.
create or replace function public.t_put_person(p_user uuid, p_groups_on uuid[], p_groups_off uuid[], p_tests_on text[], p_tests_off text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid; x text;
begin
  perform private.require_teacher();
  if not private.is_mine(p_user) then raise exception 'not_yours'; end if;
  foreach g in array p_groups_off loop perform public.t_group_member(g, p_user, false); end loop;
  foreach g in array p_groups_on loop perform public.t_group_member(g, p_user, true); end loop;
  foreach x in array p_tests_off loop perform public.t_assign(x, array[p_user], false); end loop;
  foreach x in array p_tests_on loop perform public.t_assign(x, array[p_user], true); end loop;
end $$;

drop function if exists public.t_attempts();
-- Бібліотека матеріалів без текстів і ключів: для списків. Повний вміст дає t_tests для потрібних id.
create or replace function public.t_library() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', coalesce(t.content->>'kind', 'full'),
      'is_open', t.is_open, 'is_hidden', t.is_hidden, 'given', coalesce(n.given, 0),
      'author', (select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.id = t.created_by),
      -- Змінюється разом із текстами, ключами або складом аудіо: доки те саме, повний вміст повторно не просимо.
      'stamp', concat_ws('.', t.xmin, x.xmin, coalesce(s.n, 0))) order by t.created_at desc)
    from public.tests t join public.test_secrets x on x.test_id = t.id
    left join (select split_part(name, '/', 1) id, count(*) n from storage.objects where bucket_id = 'audio' group by 1) s on s.id = t.id
    left join (select a.test_id, count(*) given from public.attempts a where a.user_id in (select private.my_people()) group by 1) n on n.test_id = t.id), '[]');
end $$;

drop function if exists public.t_tests();
create or replace function public.t_tests(p_ids text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'content', t.content,
      'started', (select count(*) from public.attempts a where a.test_id = t.id and private.is_begun(a.id)),
      'is_open', t.is_open, 'is_hidden', t.is_hidden, 'access_code', x.access_code, 'keys', x.keys, 'texts', x.texts, 'missing', private.missing(t.id)))
    from public.tests t join public.test_secrets x on x.test_id = t.id where t.id = any(p_ids)), '[]');
end $$;

-- Люди для списків: лише лічильники. Роботи однієї людини дає t_person, одного матеріалу t_given.
create or replace function public.t_students() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email,
      'is_teacher', x.user_id is not null, 'is_admin', coalesce(x.is_admin, false), 'access', p.access,
      'given', coalesce(n.given, 0), 'waiting', coalesce(n.waiting, 0), 'joined', p.created_at,
      -- Вхід лишається чинним тижнями, тому активність видно ще й з того, коли браузер востаннє його поновив.
      'seen', greatest(u.last_sign_in_at, e.at)) order by p.created_at desc)
    from public.profiles p join auth.users u on u.id = p.id left join public.teachers x on x.user_id = p.id
    left join (select user_id, max(refreshed_at) at time zone 'utc' at from auth.sessions group by 1) e on e.user_id = p.id
    left join (select a.user_id, count(*) given, count(*) filter (where a.status = 'submitted') waiting
                 from public.attempts a join public.tests t on t.id = a.test_id where not t.is_hidden group by 1) n on n.user_id = p.id
    where u.email_confirmed_at is not null and p.id in (select private.my_people())), '[]');
end $$;

create or replace function public.t_person(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if not private.is_mine(p_user) then raise exception 'not_yours'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'test', a.test_id, 'title', t.title, 'kind', coalesce(t.content->>'kind', 'full'), 'status', a.status,
      'started', private.is_begun(a.id)) order by a.created_at desc)
    from public.attempts a join public.tests t on t.id = a.test_id where a.user_id = p_user and not t.is_hidden), '[]');
end $$;

create or replace function public.t_given(p_test text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('user', a.user_id, 'status', a.status,
      'started', private.is_begun(a.id)))
    from public.attempts a where a.test_id = p_test and a.user_id in (select private.my_people())), '[]');
end $$;

-- Роботи сторінками: пошук, фільтри й лічильники рахує база, тому список не росте разом зі школою.
create or replace function public.t_works(p_tab text, p_group uuid, p_teacher uuid, p_find text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v text := p_tab; found_words text[] := regexp_split_to_array(lower(btrim(coalesce(p_find, ''))), '\s+'); n jsonb; out jsonb;
begin
  perform private.require_teacher();
  -- Закриваємо лише те, де час уже вийшов: решту закриває сам учень.
  for r in select distinct a.id from public.attempts a join public.attempt_sections s on s.attempt_id = a.id
            where a.status = 'in_progress' and s.finished_at is null and s.deadline < now() loop
    perform private.settle(r.id);
  end loop;
  create temp table if not exists found_works (id uuid, tab text, at timestamptz, names jsonb) on commit drop;
  truncate found_works;
  insert into found_works
    select a.id, case a.status when 'in_progress' then 'now' when 'published' then 'done' else case when private.is_graded(a.id) then 'ready' else 'todo' end end,
           coalesce(a.submitted_at, a.created_at), g.names
      from public.attempts a join public.profiles p on p.id = a.user_id join public.tests t on t.id = a.test_id
      left join lateral (select jsonb_agg(x.name order by x.name) names, array_agg(x.id) ids, array_agg(x.teacher_id) teachers
                           from public.group_members m join public.groups x on x.id = m.group_id
                          where m.user_id = a.user_id and (private.is_admin() or x.teacher_id = auth.uid())) g on true
     where not t.is_hidden and a.user_id in (select private.my_people())
       and private.is_begun(a.id)
       and (p_group is null or p_group = any(g.ids)) and (p_teacher is null or p_teacher = any(g.teachers))
       and not exists (select 1 from unnest(found_words) w
                        where position(w in lower(concat_ws(' ', p.full_name, p.email, t.title, g.names::text))) = 0);
  select jsonb_object_agg(tab, c) into n from (select tab, count(*) c from found_works group by tab) q;
  n := coalesce(n, '{}');
  if v is null then v := coalesce((select k from unnest(array['todo','ready','now','done']) with ordinality q(k, i) where n ? k order by i limit 1), 'todo'); end if;
  -- Хто здав раніше, того перевіряємо раніше. Решта: найновіші згори.
  select jsonb_agg(jsonb_build_object('id', a.id, 'name', p.full_name, 'email', p.email, 'groups', coalesce(q.names, '[]'), 'test', t.title,
      'parts', (select jsonb_agg(k) from jsonb_object_keys(t.content->'sections') k), 'submitted_at', a.submitted_at,
      'done', (select count(*) from public.attempt_sections s where s.attempt_id = a.id and s.finished_at is not null),
      'scores', private.scores(a.id)) order by q.i) into out
    from (select *, row_number() over (order by case when v = 'todo' then at end, at desc, id) i from found_works where tab = v
           order by 5 limit least(greatest(p_limit, 1), 300)) q
    join public.attempts a on a.id = q.id join public.profiles p on p.id = a.user_id join public.tests t on t.id = a.test_id;
  return jsonb_build_object('tab', v, 'counts', n, 'rows', coalesce(out, '[]'),
    'ready', case when v = 'ready' then (select coalesce(jsonb_agg(id), '[]') from found_works where tab = 'ready') else '[]' end,
    'any', exists (select 1 from public.attempts a where a.user_id in (select private.my_people()) and private.is_begun(a.id)));
end $$;

-- Де група помиляється. Для чого вже є здані частини: кожна група з кожним завданням, а без групи всі учні викладача разом.
create or replace function public.t_results() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.last desc) from (
    select x.id "group", x.name, t.id test, t.title, count(*) given, count(*) filter (where a.status <> 'in_progress') done,
           max((select max(s.finished_at) from public.attempt_sections s where s.attempt_id = a.id)) last
      from public.attempts a join public.tests t on t.id = a.test_id
      cross join lateral (
        select g.id, g.name from public.group_members m join public.groups g on g.id = m.group_id
         where m.user_id = a.user_id and (private.is_admin() or g.teacher_id = auth.uid())
        union all select null, null where not exists (select 1 from public.teachers w where w.user_id = a.user_id)) x
     where not t.is_hidden and coalesce(t.content->>'kind', '') <> 'material' and a.user_id in (select private.my_people())
     group by x.id, x.name, t.id, t.title) q where q.last is not null), '[]');
end $$;

-- Відповіді групи на одне завдання. Помилки рахує сторінка: ключі й тексти питань у неї вже є.
-- Береться чинна спроба. Частину, де учень не відповів ні на що, не рахуємо: вона не показує, чого він не знає.
create or replace function public.t_stats(p_test text, p_group uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_group is null then perform private.require_teacher(); else perform private.require_group(p_group); end if;
  for r in select distinct a.id from public.attempts a join public.attempt_sections s on s.attempt_id = a.id
            where a.test_id = p_test and a.status = 'in_progress' and s.finished_at is null and s.deadline < now()
              and a.user_id in (select private.my_people()) loop
    perform private.settle(r.id);
  end loop;
  return (select jsonb_build_object('id', t.id, 'title', t.title, 'sections', coalesce(t.content->'sections', '{}'), 'keys', k.keys,
      'group', (select name from public.groups where id = p_group),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', p.full_name, 'email', p.email, 'status', a.status,
          'answers', coalesce((select jsonb_object_agg(s.section, n.given) from public.attempt_sections s
              cross join lateral (select jsonb_object_agg(e.key, e.value) given from jsonb_each(s.answers) e where e.key ~ '^[0-9]+$' and e.value <> '""') n
             where s.attempt_id = a.id and s.section in ('lectura', 'auditiva') and s.finished_at is not null and n.given is not null), '{}'),
          'marks', jsonb_strip_nulls(jsonb_build_object('escrita', case when private.is_rubric(g.escrita) then g.escrita end, 'oral', case when private.is_rubric(g.oral) then g.oral end)))
          order by p.full_name, p.email)
        from public.attempts a join public.profiles p on p.id = a.user_id left join public.grades g on g.attempt_id = a.id
       where a.test_id = t.id and case when p_group is null
         then a.user_id in (select private.my_people()) and not exists (select 1 from public.teachers w where w.user_id = a.user_id)
         else a.user_id in (select user_id from public.group_members where group_id = p_group) end), '[]'))
    from public.tests t join public.test_secrets k on k.test_id = t.id where t.id = p_test);
end $$;

create or replace function public.t_me() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return jsonb_build_object('id', auth.uid(), 'is_admin', private.is_admin(), 'used', private.stored(), 'limit', private.storage_limit());
end $$;

-- Дає або забирає права викладача. Адміністратора так не зняти. Групи колишнього викладача лишаються без нього.
create or replace function public.t_set_teacher(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_on then
    if not exists (select 1 from auth.users where id = p_user and email_confirmed_at is not null) then raise exception 'user_not_found'; end if;
    insert into public.teachers (user_id) values (p_user) on conflict do nothing;
  else
    if exists (select 1 from public.teachers where user_id = p_user and is_admin) then raise exception 'is_admin'; end if;
    delete from public.teachers where user_id = p_user;
    update public.groups set teacher_id = null where teacher_id = p_user;
  end if;
end $$;

create or replace function public.t_set_access(p_users uuid[], p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  -- Закритий доступ скидає позначку, тому про нове відкриття людина знову дізнається з листа.
  update public.profiles set access = p_on, welcomed_at = case when p_on then welcomed_at end where id = any(p_users);
end $$;

-- Кому ще не надіслано лист про відкритий доступ. Викликає функція notify-result від імені адміністратора.
create or replace function public.t_to_welcome(p_users uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'email', u.email, 'name', p.full_name))
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = any(p_users) and p.access and p.welcomed_at is null and u.email_confirmed_at is not null
      and not exists (select 1 from public.teachers t where t.user_id = p.id)), '[]');
end $$;

create or replace function public.t_welcomed(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.profiles set welcomed_at = now() where id = p_user and access;
end $$;

create or replace function public.t_group_teacher(p_group uuid, p_teacher uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_teacher is not null and not exists (select 1 from public.teachers where user_id = p_teacher) then raise exception 'not_teacher_user'; end if;
  update public.groups set teacher_id = p_teacher where id = p_group;
end $$;

create or replace function public.t_set_open(p_test text, p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare m jsonb := private.missing(p_test);
begin
  perform private.require_admin();
  if p_open and (jsonb_array_length(m->'audio') > 0
      or exists (select 1 from jsonb_each_text(m->'keys') k where k.value::int <> 0)) then
    raise exception 'test_incomplete';
  end if;
  update public.tests set is_open = p_open where id = p_test;
end $$;

-- ---------- файли ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('audio', 'audio', false, 52428800, array['audio/*']),
  ('recordings', 'recordings', false, 15728640, array['audio/*']),
  ('files', 'files', false, 52428800, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/*', 'video/mp4',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Аудіо тесту чути лише під час частини, де воно потрібне. Шлях: <тест>/<доріжка>
create or replace function private.can_hear(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attempts a
    join public.attempt_sections s on s.attempt_id = a.id
    join public.tests t on t.id = a.test_id
    where a.user_id = (select auth.uid()) and s.finished_at is null and now() <= s.deadline
      and a.test_id = split_part(p_name, '/', 1)
      and t.content#>array['sections', s.section, 'tracks'] ? split_part(p_name, '/', 2))
$$;

-- Запис голосу приймаємо лише в папку своєї роботи й лише поки йде усна частина.
create or replace function private.can_record(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.attempts a join public.attempt_sections s on s.attempt_id = a.id
    where a.user_id = (select auth.uid()) and a.id::text = split_part(p_name, '/', 1)
      and s.section = 'oral' and s.finished_at is null
      and now() <= s.deadline + private.grace('oral'))
$$;

-- Файли матеріалу бачить той, кому його дано. Шлях: <матеріал>/<файл>
create or replace function private.can_read_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attempts a
    where a.user_id = (select auth.uid()) and a.test_id = split_part(p_name, '/', 1)) and private.has_access()
$$;

-- Записи голосу чує той, хто може бачити роботу. Шлях: <робота>/<файл>
create or replace function private.can_listen(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attempts a where a.id::text = split_part(p_name, '/', 1) and private.is_mine(a.user_id))
$$;

-- ---------- місце для файлів ----------

-- Обмеження тарифу Supabase. Коли організація їх перевищує, файли перестають відкриватися у всіх, тому зупиняємось раніше.
create table if not exists private.plan (
  one boolean primary key default true check (one),
  name text not null default 'free' check (name in ('free', 'pro'))
);
insert into private.plan default values on conflict do nothing;
alter table private.plan enable row level security;
revoke all on private.plan from public, anon, authenticated;

create or replace function private.storage_limit() returns bigint
language sql stable security definer set search_path = '' as $$ select case name when 'pro' then 100000000000 else 1000000000 end from private.plan $$;

create or replace function private.stored() returns bigint
language sql stable security definer set search_path = '' as $$ select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects $$;

-- Викладачі займають до 90% місця. Решта лишається для записів учнів: їх не зупиняємо ніколи.
create or replace function private.has_room() returns boolean
language sql stable security definer set search_path = '' as $$ select private.stored() < private.storage_limit() * 0.9 $$;

-- Файл, на який уже ніщо не посилається: замінений, прибраний із матеріалу або лишився від стертої частини.
-- Свіжі не чіпаємо: людина могла завантажити файл і ще не зберегти матеріал.
create or replace function private.is_unused(p_bucket text, p_name text, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare own text := split_part(p_name, '/', 1);
begin
  if p_at is null or p_at > now() - interval '1 day' then return false; end if;
  if p_bucket = 'audio' then
    return not exists (select 1 from public.tests where id = own and content->'tracks' ? split_part(p_name, '/', 2));
  elsif p_bucket = 'files' then
    if exists (select 1 from public.tests where id = own and position(p_name in content::text) > 0) then return false; end if;
    return not exists (select 1 from public.tests where position(p_name in content::text) > 0);
  elsif p_bucket = 'recordings' then
    if exists (select 1 from public.attempt_sections where attempt_id::text = own and position(p_name in answers::text) > 0) then return false; end if;
    -- Записи попередніх спроб лишаються разом із ними.
    return not exists (select 1 from public.attempt_past z where z.attempt_id::text = own and position(p_name in z.old::text) > 0);
  end if;
  return false;
end $$;

create or replace function public.t_storage() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare month timestamptz := date_trunc('month', now());
begin
  perform private.require_admin();
  return jsonb_build_object('plan', (select name from private.plan), 'limit', private.storage_limit(), 'used', private.stored(),
    'traffic_limit', case (select name from private.plan) when 'pro' then 250000000000 else 5000000000 end,
    -- Приблизно: кожен запис, який учень увімкнув цього місяця, плюс одне прослуховування кожної відповіді.
    'traffic', (select coalesce(sum((o.metadata->>'size')::bigint), 0) from public.attempt_sections s join public.attempts a on a.id = s.attempt_id
                  cross join lateral jsonb_object_keys(s.plays) k join storage.objects o on o.bucket_id = 'audio' and o.name = a.test_id || '/' || k where s.started_at >= month)
             + (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id = 'recordings' and created_at >= month),
    'buckets', (select coalesce(jsonb_object_agg(bucket_id, n), '{}') from (select bucket_id, sum((metadata->>'size')::bigint) n from storage.objects group by 1) q),
    'unused', (select jsonb_build_object('count', count(*), 'size', coalesce(sum((metadata->>'size')::bigint), 0)) from storage.objects where private.is_unused(bucket_id, name, created_at)),
    'big', (select coalesce(jsonb_agg(q order by size desc), '[]') from (select t.id, t.title, t.is_hidden, sum((o.metadata->>'size')::bigint) size
              from storage.objects o join public.tests t on t.id = split_part(o.name, '/', 1) where o.bucket_id in ('audio', 'files') group by 1, 2, 3 order by 4 desc limit 5) q));
end $$;

create or replace function public.t_unused() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'name', name)) from (select bucket_id, name from storage.objects where private.is_unused(bucket_id, name, created_at) limit 1000) q), '[]');
end $$;

create or replace function public.t_set_plan(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update private.plan set name = p_name where one;
end $$;

drop policy if exists dele_files_read on storage.objects;
create policy dele_files_read on storage.objects for select to authenticated
  using (bucket_id = 'files' and (private.is_teacher() or private.can_read_file(name)));
drop policy if exists dele_files_insert on storage.objects;
create policy dele_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and private.is_teacher() and private.has_room());
drop policy if exists dele_audio_read on storage.objects;
create policy dele_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (private.is_teacher() or private.can_hear(name)));
drop policy if exists dele_audio_insert on storage.objects;
create policy dele_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and private.is_teacher() and private.has_room());
drop policy if exists dele_audio_update on storage.objects;
create policy dele_audio_update on storage.objects for update to authenticated
  using (bucket_id = 'audio' and private.is_teacher())
  with check (bucket_id = 'audio' and private.is_teacher());
-- Видалити можна лише файл, який ніде не використовується, і лише адміністратору.
drop policy if exists dele_unused_delete on storage.objects;
create policy dele_unused_delete on storage.objects for delete to authenticated
  using (private.is_admin() and private.is_unused(bucket_id, name, created_at));
drop policy if exists dele_unused_read on storage.objects;
create policy dele_unused_read on storage.objects for select to authenticated
  using (private.is_admin() and private.is_unused(bucket_id, name, created_at));
drop policy if exists dele_rec_insert on storage.objects;
create policy dele_rec_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings' and private.can_record(name));
drop policy if exists dele_rec_read on storage.objects;
create policy dele_rec_read on storage.objects for select to authenticated
  using (bucket_id = 'recordings' and private.can_listen(name));

-- ---------- права ----------

create or replace function public.ping() returns text language sql stable set search_path = '' as $$ select 'ok' $$;

-- Нові таблиці й функції у public типово закриті для гостей і учнів: доступ щоразу даємо явно.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_teacher(), private.can_hear(text), private.can_record(text), private.can_read_file(text), private.can_listen(text),
  private.is_admin(), private.has_room(), private.is_unused(text,text,timestamptz) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'my_home()', 'my_profile()', 'my_mail(boolean)', 'start_attempt(text,text)', 'start_section(uuid,text)', 'save_answers(uuid,text,jsonb)',
    'finish_section(uuid,text,jsonb)', 'register_play(uuid,text,text)', 'get_result(uuid)', 'my_past(uuid)', 'my_words(uuid)',
    't_attempt(uuid)', 't_save_grade(uuid,jsonb,jsonb,text,text)', 't_publish(uuid[],boolean)',
    't_reset_section(uuid,text)', 't_undo_reset(uuid,text)', 't_close_attempt(uuid)', 't_tests(text[])', 't_save_test(text,text,jsonb)',
    't_set_open(text,boolean)', 't_save_material(text,text,text,jsonb,jsonb)', 't_save_material(text,text,text,jsonb,jsonb,jsonb)', 't_create_test(text,jsonb)',
    't_hide_test(text,boolean)', 't_students()', 't_assign(text,uuid[],boolean)',
    't_to_notify(uuid[])', 't_notified(uuid)', 't_to_welcome(uuid[])', 't_welcomed(uuid)', 'open_material(uuid)', 't_groups()', 't_save_group(uuid,text)', 't_delete_group(uuid)',
    't_group_member(uuid,uuid,boolean)', 't_group_test(uuid,text,boolean)',
    't_me()', 't_set_teacher(uuid,boolean)', 't_set_access(uuid[],boolean)', 't_group_teacher(uuid,uuid)',
    't_storage()', 't_unused()', 't_set_plan(text)',
    't_library()', 't_person(uuid)', 't_put_person(uuid,uuid[],uuid[],text[],text[])', 't_given(text)', 't_results()', 't_stats(text,uuid)', 't_works(text,uuid,uuid,text,integer)', 't_put_group(uuid,text,uuid,uuid[],text[])', 't_give(text,uuid[],uuid[],uuid[],uuid[])'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
