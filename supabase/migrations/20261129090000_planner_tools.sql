alter table public.life_daily
  add column repeat_days smallint[] not null default '{}'
    check (repeat_days <@ array[0,1,2,3,4,5,6]::smallint[]),
  add column repeat_zone text not null default 'Asia/Tehran',
  add column previous_id uuid,
  add unique (user_id, previous_id);

create function public.life_next_activity() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare next_day date;
begin
  if new.deleted_at is not null or not new.completed or cardinality(new.repeat_days)=0
     or current_setting('life.restoring',true)='yes' then return new; end if;
  if tg_op='UPDATE' and old.completed then return new; end if;
  select new.plan_date + i into next_day from generate_series(1,7) i
    where extract(dow from new.plan_date+i)::int=any(new.repeat_days) order by i limit 1;
  insert into public.life_daily(user_id,plan_date,plan_type,section,content,handwriting,
    recognized_text,category_id,note_id,completed,sort_order,reminder_time,reminder_at,
    repeat_days,repeat_zone,previous_id)
  values(new.user_id,next_day,new.plan_type,new.section,new.content,new.handwriting,
    new.recognized_text,new.category_id,new.note_id,false,new.sort_order,new.reminder_time,
    (next_day+new.reminder_time) at time zone new.repeat_zone,new.repeat_days,new.repeat_zone,new.id)
  on conflict (user_id,previous_id) do nothing;
  return new;
end $$;
create trigger life_repeat_completion after insert or update of completed on public.life_daily
for each row execute function public.life_next_activity();

create function public.life_backup_snapshot() returns jsonb
language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object(
   'life_categories', (select coalesce(jsonb_agg(c),'[]') from public.life_categories c where user_id=auth.uid()),
   'life_goals', (select coalesce(jsonb_agg(g),'[]') from public.life_goals g where user_id=auth.uid()),
   'life_daily', (select coalesce(jsonb_agg(d),'[]') from public.life_daily d where user_id=auth.uid()),
   'life_daily_folders', (select coalesce(jsonb_agg(f),'[]') from public.life_daily_folders f where user_id=auth.uid()),
   'life_links', (select coalesce(jsonb_agg(l),'[]') from public.life_links l where user_id=auth.uid()))
$$;

create function public.life_restore_copy(payload jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare tbl text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  perform set_config('life.restoring','yes',true);
  foreach tbl in array array['life_categories','life_goals','life_daily','life_daily_folders','life_links'] loop
    if jsonb_typeof(payload->tbl) is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(payload->tbl) r
      where (r->>'user_id')::uuid is distinct from auth.uid()
    ) then raise exception 'Invalid archive owner or table'; end if;
    execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',tbl,tbl)
      using payload->tbl;
  end loop;
end $$;
revoke all on function public.life_backup_snapshot(), public.life_restore_copy(jsonb), public.life_next_activity() from public, anon;
grant execute on function public.life_backup_snapshot(), public.life_restore_copy(jsonb) to authenticated;
