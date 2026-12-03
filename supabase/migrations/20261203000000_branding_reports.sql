-- Оформление организации (эмблема и цветовая тема) и еженедельный отчёт губернатору.
--
-- Оформление хранится отдельно от config: config копируется в каждую закрытую неделю,
-- а эмблема там не нужна. Оформление видят все участники организации, меняет лидер.
--
-- Отчёт губернатору — документ недели: шапка, руководство, строки «что сделано» с
-- ссылками на доказательства, подпись. Видит лидер (и админы платформы), пишет лидер
-- (и суперадмин). Структура новой недели берётся из прошлого отчёта на клиенте.

alter table public.organizations add column branding jsonb not null default '{}';

-- my_orgs() теперь отдаёт и оформление (меняется тип результата — пересоздаём).
drop function public.my_orgs();
create function public.my_orgs()
returns table (id uuid, name text, short text, role text, dept_ids text[], config jsonb, current_start date, branding jsonb)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.short,
         coalesce(m.role::text, 'admin'),
         coalesce(m.dept_ids, '{}'),
         case when m.role = 'head' then public.sanitize_config(o.config) else o.config end,
         o.current_start,
         o.branding
  from organizations o
  left join memberships m on m.org_id = o.id and m.user_id = auth.uid()
  where m.user_id is not null or public.is_admin()
  order by o.name
$$;
grant execute on function public.my_orgs() to authenticated;

/** Эмблема и тема — лидер или суперадмин. Эмблема — уже ужатая картинка (data URL). */
create function public.update_branding(p_org uuid, p_branding jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_leader(p_org) or public.is_superadmin()) then
    raise exception 'Оформление меняет только лидер';
  end if;
  if length(p_branding::text) > 300000 then raise exception 'Эмблема слишком большая'; end if;
  if coalesce(p_branding ->> 'emblem', '') <> '' and p_branding ->> 'emblem' not like 'data:image/%' then
    raise exception 'Эмблема должна быть картинкой';
  end if;
  update organizations set branding = p_branding where id = p_org;
  perform public.log_event(p_org, 'org.branding', jsonb_build_object('theme', p_branding ->> 'theme'));
end $$;
grant execute on function public.update_branding(uuid, jsonb) to authenticated;

-- ─────────────── Отчёт губернатору ───────────────

create table public.week_reports (
  org_id uuid not null references public.organizations (id) on delete cascade,
  week_start date not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles (id),
  primary key (org_id, week_start)
);

create function public.can_report(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_leader(org) or public.is_superadmin()
$$;

alter table public.week_reports enable row level security;
create policy reports_read on public.week_reports for select to authenticated
  using (public.is_admin() or public.is_leader(org_id));
create policy reports_write on public.week_reports for all to authenticated
  using (public.can_report(org_id)) with check (public.can_report(org_id));
grant select, insert, update, delete on public.week_reports to authenticated;

create trigger audit_reports after insert or update or delete on public.week_reports
  for each row execute function public.audit_trigger();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.week_reports;
  end if;
end $$;

-- ─────────────── Публичные ссылки: итог недели и отчёт ───────────────

alter table public.public_links add column kind text not null default 'week' check (kind in ('week', 'report'));
alter table public.public_links drop constraint public_links_org_id_week_start_key;
alter table public.public_links add constraint public_links_org_week_kind unique (org_id, week_start, kind);

-- Ссылки на отчёт видит только тот, кто видит отчёт.
drop policy public_links_read on public.public_links;
create policy public_links_read on public.public_links for select to authenticated
  using (public.is_admin() or (kind = 'week' and public.is_manager(org_id)) or (kind = 'report' and public.is_leader(org_id)));

drop function public.publish_week(uuid, date, jsonb);
drop function public.revoke_public_link(uuid, date);

/** Право публиковать: итог — руководство, отчёт — лидер (и суперадмин). */
create function public.can_publish(org uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select case k when 'report' then public.can_report(org) else public.is_manager(org) end
$$;

/** Опубликовать (или обновить) итог недели или отчёт. Возвращает токен ссылки. */
create function public.publish_week(p_org uuid, p_start date, p_payload jsonb, p_kind text default 'week')
returns text language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.can_publish(p_org, p_kind) then raise exception 'Нет прав на публикацию'; end if;
  insert into public_links (org_id, week_start, kind, payload, created_by)
  values (p_org, p_start, p_kind, p_payload, auth.uid())
  on conflict (org_id, week_start, kind) do update
    set payload = excluded.payload, updated_at = now(), revoked_at = null
  returning token into t;
  perform public.log_event(p_org, 'link.publish', jsonb_build_object('start', p_start, 'kind', p_kind));
  return t;
end $$;

create function public.revoke_public_link(p_org uuid, p_start date, p_kind text default 'week')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_publish(p_org, p_kind) then raise exception 'Нет прав'; end if;
  update public_links set revoked_at = now() where org_id = p_org and week_start = p_start and kind = p_kind;
  perform public.log_event(p_org, 'link.revoke', jsonb_build_object('start', p_start, 'kind', p_kind));
end $$;

/** Открыть по ссылке без входа: снимок + вид + текущее оформление организации. */
create or replace function public.get_public_week(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('payload', l.payload, 'updatedAt', l.updated_at, 'weekStart', l.week_start,
                            'kind', l.kind, 'branding', o.branding)
  from public_links l join organizations o on o.id = l.org_id
  where l.token = p_token and l.revoked_at is null
$$;

grant execute on function public.publish_week(uuid, date, jsonb, text) to authenticated;
grant execute on function public.revoke_public_link(uuid, date, text) to authenticated;
