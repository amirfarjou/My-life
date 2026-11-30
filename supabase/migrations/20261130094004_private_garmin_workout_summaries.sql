create table public.life_garmin_workouts (
  user_id uuid not null default auth.uid(),
  category_id uuid not null,
  activity_id text not null,
  workout_day date not null,
  summary jsonb not null check(jsonb_typeof(summary)='object'),
  primary key(category_id,activity_id),
  foreign key(category_id,user_id) references public.life_categories(id,user_id)
);
create index life_garmin_days on public.life_garmin_workouts(user_id,category_id,workout_day desc);
alter table public.life_garmin_workouts enable row level security;
revoke all on public.life_garmin_workouts from public,anon,authenticated;
grant select,insert,update on public.life_garmin_workouts to authenticated;
create policy own_garmin_workouts on public.life_garmin_workouts to authenticated
using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create function public.life_garmin_key(owner_id uuid, operation text, value text default null)
returns text language plpgsql security definer set search_path='' as $$
declare key_name text:='my-life-garmin:'||owner_id; stored uuid;
begin
  if owner_id is null then raise exception 'Missing owner'; end if;
  perform pg_advisory_xact_lock(hashtextextended(key_name,0));
  select id into stored from vault.secrets where name=key_name;
  case operation
    when 'read' then return (select decrypted_secret from vault.decrypted_secrets where id=stored);
    when 'remove' then delete from vault.secrets where id=stored;
    when 'write' then
      if value is null or length(value) not between 1 and 4096 then raise exception 'Invalid key'; end if;
      if stored is null then perform vault.create_secret(value,key_name);
      else perform vault.update_secret(stored,value); end if;
    else raise exception 'Invalid operation';
  end case;
  return null;
end $$;
revoke all on function public.life_garmin_key(uuid,text,text) from public,anon,authenticated;
grant execute on function public.life_garmin_key(uuid,text,text) to service_role;

CREATE OR REPLACE FUNCTION public.life_backup_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object(
   'life_garmin_workouts', (select coalesce(jsonb_agg(w),'[]') from public.life_garmin_workouts w where user_id=auth.uid()),
   'life_categories', (select coalesce(jsonb_agg(c),'[]') from public.life_categories c where user_id=auth.uid()),
   'life_goals', (select coalesce(jsonb_agg(g),'[]') from public.life_goals g where user_id=auth.uid()),
   'life_daily', (select coalesce(jsonb_agg(d),'[]') from public.life_daily d where user_id=auth.uid()),
   'life_daily_folders', (select coalesce(jsonb_agg(f),'[]') from public.life_daily_folders f where user_id=auth.uid()),
   'life_leitner_cards', (select coalesce(jsonb_agg(l),'[]') from public.life_leitner_cards l where user_id=auth.uid()),
   'life_links', (select coalesce(jsonb_agg(l),'[]') from public.life_links l where user_id=auth.uid()))
$function$
;
CREATE OR REPLACE FUNCTION public.life_restore_copy(payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare tbl text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  perform set_config('life.restoring','yes',true);
  if not payload ? 'life_leitner_cards' then payload:=payload||jsonb_build_object('life_leitner_cards','[]'::jsonb); end if;
  if not payload ? 'life_garmin_workouts' then payload:=payload||jsonb_build_object('life_garmin_workouts','[]'::jsonb); end if;
  foreach tbl in array array['life_categories','life_goals','life_daily','life_daily_folders','life_links','life_leitner_cards','life_garmin_workouts'] loop
    if jsonb_typeof(payload->tbl) is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(payload->tbl) r
      where (r->>'user_id')::uuid is distinct from auth.uid()
    ) then raise exception 'Invalid archive owner or table'; end if;
    execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',tbl,tbl)
      using payload->tbl;
  end loop;
end $function$
;
