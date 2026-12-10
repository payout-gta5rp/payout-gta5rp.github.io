-- Проверка отчёта о премиях админами сервера.
-- Руководство отправляет отчёт недели на проверку; админ одобряет или возвращает с комментарием.
-- Если проверка прошла вне приложения (форум, Discord), руководство само отмечает «одобрено вне приложения».
-- Проверка ничего не блокирует: она только фиксирует, что и когда проверили.

create table public.payout_reviews (
  org_id uuid not null references public.organizations (id) on delete cascade,
  week_start date not null,
  status text not null check (status in ('submitted', 'approved', 'returned')),
  -- Что было отправлено: если суммы потом изменились, это видно
  total numeric not null default 0,
  members int not null default 0,
  submitted_at timestamptz,
  submitted_by uuid references public.profiles (id),
  decided_at timestamptz,
  decided_by uuid references public.profiles (id),
  -- Одобрено вне приложения: отметило руководство, а не админ
  external boolean not null default false,
  comment text,
  primary key (org_id, week_start)
);

alter table public.payout_reviews enable row level security;
create policy reviews_read on public.payout_reviews for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));
grant select on public.payout_reviews to authenticated;

create trigger audit_reviews after insert or update or delete on public.payout_reviews
  for each row execute function public.audit_trigger();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.payout_reviews;
  end if;
end $$;

/** Отправить отчёт недели на проверку (повторная отправка начинает проверку заново). */
create function public.submit_payout_report(p_org uuid, p_start date, p_total numeric, p_members int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager(p_org) then raise exception 'Отправляет на проверку руководство организации'; end if;
  insert into payout_reviews (org_id, week_start, status, total, members, submitted_at, submitted_by)
  values (p_org, p_start, 'submitted', p_total, p_members, now(), auth.uid())
  on conflict (org_id, week_start) do update
    set status = 'submitted', total = excluded.total, members = excluded.members,
        submitted_at = now(), submitted_by = auth.uid(),
        decided_at = null, decided_by = null, external = false, comment = null;
  perform public.log_event(p_org, 'premiums.submit', jsonb_build_object('start', p_start, 'total', p_total));
end $$;

/** Решение админа сервера: одобрить или вернуть (вернуть — только с комментарием). */
create function public.review_payout_report(p_org uuid, p_start date, p_approve boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Проверяют отчёты админы сервера'; end if;
  if not p_approve and coalesce(trim(p_comment), '') = '' then raise exception 'Напишите, что исправить'; end if;
  update payout_reviews
    set status = case when p_approve then 'approved' else 'returned' end,
        decided_at = now(), decided_by = auth.uid(), external = false,
        comment = nullif(trim(p_comment), '')
    where org_id = p_org and week_start = p_start;
  if not found then raise exception 'Отчёт не отправлен на проверку'; end if;
  perform public.log_event(p_org, case when p_approve then 'premiums.approve' else 'premiums.return' end,
                           jsonb_build_object('start', p_start, 'comment', p_comment));
end $$;

/** Проверка прошла вне приложения — руководство отмечает это само. */
create function public.mark_payout_approved(p_org uuid, p_start date, p_total numeric, p_members int, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager(p_org) then raise exception 'Отмечает руководство организации'; end if;
  insert into payout_reviews (org_id, week_start, status, total, members, submitted_at, submitted_by,
                              decided_at, decided_by, external, comment)
  values (p_org, p_start, 'approved', p_total, p_members, now(), auth.uid(), now(), auth.uid(), true, nullif(trim(p_note), ''))
  on conflict (org_id, week_start) do update
    set status = 'approved', total = excluded.total, members = excluded.members,
        decided_at = now(), decided_by = auth.uid(), external = true, comment = excluded.comment;
  perform public.log_event(p_org, 'premiums.approve_external', jsonb_build_object('start', p_start, 'note', p_note));
end $$;

grant execute on function public.submit_payout_report(uuid, date, numeric, int) to authenticated;
grant execute on function public.review_payout_report(uuid, date, boolean, text) to authenticated;
grant execute on function public.mark_payout_approved(uuid, date, numeric, int, text) to authenticated;
