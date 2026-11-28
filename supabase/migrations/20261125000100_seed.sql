-- Массовая загрузка данных в организацию одной транзакцией:
-- мастер новой организации (сотрудники) и перенос данных из браузера (неделя + архив).
-- Может только суперадмин или лидер этой организации.

create function public.seed_organization(
  p_org uuid,
  p_employees jsonb,            -- [{id, name, passport, deptId, positionId, active}]
  p_entries jsonb default '{}', -- {employeeId: Entry} — текущая неделя
  p_weeks jsonb default '[]'    -- [{start, closedAt, config, members, entries}] — архив
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_superadmin() or public.is_leader(p_org)) then
    raise exception 'Загружать данные может только суперадмин или лидер';
  end if;

  insert into employees (org_id, id, name, passport, dept_id, position_id, active)
  select p_org, e ->> 'id', e ->> 'name', coalesce(e ->> 'passport', ''), e ->> 'deptId', e ->> 'positionId',
         coalesce((e ->> 'active')::boolean, true)
  from jsonb_array_elements(coalesce(p_employees, '[]')) e
  on conflict (org_id, id) do update set name = excluded.name, passport = excluded.passport,
    dept_id = excluded.dept_id, position_id = excluded.position_id, active = excluded.active;

  insert into entry_inputs (org_id, employee_id, counts, share)
  select p_org, k, coalesce(v -> 'counts', '{}'), (v ->> 'share')::numeric
  from jsonb_each(coalesce(p_entries, '{}')) as x(k, v)
  where exists (select 1 from employees where org_id = p_org and id = k)
    and (v -> 'counts' <> '{}'::jsonb or v ? 'share')
  on conflict (org_id, employee_id) do update set counts = excluded.counts, share = excluded.share;

  insert into entry_payouts (org_id, employee_id, manual, adjustments, method_id, paid, paid_at, paid_amount, note)
  select p_org, k, (v ->> 'manual')::numeric, coalesce(v -> 'adjustments', '[]'), v ->> 'methodId',
         coalesce((v ->> 'paid')::boolean, false), (v ->> 'paidAt')::timestamptz, (v ->> 'paidAmount')::numeric, v ->> 'note'
  from jsonb_each(coalesce(p_entries, '{}')) as x(k, v)
  where exists (select 1 from employees where org_id = p_org and id = k)
  on conflict (org_id, employee_id) do update set manual = excluded.manual, adjustments = excluded.adjustments,
    method_id = excluded.method_id, paid = excluded.paid, paid_at = excluded.paid_at,
    paid_amount = excluded.paid_amount, note = excluded.note;

  insert into closed_weeks (org_id, start, closed_at, closed_by, config, members, entries)
  select p_org, (w ->> 'start')::date, coalesce((w ->> 'closedAt')::timestamptz, now()), auth.uid(),
         w -> 'config', coalesce(w -> 'members', '[]'), coalesce(w -> 'entries', '{}')
  from jsonb_array_elements(coalesce(p_weeks, '[]')) w;

  perform public.log_event(p_org, 'org.seed', jsonb_build_object(
    'employees', jsonb_array_length(coalesce(p_employees, '[]')),
    'weeks', jsonb_array_length(coalesce(p_weeks, '[]'))));
end $$;

grant execute on function public.seed_organization(uuid, jsonb, jsonb, jsonb) to authenticated;
