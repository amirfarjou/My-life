alter table public.life_bank_devices add column if not exists unlabeled_amount_is_rial boolean not null default false;
create or replace function public.life_en_confirmed_rial(body text) returns bigint language plpgsql immutable strict set search_path='' as $bare$
declare line text; m text[]; total bigint; candidate bigint; waiting boolean:=false;
begin
  total:=public.life_en_amount(body);
  if total is not null then return total;end if;
  for line in select regexp_split_to_table(replace(body,chr(8204),' '),E'[\\r\\n]+') loop
    line:=btrim(translate(line,chr(8206)||chr(8207)||chr(160),'   '));
    if line='' then continue; end if;
    line:=regexp_replace(line,'[[:blank:]]+(مانده|موجودی).*$', '');
    if waiting then m:=regexp_match(line,'^[[:blank:]:：=+−-]*([0-9][0-9,٬،]*)[[:blank:]+−-]*$');else m:=null;end if;
    if m is null then m:=regexp_match(line,'^(?:مبلغ(?:[[:blank:]]+(?:برداشت|واریز|خرید|پرداخت|تراکنش))?|برداشت|واریز|خرید|پرداخت|بدهکار|بستانکار)[[:blank:]:：=+−-]*([0-9][0-9,٬،]*)[[:blank:]+−-]*$');end if;
    waiting:=line ~ '^(مبلغ([[:blank:]]+(برداشت|واریز|خرید|پرداخت|تراکنش))?|برداشت|واریز|خرید|پرداخت|بدهکار|بستانکار)[[:blank:]:：=+−-]*$';
    if m is null then continue;end if;
    if m[1] !~ '^([0-9]+|[0-9]{1,3}([,٬،][0-9]{3})+)$' or length(translate(m[1],',٬،',''))>14 then return null;end if;
    candidate:=translate(m[1],',٬،','')::bigint;
    if candidate<=0 or (total is not null and total<>candidate) then return null;end if;
    total:=candidate;
  end loop;
  return total;
end $bare$;
revoke all on function public.life_en_confirmed_rial(text) from public,anon;
grant execute on function public.life_en_confirmed_rial(text) to authenticated;
CREATE OR REPLACE FUNCTION public.life_receive_bank_sms(device_key text, message text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner_id uuid;
  wanted_account text;
  use_rial boolean;
  body text;
  kind text;
  matched text[];
  amount bigint;
  line text;
  candidate bigint;
  unit text;
  normalized text;
begin
  if device_key is null or device_key !~ '^[0-9a-f]{64}$' then raise exception 'Invalid device'; end if;
  select user_id,account_hash,unlabeled_amount_is_rial into owner_id,wanted_account,use_rial from public.life_bank_devices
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
  amount:=case when use_rial then public.life_en_confirmed_rial(body) else public.life_en_amount(body) end;
  insert into public.life_money_entries(user_id,direction,rial,fingerprint)
    values(owner_id,kind,amount,encode(sha256(convert_to(body,'UTF8')),'hex'))
    on conflict(user_id,fingerprint) do nothing;
  if not found then
    if amount is not null then
      update public.life_money_entries set rial=amount,updated_at=now()
      where user_id=owner_id and fingerprint=encode(sha256(convert_to(body,'UTF8')),'hex')
        and not posted and rial is null and deleted_at is null and book_id is null;
    end if;
    return 'duplicate';
  end if;
  return 'received';
end $function$; 
create or replace function public.life_read_saved_sms_amount(entry uuid,message text) returns bigint language plpgsql security invoker set search_path='' as $recover$
declare body text;
begin
  if length(message)>4096 then raise exception 'پیامک نامعتبر است';end if;
  body:=trim(translate(message,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك','01234567890123456789یک'));
  if not exists(select from public.life_money_entries where user_id=auth.uid() and id=entry and book_id is null and not posted and deleted_at is null and fingerprint=encode(sha256(convert_to(body,'UTF8')),'hex')) then raise exception 'متن کامل همان پیامک را کپی کن';end if;
  if exists(select from public.life_bank_devices d where d.user_id=auth.uid() and d.unlabeled_amount_is_rial and exists(select from regexp_matches(translate(body,'–—−','---'),'[0-9]+(?:[[:blank:]]*[-/][[:blank:]]*[0-9]+)*','g') as ids(m) where d.account_hash=encode(sha256(convert_to(regexp_replace(m[1],'[^0-9]','','g'),'UTF8')),'hex'))) then return public.life_en_confirmed_rial(body);end if;
  return public.life_en_amount(body);
end $recover$;
revoke all on function public.life_read_saved_sms_amount(uuid,text) from public,anon;
grant execute on function public.life_read_saved_sms_amount(uuid,text) to authenticated;