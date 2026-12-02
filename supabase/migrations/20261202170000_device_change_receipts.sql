create table public.life_device_receipts(
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  operation uuid not null, primary key(user_id,operation)
);
alter table public.life_device_receipts enable row level security;
revoke all on public.life_device_receipts from public, anon, authenticated;
grant select,insert on public.life_device_receipts to authenticated;
create policy own_device_receipts on public.life_device_receipts to authenticated
using (user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create function public.life_apply_device_change(operation uuid, tab text, identity_fields jsonb, before_fields jsonb, changes jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare
  owner_id uuid:=auth.uid();
  keys text[]; col text; cols text:=''; expr text:=''; setters text:='';
  previous jsonb; typed_before jsonb; typed_changes jsonb; inserted int;
begin
  if owner_id is null or tab not in ('life_categories','life_daily','life_daily_folders','life_goals','life_leitner_cards','life_money_entries','life_money_categories','life_work_books','life_work_categories') then raise exception 'Invalid sync target'; end if;
  keys:=case tab when 'life_daily_folders' then array['plan_type','name'] when 'life_money_categories' then array['name'] when 'life_work_categories' then array['book_id','name'] else array['id'] end;
  if jsonb_typeof(identity_fields)<>'object' or not identity_fields ?& keys or (identity_fields-keys)<>'{}'::jsonb or jsonb_typeof(changes)<>'object' then raise exception 'Invalid sync keys';end if;
  insert into public.life_device_receipts values(owner_id,operation) on conflict do nothing;
  get diagnostics inserted=row_count;
  if inserted=0 then return;end if;
  execute format('select to_jsonb(t) from public.%I t where user_id=$1 and to_jsonb(t) @> $2 for update',tab) into previous using owner_id,identity_fields;
  if before_fields is null then
    if previous is not null then
      execute format('select to_jsonb(r) from jsonb_populate_record(null::public.%I,$1) r',tab) into typed_changes using changes;
      if not exists (select from jsonb_object_keys(changes) k where previous->k is distinct from typed_changes->k) then return;end if;
      raise exception 'این رکورد در دستگاه دیگری ثبت شده است';
    end if;
    changes:=changes||identity_fields||jsonb_build_object('user_id',owner_id);
  else
    if previous is null or previous->>'deleted_at' is not null then raise exception 'رکورد اصلی حذف شده است';end if;
    changes:=changes-keys-'user_id';
    execute format('select to_jsonb(a),to_jsonb(b) from jsonb_populate_record(null::public.%1$I,$1) a, jsonb_populate_record(null::public.%1$I,$2) b',tab) into typed_before,typed_changes using before_fields,changes;
    for col in select jsonb_object_keys(changes) loop
      if (previous->col) is distinct from (typed_before->col) and (previous->col) is distinct from (typed_changes->col) then raise exception 'همین فیلد در دستگاه دیگری تغییر کرده است';end if;
    end loop;
  end if;
  for col in select jsonb_object_keys(changes) loop
    cols:=concat_ws(',',nullif(cols,''),format('%I',col));
    expr:=concat_ws(',',nullif(expr,''),format('r.%I',col));
    setters:=concat_ws(',',nullif(setters,''),format('%I=r.%I',col,col));
  end loop;
  if before_fields is null then
    execute format('insert into public.%1$I (%2$s) select %3$s from jsonb_populate_record(null::public.%1$I,$1) r',tab,cols,expr) using changes;
  elsif setters<>'' then
    execute format('update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I,$1) r where t.user_id=$2 and to_jsonb(t) @> $3',tab,setters) using changes,owner_id,identity_fields;
  end if;
end $$;
revoke all on function public.life_apply_device_change(uuid,text,jsonb,jsonb,jsonb) from public;
grant execute on function public.life_apply_device_change(uuid,text,jsonb,jsonb,jsonb) to authenticated;
