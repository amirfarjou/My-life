create table public.life_money_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  entry_day date not null default (now() at time zone 'Asia/Tehran')::date,
  direction text check(direction in ('out','in')),
  rial bigint check(rial between 1 and 9007199254740991),
  description text not null default '',
  category text not null default '',
  posted boolean not null default false,
  fingerprint text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,fingerprint),
  check(not posted or (direction is not null and rial is not null and length(trim(category))>0))
);
create index life_money_day on public.life_money_entries(user_id,entry_day desc);
create table public.life_bank_devices(
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  account_hash text not null check(account_hash ~ '^[0-9a-f]{64}$'),
  token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$')
);
alter table public.life_money_entries enable row level security;
alter table public.life_bank_devices enable row level security;
revoke all on public.life_money_entries,public.life_bank_devices from public,anon,authenticated;
grant select,insert,update on public.life_money_entries to authenticated;
grant select,insert,update,delete on public.life_bank_devices to authenticated;
create policy own_money on public.life_money_entries to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy own_device on public.life_bank_devices to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

create function public.life_receive_bank_sms(device_key text,message text) returns text
language plpgsql security definer set search_path='' as $$
declare
  owner_id uuid;
  wanted_account text;
  body text;
  kind text;
  matched text[];
  amount bigint;
begin
  if device_key is null or device_key !~ '^[0-9a-f]{64}$' then raise exception 'Invalid device'; end if;
  select user_id,account_hash into owner_id,wanted_account from public.life_bank_devices
    where token_hash=encode(sha256(convert_to(device_key,'UTF8')),'hex');
  if owner_id is null then raise exception 'Invalid device'; end if;
  if message is null or length(message)>4096 then return 'ignored'; end if;
  body:=trim(translate(message,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك','01234567890123456789یک'));
  if body ~* '(رمز|کد[ ‌]*(ورود|تایید|تأیید|فعال)|otp|password)' then return 'ignored'; end if;
  if not exists (
    select 1 from regexp_matches(translate(body,'–—−','---'),'[0-9]+(?:[[:blank:]]*[-/][[:blank:]]*[0-9]+)*','g') as ids(m)
    where encode(sha256(convert_to(regexp_replace(m[1],'[^0-9]','','g'),'UTF8')),'hex')=wanted_account
  ) then return 'ignored'; end if;
  if body !~ '(برداشت|واریز|خرید|بستانکار|بدهکار|انتقال|پرداخت)' then return 'ignored'; end if;
  if body ~ '(برداشت|بدهکار|خرید|پرداخت)' and body !~ '(واریز|بستانکار)' then kind:='out';
  elsif body ~ '(واریز|بستانکار)' and body !~ '(برداشت|بدهکار|خرید|پرداخت)' then kind:='in'; end if;
  -- Only propose explicitly labelled transaction amounts with an explicit unit.
  matched:=regexp_match(body,'(?:مبلغ|برداشت|واریز|خرید|بستانکار|بدهکار)[[:blank:]:：+-]*(?:مبلغ[[:blank:]:：]*)?([0-9][0-9,٬،]*)[[:blank:]]*(ریال|تومان)');
  if matched is not null and length(translate(matched[1],',٬،',''))<=14 then
    amount:=nullif(translate(matched[1],',٬،','')::bigint,0)*case when matched[2]='تومان' then 10 else 1 end;
  end if;
  insert into public.life_money_entries(user_id,direction,rial,fingerprint)
    values(owner_id,kind,amount,encode(sha256(convert_to(body,'UTF8')),'hex'))
    on conflict(user_id,fingerprint) do nothing;
  if not found then return 'duplicate'; end if;
  return 'received';
end $$;
revoke all on function public.life_receive_bank_sms(text,text) from public;
grant execute on function public.life_receive_bank_sms(text,text) to anon,authenticated;
