create table public.life_leitner_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  category_id uuid not null,
  prompt text not null check(length(btrim(prompt)) between 1 and 4000),
  answer text not null default '' check(length(answer)<=8000),
  stage smallint not null default 1 check(stage between 1 and 5),
  due_on date default ((now() at time zone 'Asia/Tehran')::date + 1),
  archived_at timestamptz,
  revision integer not null default 0,
  check ((due_on is null) = (archived_at is not null)),
  foreign key(category_id,user_id) references public.life_categories(id,user_id)
);
create index life_leitner_due on public.life_leitner_cards(user_id,category_id,due_on);
create table public.life_leitner_calendars (
  category_id uuid primary key,
  user_id uuid not null default auth.uid(),
  token uuid not null unique default gen_random_uuid(),
  foreign key(category_id,user_id) references public.life_categories(id,user_id)
);
alter table public.life_leitner_cards enable row level security;
alter table public.life_leitner_calendars enable row level security;
create policy leitner_owner on public.life_leitner_cards to authenticated
using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy calendar_owner on public.life_leitner_calendars to authenticated
using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
revoke all on public.life_leitner_cards, public.life_leitner_calendars from public,anon,authenticated;
grant select,insert,update on public.life_leitner_cards to authenticated;
grant select,insert,delete on public.life_leitner_calendars to authenticated;

create function public.life_review_leitner(card uuid, expected integer, correct boolean)
returns public.life_leitner_cards language plpgsql security invoker set search_path='' as $$
declare result public.life_leitner_cards; today date := (now() at time zone 'Asia/Tehran')::date;
begin
  if correct is null then raise exception 'نتیجه مرور را انتخاب کنید'; end if;
  update public.life_leitner_cards set
    archived_at=case when correct and stage=5 then now() end,
    due_on=case when not correct then today+1 when stage<5 then today+(array[2,4,8,16])[stage] end,
    stage=case when correct then least(stage+1,5) else 1 end,
    revision=revision+1
  where id=card and user_id=auth.uid() and revision=expected and due_on<=today
  returning * into result;
  if not found then raise exception 'این کارت قبلاً مرور شده یا هنوز موعد آن نرسیده است'; end if;
  return result;
end $$;
revoke all on function public.life_review_leitner(uuid,integer,boolean) from public,anon;
grant execute on function public.life_review_leitner(uuid,integer,boolean) to authenticated;

-- Only the calendar function's server can use this lookup. No prompts or answers leave the app.
create function public.life_leitner_calendar_dates(secret uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('name',c.name,'days',coalesce((
   select jsonb_agg(d order by d) from (
     select distinct greatest(l.due_on,(now() at time zone 'Asia/Tehran')::date) d
     from public.life_leitner_cards l where l.category_id=k.category_id and l.user_id=k.user_id and l.due_on is not null
   ) dates),'[]'::jsonb))
 from public.life_leitner_calendars k join public.life_categories c on c.id=k.category_id and c.user_id=k.user_id
 where k.token=secret and c.deleted_at is null
$$;
revoke all on function public.life_leitner_calendar_dates(uuid) from public,anon,authenticated;
grant execute on function public.life_leitner_calendar_dates(uuid) to service_role;
grant select on public.life_leitner_cards,public.life_leitner_calendars to service_role;
create or replace function public.life_backup_snapshot() returns jsonb
language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object(
   'life_categories', (select coalesce(jsonb_agg(c),'[]') from public.life_categories c where user_id=auth.uid()),
   'life_goals', (select coalesce(jsonb_agg(g),'[]') from public.life_goals g where user_id=auth.uid()),
   'life_daily', (select coalesce(jsonb_agg(d),'[]') from public.life_daily d where user_id=auth.uid()),
   'life_daily_folders', (select coalesce(jsonb_agg(f),'[]') from public.life_daily_folders f where user_id=auth.uid()),
   'life_leitner_cards', (select coalesce(jsonb_agg(l),'[]') from public.life_leitner_cards l where user_id=auth.uid()),
   'life_links', (select coalesce(jsonb_agg(l),'[]') from public.life_links l where user_id=auth.uid()))
$$;

create or replace function public.life_restore_copy(payload jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare tbl text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  perform set_config('life.restoring','yes',true);
  if not payload ? 'life_leitner_cards' then payload:=payload||jsonb_build_object('life_leitner_cards','[]'::jsonb); end if;
  foreach tbl in array array['life_categories','life_goals','life_daily','life_daily_folders','life_links','life_leitner_cards'] loop
    if jsonb_typeof(payload->tbl) is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(payload->tbl) r
      where (r->>'user_id')::uuid is distinct from auth.uid()
    ) then raise exception 'Invalid archive owner or table'; end if;
    execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict do nothing',tbl,tbl)
      using payload->tbl;
  end loop;
end $$;
