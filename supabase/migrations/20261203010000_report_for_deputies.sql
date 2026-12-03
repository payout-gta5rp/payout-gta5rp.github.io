-- Отчёт губернатору делают и заместители: видит, пишет и публикует всё руководство
-- (лидер и заместители) и суперадмин; админы платформы только читают.

create or replace function public.can_report(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_manager(org) or public.is_superadmin()
$$;

drop policy reports_read on public.week_reports;
create policy reports_read on public.week_reports for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));

drop policy public_links_read on public.public_links;
create policy public_links_read on public.public_links for select to authenticated
  using (public.is_admin() or public.is_manager(org_id));
