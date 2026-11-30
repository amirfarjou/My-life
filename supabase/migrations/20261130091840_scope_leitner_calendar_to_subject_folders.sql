grant select(parent_id) on public.life_categories to service_role;
create or replace function public.life_leitner_calendar_dates(secret uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 with recursive folder as (
   select c.id,c.name,c.parent_id,c.user_id
   from public.life_leitner_calendars k join public.life_categories c
   on c.id=k.category_id and c.user_id=k.user_id
   where k.token=secret and c.parent_id is not null and c.deleted_at is null
 ), ancestors as (
   select * from folder
   union
   select c.id,c.name,c.parent_id,c.user_id from ancestors a join public.life_categories c
   on c.id=a.parent_id and c.user_id=a.user_id and c.deleted_at is null
 )
 select jsonb_build_object('name',f.name,'days',coalesce((
   select jsonb_agg(d order by d) from (
     select distinct greatest(l.due_on,(now() at time zone 'Asia/Tehran')::date) d
     from public.life_leitner_cards l where l.category_id=f.id and l.user_id=f.user_id and l.due_on is not null
   ) dates),'[]'::jsonb))
 from folder f where exists(select 1 from ancestors a where a.parent_id is null
 and regexp_replace(btrim(a.name),'( \(بازیابی\))+$','') in ('هنر','ورزش','علم'))
$$;
