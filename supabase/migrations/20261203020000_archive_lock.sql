-- Архив под защитой: менять и уничтожать архивное могут только админы сервера и суперадмин.
--  • Отчёт губернатору руководство «сдаёт» — после этого лидер и заместители его только читают.
--    Вернуть в черновик, поправить или удалить сданный отчёт может только админ.
--  • Закрытую неделю открыть заново (а это удаляет её из архива) может только админ.

alter table public.week_reports
  add column submitted_at timestamptz,
  add column submitted_by uuid references public.profiles (id);

/** Отчёты пишут руководство и админы сервера. */
create or replace function public.can_report(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_manager(org) or public.is_admin()
$$;

-- Руководство — только черновики; сданные — только админы.
drop policy reports_write on public.week_reports;
create policy reports_insert on public.week_reports for insert to authenticated
  with check (public.is_admin() or (public.is_manager(org_id) and submitted_at is null));
create policy reports_update on public.week_reports for update to authenticated
  using (public.is_admin() or (public.is_manager(org_id) and submitted_at is null))
  with check (public.is_admin() or (public.is_manager(org_id) and submitted_at is null));
create policy reports_delete on public.week_reports for delete to authenticated
  using (public.is_admin() or (public.is_manager(org_id) and submitted_at is null));

/** Сдать отчёт: дальше лидер и заместители его не меняют. */
create function public.submit_report(p_org uuid, p_start date)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if not public.can_report(p_org) then raise exception 'Нет прав'; end if;
  update week_reports set submitted_at = now(), submitted_by = auth.uid()
    where org_id = p_org and week_start = p_start and submitted_at is null
    returning submitted_at into t;
  if t is null then raise exception 'Отчёт не найден или уже сдан'; end if;
  perform public.log_event(p_org, 'report.submit', jsonb_build_object('start', p_start));
  return t;
end $$;

/** Вернуть сданный отчёт в черновик — только админ сервера или суперадмин. */
create function public.return_report(p_org uuid, p_start date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Вернуть сданный отчёт может только админ'; end if;
  update week_reports set submitted_at = null, submitted_by = null where org_id = p_org and week_start = p_start;
  perform public.log_event(p_org, 'report.return', jsonb_build_object('start', p_start));
end $$;

grant execute on function public.submit_report(uuid, date) to authenticated;
grant execute on function public.return_report(uuid, date) to authenticated;

/** Публичная ссылка на сданный отчёт всегда показывает то, что сдано, — подменить снимок нельзя. */
create or replace function public.publish_week(p_org uuid, p_start date, p_payload jsonb, p_kind text default 'week')
returns text language plpgsql security definer set search_path = public as $$
declare
  t text;
  sealed jsonb;
begin
  if not public.can_publish(p_org, p_kind) then raise exception 'Нет прав на публикацию'; end if;
  if p_kind = 'report' then
    select data into sealed from week_reports where org_id = p_org and week_start = p_start and submitted_at is not null;
    if sealed is not null then p_payload := jsonb_set(p_payload, '{report}', sealed); end if;
  end if;
  insert into public_links (org_id, week_start, kind, payload, created_by)
  values (p_org, p_start, p_kind, p_payload, auth.uid())
  on conflict (org_id, week_start, kind) do update
    set payload = excluded.payload, updated_at = now(), revoked_at = null
  returning token into t;
  perform public.log_event(p_org, 'link.publish', jsonb_build_object('start', p_start, 'kind', p_kind));
  return t;
end $$;

/** Открыть последнюю закрытую неделю заново — только админ сервера или суперадмин. */
create or replace function public.reopen_last_week(p_org uuid)
returns void language plpgsql security definer set search_path = public as $$
declare w closed_weeks;
begin
  if not public.is_admin() then raise exception 'Открыть неделю из архива может только админ'; end if;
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
