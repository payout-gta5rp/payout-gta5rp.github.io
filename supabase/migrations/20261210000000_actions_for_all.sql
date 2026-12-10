-- Действия больше не привязаны к отделам: любое действие засчитывается любому отделу.
-- Снимаем ограничения в текущих настройках организаций. Снимки закрытых недель не трогаем,
-- чтобы их суммы не поменялись.

update public.organizations o
set config = jsonb_set(
  o.config,
  '{actions}',
  (select coalesce(jsonb_agg(a.value - 'deptIds' order by a.ordinality), '[]'::jsonb)
   from jsonb_array_elements(o.config -> 'actions') with ordinality as a(value, ordinality))
)
where jsonb_typeof(o.config -> 'actions') = 'array';
