-- ═══════════════════════════════════════════════════════════════
-- Payout — схема базы, права доступа (RLS) и серверные функции.
--
-- Принципы:
--   • организации изолированы на уровне базы: строку видит только тот, кому она положена;
--   • начальник отдела не получает денег вообще: суммы и выплаты лежат в отдельной таблице,
--     к которой у него нет доступа, а настройки ему отдаются без денежных параметров;
--   • всё, что меняет роли, закрывает недели и создаёт организации, — только через функции
--     с проверкой прав; прямой записи в эти таблицы нет;
--   • каждое изменение пишется в журнал триггером — подделать журнал из клиента нельзя.
--
-- Роли: платформа — superadmin > admin; организация — leader > deputy > head.
-- Управлять можно только ролями ниже своей.
-- ═══════════════════════════════════════════════════════════════

-- ─────────────── Типы ───────────────

create type public.platform_role as enum ('superadmin', 'admin');
create type public.org_role as enum ('leader', 'deputy', 'head');

-- ─────────────── Профили ───────────────

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null default '',
  avatar_url text,
  discord_id text,
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, avatar_url, discord_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name',
             new.raw_user_meta_data ->> 'user_name', ''),
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'provider_id'
  )
  on conflict (id) do update
    set username = excluded.username, avatar_url = excluded.avatar_url, discord_id = excluded.discord_id;
  return new;
end $$;

create trigger on_auth_user_created after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────── Платформа ───────────────

create table public.platform_roles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role public.platform_role not null,
  granted_by uuid references public.profiles (id),
  granted_at timestamptz not null default now()
);

-- ─────────────── Организации ───────────────

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short text not null,
  config jsonb not null,
  current_start date not null,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id)
);

create table public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.org_role not null,
  dept_ids text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.memberships (user_id);

create table public.invites (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  org_id uuid not null references public.organizations (id) on delete cascade,
  role public.org_role not null,
  dept_ids text[] not null default '{}',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references public.profiles (id),
  used_at timestamptz
);

-- ─────────────── Данные недели ───────────────

create table public.employees (
  org_id uuid not null references public.organizations (id) on delete cascade,
  id text not null,
  name text not null,
  passport text not null default '',
  dept_id text not null,
  position_id text not null,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (org_id, id)
);

-- Ввод (видят и меняют начальники своих отделов): количества действий и % вклада.
create table public.entry_inputs (
  org_id uuid not null,
  employee_id text not null,
  counts jsonb not null default '{}',
  share numeric,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id) references public.employees (org_id, id) on delete cascade
);

-- Деньги (только лидер, заместители и админы): ручные суммы, корректировки, выплата.
create table public.entry_payouts (
  org_id uuid not null,
  employee_id text not null,
  manual numeric,
  adjustments jsonb not null default '[]',
  method_id text,
  paid boolean not null default false,
  paid_at timestamptz,
  paid_amount numeric,
  note text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id) references public.employees (org_id, id) on delete cascade
);

create table public.closed_weeks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  start date not null,
  closed_at timestamptz not null default now(),
  closed_by uuid references public.profiles (id),
  config jsonb not null,
  members jsonb not null,
  entries jsonb not null
);
create index on public.closed_weeks (org_id, start);

create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id) on delete cascade,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  action text not null,
  details jsonb
);
create index on public.audit_log (org_id, at desc);

-- Пинг от паузы бесплатного тарифа: читается анонимно, ничего не раскрывает.
create table public.heartbeat (id int primary key, note text not null);
insert into public.heartbeat values (1, 'ok');

-- ─────────────── Проверки прав ───────────────

create function public.is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_roles where user_id = auth.uid() and role = 'superadmin')
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_roles where user_id = auth.uid())
$$;

create function public.my_role(org uuid) returns public.org_role
language sql stable security definer set search_path = public as $$
  select role from memberships where org_id = org and user_id = auth.uid()
$$;

create function public.is_manager(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(org) in ('leader', 'deputy'), false)
$$;

/** Лидер ли я. coalesce обязателен: для постороннего my_role() = NULL, а «not NULL» в if — не true. */
create function public.is_leader(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(org) = 'leader', false)
$$;

create function public.my_depts(org uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select dept_ids from memberships where org_id = org and user_id = auth.uid() and role = 'head'), '{}')
$$;

/** Ранг для правила «управлять можно только ролями ниже своей». */
create function public.actor_rank(org uuid) returns int
language sql stable security definer set search_path = public as $$
  select case
    when public.is_admin() then 4
    when public.my_role(org) = 'leader' then 3
    when public.my_role(org) = 'deputy' then 2
    when public.my_role(org) = 'head' then 1
    else 0 end
$$;

create function public.role_rank(r public.org_role) returns int
language sql immutable as $$
  select case r when 'leader' then 3 when 'deputy' then 2 else 1 end
$$;

/** Настройки без денег — для начальников отделов. */
create function public.sanitize_config(c jsonb) returns jsonb
language sql immutable as $$
  select c
    || jsonb_build_object(
      'rules', jsonb_build_object(
        'currency', c -> 'rules' -> 'currency',
        'pointPrice', 0, 'weeklyCap', null, 'budget', 0,
        'rounding', c -> 'rules' -> 'rounding', 'remainder', c -> 'rules' -> 'remainder',
        'defaultMethodId', ''),
      'methods', '[]'::jsonb,
      'departments', coalesce((select jsonb_agg(d - 'pointPrice' - 'weight') from jsonb_array_elements(c -> 'departments') d), '[]'::jsonb),
      'positions', coalesce((select jsonb_agg(p - 'fixedRate' - 'cap' - 'multiplier') from jsonb_array_elements(c -> 'positions') p), '[]'::jsonb)
    )
$$;

create function public.log_event(org uuid, act text, det jsonb) returns void
language sql security definer set search_path = public as $$
  insert into audit_log (org_id, action, details) values (org, act, det)
$$;

-- ─────────────── RLS ───────────────

alter table public.profiles enable row level security;
alter table public.platform_roles enable row level security;
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.invites enable row level security;
alter table public.employees enable row level security;
alter table public.entry_inputs enable row level security;
alter table public.entry_payouts enable row level security;
alter table public.closed_weeks enable row level security;
alter table public.audit_log enable row level security;
alter table public.heartbeat enable row level security;

-- Профили: себя, админов — всех, остальным — тех, с кем есть общая организация.
create policy profiles_read on public.profiles for select to authenticated using (
  id = auth.uid() or public.is_admin()
  or exists (
    select 1 from memberships a join memberships b on a.org_id = b.org_id
    where a.user_id = auth.uid() and b.user_id = profiles.id
  )
);

create policy platform_roles_read on public.platform_roles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Организации напрямую читают только админы и руководство (полные настройки с деньгами).
-- Начальники получают организацию через my_orgs() с очищенными настройками.
create policy orgs_read on public.organizations for select to authenticated
  using (public.is_admin() or public.is_manager(id));

create policy memberships_read on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_admin() or public.is_manager(org_id));

create policy invites_read on public.invites for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));

-- Сотрудники: руководство и админы — все; начальник — только своих отделов. Пишет руководство.
create policy employees_read on public.employees for select to authenticated using (
  public.is_admin() or public.is_manager(org_id) or dept_id = any (public.my_depts(org_id))
);
create policy employees_write on public.employees for all to authenticated
  using (public.is_manager(org_id)) with check (public.is_manager(org_id));

-- Ввод: руководство — всё; начальник — строки сотрудников своих отделов.
create function public.can_input(org uuid, emp text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_manager(org) or exists (
    select 1 from employees e where e.org_id = org and e.id = emp and e.dept_id = any (public.my_depts(org))
  )
$$;
create policy inputs_read on public.entry_inputs for select to authenticated
  using (public.is_admin() or public.can_input(org_id, employee_id));
create policy inputs_write on public.entry_inputs for all to authenticated
  using (public.can_input(org_id, employee_id)) with check (public.can_input(org_id, employee_id));

-- Деньги: только руководство пишет, админы читают.
create policy payouts_read on public.entry_payouts for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));
create policy payouts_write on public.entry_payouts for all to authenticated
  using (public.is_manager(org_id)) with check (public.is_manager(org_id));

create policy weeks_read on public.closed_weeks for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));

create policy audit_read on public.audit_log for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));

create policy heartbeat_read on public.heartbeat for select to anon, authenticated using (true);

-- ─────────────── Журнал (триггеры) ───────────────

create function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  org uuid := coalesce((to_jsonb(new) ->> 'org_id')::uuid, (to_jsonb(old) ->> 'org_id')::uuid);
begin
  insert into audit_log (org_id, action, details)
  values (org, tg_table_name || '.' || lower(tg_op),
          jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)));
  return coalesce(new, old);
end $$;

create trigger audit_employees after insert or update or delete on public.employees
  for each row execute function public.audit_trigger();
create trigger audit_inputs after insert or update or delete on public.entry_inputs
  for each row execute function public.audit_trigger();
create trigger audit_payouts after insert or update or delete on public.entry_payouts
  for each row execute function public.audit_trigger();
create trigger audit_memberships after insert or update or delete on public.memberships
  for each row execute function public.audit_trigger();

-- ─────────────── Функции ───────────────

/** Мои организации; начальникам — настройки без денег. */
create function public.my_orgs()
returns table (id uuid, name text, short text, role text, dept_ids text[], config jsonb, current_start date)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.short,
         coalesce(m.role::text, 'admin'),
         coalesce(m.dept_ids, '{}'),
         case when m.role = 'head' then public.sanitize_config(o.config) else o.config end,
         o.current_start
  from organizations o
  left join memberships m on m.org_id = o.id and m.user_id = auth.uid()
  where m.user_id is not null or public.is_admin()
  order by o.name
$$;

/** Создать организацию — только суперадмин. */
create function public.create_organization(p_name text, p_short text, p_config jsonb, p_start date)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if not public.is_superadmin() then raise exception 'Только суперадмин создаёт организации'; end if;
  insert into organizations (name, short, config, current_start, created_by)
  values (p_name, p_short, p_config, p_start, auth.uid()) returning id into new_id;
  perform public.log_event(new_id, 'org.create', jsonb_build_object('name', p_name));
  return new_id;
end $$;

/** Настройки и название — лидер или суперадмин. */
create function public.update_org(p_org uuid, p_name text, p_short text, p_config jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_leader(p_org) or public.is_superadmin()) then
    raise exception 'Настройки меняет только лидер';
  end if;
  update organizations set name = p_name, short = p_short, config = p_config where id = p_org;
  perform public.log_event(p_org, 'org.config', jsonb_build_object('name', p_name));
end $$;

create function public.set_week_start(p_org uuid, p_start date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager(p_org) then raise exception 'Нет прав'; end if;
  update organizations set current_start = p_start where id = p_org;
  perform public.log_event(p_org, 'week.start', jsonb_build_object('start', p_start));
end $$;

/** Закрыть неделю: снимок настроек, состава и записей; новая неделя с теми же способами выплаты. */
create function public.close_week(p_org uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o organizations;
  week_id uuid;
begin
  if not public.is_manager(p_org) then raise exception 'Закрывать неделю может только руководство'; end if;
  select * into o from organizations where id = p_org for update;

  insert into closed_weeks (org_id, start, closed_by, config, members, entries)
  select p_org, o.current_start, auth.uid(), o.config,
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.name, 'passport', e.passport, 'deptId', e.dept_id,
        'positionId', e.position_id, 'active', e.active))
      from employees e
      where e.org_id = p_org and (e.active
        or exists (select 1 from entry_inputs i where i.org_id = p_org and i.employee_id = e.id)
        or exists (select 1 from entry_payouts p where p.org_id = p_org and p.employee_id = e.id))), '[]'),
    coalesce((select jsonb_object_agg(x.employee_id, x.entry) from (
      select coalesce(i.employee_id, p.employee_id) as employee_id,
        jsonb_strip_nulls(jsonb_build_object(
          'counts', coalesce(i.counts, '{}'), 'share', i.share, 'manual', p.manual,
          'adjustments', coalesce(p.adjustments, '[]'), 'methodId', p.method_id,
          'paid', coalesce(p.paid, false), 'paidAt', p.paid_at, 'paidAmount', p.paid_amount, 'note', p.note)) as entry
      from entry_inputs i
      full join entry_payouts p on p.org_id = i.org_id and p.employee_id = i.employee_id
      where coalesce(i.org_id, p.org_id) = p_org) x), '{}')
  returning id into week_id;

  delete from entry_inputs where org_id = p_org;
  update entry_payouts
    set manual = null, adjustments = '[]', paid = false, paid_at = null, paid_amount = null, note = null
    where org_id = p_org;
  update organizations set current_start = current_start + 7 where id = p_org;
  perform public.log_event(p_org, 'week.close', jsonb_build_object('start', o.current_start, 'week_id', week_id));
  return week_id;
end $$;

/** Открыть последнюю закрытую неделю заново. */
create function public.reopen_last_week(p_org uuid)
returns void language plpgsql security definer set search_path = public as $$
declare w closed_weeks;
begin
  if not public.is_manager(p_org) then raise exception 'Нет прав'; end if;
  select * into w from closed_weeks where org_id = p_org order by start desc, closed_at desc limit 1;
  if w.id is null then raise exception 'Архив пуст'; end if;

  delete from entry_inputs where org_id = p_org;
  delete from entry_payouts where org_id = p_org;
  insert into entry_inputs (org_id, employee_id, counts, share)
    select p_org, k, coalesce(v -> 'counts', '{}'), (v ->> 'share')::numeric
    from jsonb_each(w.entries) as e(k, v)
    where exists (select 1 from employees where org_id = p_org and id = k);
  insert into entry_payouts (org_id, employee_id, manual, adjustments, method_id, paid, paid_at, paid_amount, note)
    select p_org, k, (v ->> 'manual')::numeric, coalesce(v -> 'adjustments', '[]'), v ->> 'methodId',
           coalesce((v ->> 'paid')::boolean, false), (v ->> 'paidAt')::timestamptz, (v ->> 'paidAmount')::numeric, v ->> 'note'
    from jsonb_each(w.entries) as e(k, v)
    where exists (select 1 from employees where org_id = p_org and id = k);
  update organizations set current_start = w.start where id = p_org;
  delete from closed_weeks where id = w.id;
  perform public.log_event(p_org, 'week.reopen', jsonb_build_object('start', w.start));
end $$;

/** Приглашение. Пригласить можно только на роль ниже своей (лидера — только админ). */
create function public.create_invite(p_org uuid, p_role public.org_role, p_depts text[] default '{}')
returns text language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if public.role_rank(p_role) >= public.actor_rank(p_org) then
    raise exception 'Нельзя пригласить на роль не ниже своей';
  end if;
  insert into invites (org_id, role, dept_ids, created_by) values (p_org, p_role, coalesce(p_depts, '{}'), auth.uid())
  returning token into t;
  perform public.log_event(p_org, 'invite.create', jsonb_build_object('role', p_role));
  return t;
end $$;

/** Принять приглашение (одноразовое, 7 дней). */
create function public.accept_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare i invites; cur public.org_role;
begin
  if auth.uid() is null then raise exception 'Нужно войти'; end if;
  select * into i from invites where token = p_token for update;
  if i.token is null or i.used_at is not null or i.expires_at < now() then
    raise exception 'Приглашение недействительно или уже использовано';
  end if;
  cur := public.my_role(i.org_id);
  if cur is not null and public.role_rank(cur) > public.role_rank(i.role) then
    raise exception 'У вас уже более высокая роль в этой организации';
  end if;
  if i.role = 'leader' then
    update memberships set role = 'deputy' where org_id = i.org_id and role = 'leader' and user_id <> auth.uid();
  end if;
  insert into memberships (org_id, user_id, role, dept_ids) values (i.org_id, auth.uid(), i.role, i.dept_ids)
    on conflict (org_id, user_id) do update set role = excluded.role, dept_ids = excluded.dept_ids;
  update invites set used_by = auth.uid(), used_at = now() where token = p_token;
  return i.org_id;
end $$;

/** Сменить роль / отделы участника. Только для ролей ниже своей; лидера назначают админы или передаёт сам лидер. */
create function public.set_member_role(p_org uuid, p_user uuid, p_role public.org_role, p_depts text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare cur public.org_role; actor int := public.actor_rank(p_org);
begin
  cur := (select role from memberships where org_id = p_org and user_id = p_user);
  if cur is null then raise exception 'Участник не найден'; end if;
  if p_role = 'leader' then
    -- админ назначает, лидер передаёт свою роль (сам становится заместителем)
    if not (public.is_admin() or public.is_leader(p_org)) then raise exception 'Нет прав'; end if;
    update memberships set role = 'deputy', dept_ids = '{}' where org_id = p_org and role = 'leader' and user_id <> p_user;
  elsif public.role_rank(cur) >= actor or public.role_rank(p_role) >= actor then
    raise exception 'Можно управлять только ролями ниже своей';
  end if;
  update memberships set role = p_role, dept_ids = case when p_role = 'head' then coalesce(p_depts, '{}') else '{}' end
    where org_id = p_org and user_id = p_user;
end $$;

create function public.remove_member(p_org uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare cur public.org_role;
begin
  cur := (select role from memberships where org_id = p_org and user_id = p_user);
  if cur is null then return; end if;
  if p_user = auth.uid() and cur = 'leader' then raise exception 'Лидер не может снять сам себя — передайте роль'; end if;
  if public.role_rank(cur) >= public.actor_rank(p_org) and p_user <> auth.uid() then
    raise exception 'Можно снимать только роли ниже своей';
  end if;
  delete from memberships where org_id = p_org and user_id = p_user;
end $$;

/** Платформенные роли — только суперадмин; последнего суперадмина снять нельзя. */
create function public.set_platform_role(p_user uuid, p_role public.platform_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_superadmin() then raise exception 'Только суперадмин'; end if;
  if p_role is null then
    if (select role from platform_roles where user_id = p_user) = 'superadmin'
       and (select count(*) from platform_roles where role = 'superadmin') <= 1 then
      raise exception 'Нельзя снять последнего суперадмина';
    end if;
    delete from platform_roles where user_id = p_user;
  else
    if p_role = 'admin' and (select role from platform_roles where user_id = p_user) = 'superadmin'
       and (select count(*) from platform_roles where role = 'superadmin') <= 1 then
      raise exception 'Нельзя понизить последнего суперадмина';
    end if;
    insert into platform_roles (user_id, role, granted_by) values (p_user, p_role, auth.uid())
      on conflict (user_id) do update set role = excluded.role, granted_by = excluded.granted_by, granted_at = now();
  end if;
  perform public.log_event(null, 'platform.role', jsonb_build_object('user', p_user, 'role', p_role));
end $$;

/** Поиск пользователя по нику — для админ-панели. */
create function public.find_profiles(q text)
returns setof public.profiles language sql stable security definer set search_path = public as $$
  select * from profiles where public.is_admin() and username ilike '%' || q || '%' order by username limit 20
$$;

-- ─────────────── Доступ ролям Supabase ───────────────

grant usage on schema public to anon, authenticated;
grant select on public.heartbeat to anon, authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.employees, public.entry_inputs, public.entry_payouts to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.log_event(uuid, text, jsonb) from authenticated, anon, public;
revoke execute on function public.handle_new_user() from authenticated, anon, public;
revoke execute on function public.audit_trigger() from authenticated, anon, public;

-- Обновления в реальном времени (в Supabase публикация уже есть)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.employees, public.entry_inputs, public.entry_payouts, public.organizations,
      public.memberships, public.closed_weeks;
  end if;
end $$;
