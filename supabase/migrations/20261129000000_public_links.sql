-- Публичные ссылки на итог недели и удаление организации.
--
-- Публичная ссылка хранит не доступ к базе, а готовый снимок таблицы, который опубликовало
-- руководство: по ссылке нельзя увидеть ничего, кроме этой таблицы (ни настроек, ни тарифов,
-- ни других недель). Ссылку можно обновить (для текущей недели) или отозвать.

create table public.public_links (
  token text primary key default replace(gen_random_uuid()::text, '-', ''),
  org_id uuid not null references public.organizations (id) on delete cascade,
  week_start date not null,
  payload jsonb not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (org_id, week_start)
);

alter table public.public_links enable row level security;
create policy public_links_read on public.public_links for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));
grant select on public.public_links to authenticated;

/** Опубликовать (или обновить) итог недели. Возвращает токен ссылки. */
create function public.publish_week(p_org uuid, p_start date, p_payload jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_manager(p_org) then raise exception 'Публиковать итог может только руководство'; end if;
  insert into public_links (org_id, week_start, payload, created_by)
  values (p_org, p_start, p_payload, auth.uid())
  on conflict (org_id, week_start) do update
    set payload = excluded.payload, updated_at = now(), revoked_at = null
  returning token into t;
  perform public.log_event(p_org, 'link.publish', jsonb_build_object('start', p_start));
  return t;
end $$;

create function public.revoke_public_link(p_org uuid, p_start date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager(p_org) then raise exception 'Нет прав'; end if;
  update public_links set revoked_at = now() where org_id = p_org and week_start = p_start;
  perform public.log_event(p_org, 'link.revoke', jsonb_build_object('start', p_start));
end $$;

/** Открыть итог по ссылке — доступно без входа. Отозванная ссылка ничего не возвращает. */
create function public.get_public_week(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('payload', l.payload, 'updatedAt', l.updated_at, 'weekStart', l.week_start)
  from public_links l
  where l.token = p_token and l.revoked_at is null
$$;

/** Удалить организацию со всеми данными — только суперадмин и только с точным названием. */
create function public.delete_organization(p_org uuid, p_confirm_name text)
returns void language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if not public.is_superadmin() then raise exception 'Удалять организации может только суперадмин'; end if;
  select name into n from organizations where id = p_org;
  if n is null then raise exception 'Организация не найдена'; end if;
  if n <> p_confirm_name then raise exception 'Название не совпадает'; end if;
  delete from organizations where id = p_org;
  perform public.log_event(null, 'org.delete', jsonb_build_object('id', p_org, 'name', n));
end $$;

grant execute on function public.publish_week(uuid, date, jsonb) to authenticated;
grant execute on function public.revoke_public_link(uuid, date) to authenticated;
grant execute on function public.get_public_week(text) to anon, authenticated;
grant execute on function public.delete_organization(uuid, text) to authenticated;
