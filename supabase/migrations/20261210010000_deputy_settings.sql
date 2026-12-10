-- Лидер может дать отдельному заместителю право менять настройки организации
-- (отделы, должности, действия, правила, выплаты). Оформление, передача лидерства и
-- управление заместителями остаются только у лидера.

alter table public.memberships add column can_settings boolean not null default false;

-- Право живёт только у заместителя: при любой смене роли оно сбрасывается.
create function public.memberships_settings_reset() returns trigger
language plpgsql as $$
begin
  if new.role <> 'deputy' or new.role is distinct from old.role then new.can_settings := false; end if;
  return new;
end $$;
create trigger memberships_settings_reset before update on public.memberships
  for each row execute function public.memberships_settings_reset();

/** Может ли текущий пользователь менять настройки организации. */
create function public.can_edit_settings(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_leader(org) or public.is_superadmin()
    or exists (select 1 from memberships where org_id = org and user_id = auth.uid() and role = 'deputy' and can_settings)
$$;

create or replace function public.update_org(p_org uuid, p_name text, p_short text, p_config jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_edit_settings(p_org) then
    raise exception 'Настройки меняет лидер или заместитель, которому он дал доступ';
  end if;
  update organizations set name = p_name, short = p_short, config = p_config where id = p_org;
  perform public.log_event(p_org, 'org.config', jsonb_build_object('name', p_name));
end $$;

/** Дать или забрать у заместителя доступ к настройкам — лидер (или суперадмин). */
create function public.set_settings_access(p_org uuid, p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_leader(p_org) or public.is_superadmin()) then
    raise exception 'Доступ к настройкам выдаёт только лидер';
  end if;
  update memberships set can_settings = p_on where org_id = p_org and user_id = p_user and role = 'deputy';
  if not found then raise exception 'Доступ к настройкам можно дать только заместителю'; end if;
  perform public.log_event(p_org, 'member.settings', jsonb_build_object('user', p_user, 'on', p_on));
end $$;
grant execute on function public.set_settings_access(uuid, uuid, boolean) to authenticated;

drop function public.my_orgs();
create function public.my_orgs()
returns table (id uuid, name text, short text, role text, dept_ids text[], config jsonb, current_start date, branding jsonb, can_settings boolean)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.short,
         coalesce(m.role::text, 'admin'),
         coalesce(m.dept_ids, '{}'),
         case when m.role = 'head' then public.sanitize_config(o.config) else o.config end,
         o.current_start,
         o.branding,
         public.can_edit_settings(o.id)
  from organizations o
  left join memberships m on m.org_id = o.id and m.user_id = auth.uid()
  where m.user_id is not null or public.is_admin()
  order by o.name
$$;
grant execute on function public.my_orgs() to authenticated;
