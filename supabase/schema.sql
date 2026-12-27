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
create table if not exists public.tests (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  title text not null,
  content jsonb not null,
  is_open boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.tests add column if not exists is_hidden boolean not null default false;
create table if not exists public.test_secrets (
  test_id text primary key references public.tests(id) on delete cascade,
  access_code text not null check (length(access_code) >= 6),
  keys jsonb not null default '{"lectura":{},"auditiva":{}}'
);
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

-- Запас часу після дедлайну: щоб останнє збереження або запис голосу встигли дійти.
create or replace function private.grace(p_section text) returns interval
language sql immutable set search_path = '' as $$
  select case when p_section = 'oral' then interval '10 minutes' else interval '45 seconds' end
$$;

-- Закриває частини, час яких минув, і всю роботу, коли закрито всі чотири.
create or replace function private.settle(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.attempt_sections set finished_at = deadline
   where attempt_id = p_attempt and finished_at is null
     and now() > deadline + private.grace(section);
  update public.attempts set status = 'submitted', submitted_at = now()
   where id = p_attempt and status = 'in_progress'
     and (select count(*) from public.attempt_sections s
           where s.attempt_id = p_attempt and s.finished_at is not null) = 4;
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

create or replace function private.scores(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  a public.attempts; k jsonb; c jsonb; g public.grades;
  la jsonb; aa jsonb; lt int; at int; lc int; ac int; lp numeric; ap numeric; ep numeric; op numeric;
begin
  select * into a from public.attempts where id = p_attempt;
  select keys into k from public.test_secrets where test_id = a.test_id;
  select content into c from public.tests where id = a.test_id;
  select * into g from public.grades where attempt_id = p_attempt;
  select answers into la from public.attempt_sections where attempt_id = p_attempt and section = 'lectura';
  select answers into aa from public.attempt_sections where attempt_id = p_attempt and section = 'auditiva';
  lt := (c#>>'{sections,lectura,total}')::int;  at := (c#>>'{sections,auditiva,total}')::int;
  lc := private.correct(k->'lectura', la);      ac := private.correct(k->'auditiva', aa);
  lp := round(lc::numeric / lt * 25, 2);        ap := round(ac::numeric / at * 25, 2);
  ep := private.rubric_points(g.escrita);       op := private.rubric_points(g.oral);
  return jsonb_build_object(
    'lectura',  jsonb_build_object('correct', lc, 'total', lt, 'points', lp),
    'auditiva', jsonb_build_object('correct', ac, 'total', at, 'points', ap),
    'escrita',  jsonb_build_object('points', ep, 'rubric', coalesce(g.escrita, '{}')),
    'oral',     jsonb_build_object('points', op, 'rubric', coalesce(g.oral, '{}')),
    'total', lp + ap + ep + op);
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
    'is_teacher', private.is_teacher(),
    'name', (select full_name from public.profiles where id = uid),
    'tests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title,
        'minutes', (select jsonb_object_agg(s.key, s.value->'minutes') from jsonb_each(t.content->'sections') s),
        'attempt', case when a.id is null then null else jsonb_build_object(
          'id', a.id, 'status', a.status,
          'sections', coalesce((select jsonb_object_agg(s.section, jsonb_build_object(
              'deadline', s.deadline, 'finished', s.finished_at is not null))
            from public.attempt_sections s where s.attempt_id = a.id), '{}')) end
        ) order by t.created_at)
      from public.tests t left join public.attempts a on a.test_id = t.id and a.user_id = uid
      where t.is_open or a.id is not null), '[]'));
end $$;

create or replace function public.start_attempt(p_test text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v uuid;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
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

-- Рахує прослуховування. false означає, що обидва вже використано.
create or replace function public.register_play(p_attempt uuid, p_section text, p_track text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.attempt_sections; n int;
begin
  s := private.require_active(p_attempt, p_section);
  if p_track !~ '^[a-z0-9]{1,10}$' then raise exception 'bad_track'; end if;
  n := coalesce((s.plays->>p_track)::int, 0);
  if n >= 2 then return false; end if;
  update public.attempt_sections set plays = plays || jsonb_build_object(p_track, n + 1)
   where attempt_id = p_attempt and section = p_section;
  return true;
end $$;

-- Єдиний шлях учня до балів. До публікації повертає null.
create or replace function public.get_result(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attempts; k jsonb;
begin
  a := private.require_own_attempt(p_attempt);
  if a.status <> 'published' then return null; end if;
  select keys into k from public.test_secrets where test_id = a.test_id;
  return jsonb_build_object(
    'title', (select title from public.tests where id = a.test_id),
    'scores', private.scores(p_attempt),
    'comments', (select jsonb_build_object('escrita', escrita_comment, 'oral', oral_comment)
                   from public.grades where attempt_id = p_attempt),
    'letter', (select answers->>'text' from public.attempt_sections
                where attempt_id = p_attempt and section = 'escrita'),
    'marks', (select jsonb_object_agg(sec.key, (
        select jsonb_object_agg(q.key, jsonb_build_object(
          'answer', s.answers->>q.key, 'ok', coalesce(s.answers->>q.key = q.value, false)))
        from jsonb_each_text(sec.value) q))
      from jsonb_each(k) sec
      left join public.attempt_sections s on s.attempt_id = p_attempt and s.section = sec.key));
end $$;

-- Слова, які учень підкреслив у читанні. Доступні й після завершення частини.
create or replace function public.my_words(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_own_attempt(p_attempt);
  return coalesce((select answers->'words' from public.attempt_sections
                    where attempt_id = p_attempt and section = 'lectura'), '[]');
end $$;

-- ---------- функції викладача ----------

create or replace function public.t_attempts() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform private.require_teacher();
  for r in select id from public.attempts where status = 'in_progress' loop
    perform private.settle(r.id);
  end loop;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'name', p.full_name, 'email', p.email, 'test', t.title, 'status', a.status,
      'started', exists (select 1 from public.attempt_sections s where s.attempt_id = a.id),
      'created_at', a.created_at, 'submitted_at', a.submitted_at,
      'done', (select count(*) from public.attempt_sections s where s.attempt_id = a.id and s.finished_at is not null),
      'scores', private.scores(a.id)) order by a.created_at desc)
    from public.attempts a join public.profiles p on p.id = a.user_id
    join public.tests t on t.id = a.test_id where not t.is_hidden), '[]');
end $$;

create or replace function public.t_attempt(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  perform private.settle(p_attempt);
  return (select jsonb_build_object(
      'id', a.id, 'name', p.full_name, 'email', p.email, 'status', a.status,
      'content', t.content, 'keys', x.keys, 'scores', private.scores(a.id),
      'sections', coalesce((select jsonb_object_agg(s.section, to_jsonb(s) - 'attempt_id')
                     from public.attempt_sections s where s.attempt_id = a.id), '{}'),
      'grade', (select to_jsonb(g) from public.grades g where g.attempt_id = a.id))
    from public.attempts a join public.profiles p on p.id = a.user_id
    join public.tests t on t.id = a.test_id join public.test_secrets x on x.test_id = t.id
    where a.id = p_attempt);
end $$;

create or replace function public.t_save_grade(p_attempt uuid, p_escrita jsonb, p_oral jsonb,
  p_escrita_comment text, p_oral_comment text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if exists (select 1 from public.attempts where id = p_attempt and status = 'published')
     and not (private.is_rubric(p_escrita) and private.is_rubric(p_oral)) then
    raise exception 'not_graded';
  end if;
  insert into public.grades (attempt_id, escrita, oral, escrita_comment, oral_comment)
  values (p_attempt, p_escrita, p_oral, left(p_escrita_comment, 5000), left(p_oral_comment, 5000))
  on conflict (attempt_id) do update set escrita = excluded.escrita, oral = excluded.oral,
    escrita_comment = excluded.escrita_comment, oral_comment = excluded.oral_comment, updated_at = now();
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
     where a.id = any(p_attempts) and a.status = 'submitted'
       and exists (select 1 from public.grades g where g.attempt_id = a.id
                    and private.is_rubric(g.escrita) and private.is_rubric(g.oral));
  else
    update public.attempts set status = 'submitted', published_at = null
     where id = any(p_attempts) and status = 'published';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- Дає учневі пройти частину ще раз, наприклад після збою мікрофона. Старі відповіді стирає.
create or replace function public.t_reset_section(p_attempt uuid, p_section text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  delete from public.attempt_sections where attempt_id = p_attempt and section = p_section;
  update public.attempts set status = 'in_progress', submitted_at = null, published_at = null where id = p_attempt;
end $$;

-- Закриває роботу, яку учень не доробив. Непройдені частини лишаються порожніми.
create or replace function public.t_close_attempt(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  insert into public.attempt_sections (attempt_id, section, deadline, finished_at)
    select p_attempt, s, now(), now() from unnest(array['lectura','auditiva','escrita','oral']) s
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

create or replace function public.t_tests() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'content', t.content,
      'is_open', t.is_open, 'is_hidden', t.is_hidden, 'access_code', x.access_code, 'keys', x.keys, 'missing', private.missing(t.id))
      order by t.created_at)
    from public.tests t join public.test_secrets x on x.test_id = t.id), '[]');
end $$;

create or replace function public.t_save_test(p_test text, p_code text, p_keys jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  update public.test_secrets set access_code = btrim(p_code), keys = p_keys where test_id = p_test;
end $$;

-- Тексти, питання, ключі й код разом. Склад частин і кількість питань міняти не можна:
-- від них залежать бали вже зданих робіт.
create or replace function public.t_save_material(p_test text, p_title text, p_code text, p_content jsonb, p_keys jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare old jsonb; s text;
begin
  perform private.require_teacher();
  select content into old from public.tests where id = p_test for update;
  if old is null then raise exception 'test_not_found'; end if;
  if btrim(p_title) = '' then raise exception 'empty_title'; end if;
  if length(p_content::text) > 300000 or p_content->'tracks' is distinct from old->'tracks' then
    raise exception 'bad_content';
  end if;
  foreach s in array array['lectura','auditiva','escrita','oral'] loop
    if p_content#>array['sections', s, 'total'] is distinct from old#>array['sections', s, 'total']
       or coalesce(p_content#>>array['sections', s, 'minutes'], '') !~ '^[1-9][0-9]{0,2}$' then
      raise exception 'bad_content';
    end if;
  end loop;
  update public.tests set title = left(btrim(p_title), 120), content = p_content where id = p_test;
  update public.test_secrets set access_code = btrim(p_code), keys = p_keys where test_id = p_test;
end $$;

-- Новий тест бере будову наявного, тексти приходять уже порожніми.
create or replace function public.t_create_test(p_title text, p_content jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v text := 'test-' || left(gen_random_uuid()::text, 8);
begin
  perform private.require_teacher();
  if btrim(p_title) = '' then raise exception 'empty_title'; end if;
  if not coalesce(p_content->'sections' ?& array['lectura','auditiva','escrita','oral'], false)
     or length(p_content::text) > 300000 then raise exception 'bad_content'; end if;
  insert into public.tests (id, title, content) values (v, left(btrim(p_title), 120), p_content);
  insert into public.test_secrets (test_id, access_code)
    values (v, 'DELE-' || upper(left(gen_random_uuid()::text, 6)));
  return v;
end $$;

create or replace function public.t_hide_test(p_test text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  update public.tests set is_hidden = p_on, is_open = is_open and not p_on where id = p_test;
end $$;

-- Усі, хто підтвердив пошту, і що кому дано.
create or replace function public.t_students() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email,
      'is_teacher', exists (select 1 from public.teachers x where x.user_id = p.id),
      'attempts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'test', a.test_id, 'status', a.status,
          'started', exists (select 1 from public.attempt_sections s where s.attempt_id = a.id)) order by a.created_at)
        from public.attempts a where a.user_id = p.id), '[]')) order by p.created_at desc)
    from public.profiles p join auth.users u on u.id = p.id
    where u.email_confirmed_at is not null), '[]');
end $$;

-- Дати тест учневі або забрати. Розпочату роботу забрати не можна.
create or replace function public.t_assign(p_test text, p_users uuid[], p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if p_on then
    insert into public.attempts (user_id, test_id) select u, p_test from unnest(p_users) u
      on conflict (user_id, test_id) do nothing;
  else
    delete from public.attempts a where a.test_id = p_test and a.user_id = any(p_users)
      and not exists (select 1 from public.attempt_sections s where s.attempt_id = a.id);
    if exists (select 1 from public.attempts where test_id = p_test and user_id = any(p_users)) then
      raise exception 'already_started';
    end if;
  end if;
end $$;

create or replace function public.t_set_open(p_test text, p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare m jsonb := private.missing(p_test);
begin
  perform private.require_teacher();
  if p_open and (jsonb_array_length(m->'audio') > 0
      or exists (select 1 from jsonb_each_text(m->'keys') k where k.value::int <> 0)) then
    raise exception 'test_incomplete';
  end if;
  update public.tests set is_open = p_open where id = p_test;
end $$;

-- ---------- файли ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('audio', 'audio', false, 52428800, array['audio/*']),
  ('recordings', 'recordings', false, 15728640, array['audio/*'])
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

drop policy if exists dele_audio_read on storage.objects;
create policy dele_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'audio' and (private.is_teacher() or private.can_hear(name)));
drop policy if exists dele_audio_insert on storage.objects;
create policy dele_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and private.is_teacher());
drop policy if exists dele_audio_update on storage.objects;
create policy dele_audio_update on storage.objects for update to authenticated
  using (bucket_id = 'audio' and private.is_teacher())
  with check (bucket_id = 'audio' and private.is_teacher());
drop policy if exists dele_rec_insert on storage.objects;
create policy dele_rec_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings' and private.can_record(name));
drop policy if exists dele_rec_read on storage.objects;
create policy dele_rec_read on storage.objects for select to authenticated
  using (bucket_id = 'recordings' and private.is_teacher());

-- ---------- права ----------

create or replace function public.ping() returns text language sql stable set search_path = '' as $$ select 'ok' $$;

revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_teacher(), private.can_hear(text), private.can_record(text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'my_home()', 'start_attempt(text,text)', 'start_section(uuid,text)', 'save_answers(uuid,text,jsonb)',
    'finish_section(uuid,text,jsonb)', 'register_play(uuid,text,text)', 'get_result(uuid)', 'my_words(uuid)',
    't_attempts()', 't_attempt(uuid)', 't_save_grade(uuid,jsonb,jsonb,text,text)', 't_publish(uuid[],boolean)',
    't_reset_section(uuid,text)', 't_close_attempt(uuid)', 't_tests()', 't_save_test(text,text,jsonb)',
    't_set_open(text,boolean)', 't_save_material(text,text,text,jsonb,jsonb)', 't_create_test(text,jsonb)',
    't_hide_test(text,boolean)', 't_students()', 't_assign(text,uuid[],boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
