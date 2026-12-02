CREATE OR REPLACE FUNCTION public.life_receive_bank_sms(device_key text, message text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner_id uuid;
  wanted_account text;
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
  normalized:=replace(replace(replace(replace(body,chr(8204),' '),'موجودي','موجودی'),'ريال','ریال'),'﷼','ریال');
  -- Ignore balances even when the amount and balance appear on the same line.
  for line in select regexp_split_to_table(normalized,E'[\\n\\r;؛]+') loop
    line:=regexp_replace(line,'(مانده|موجودی|قابل برداشت).*$', '');
    matched:=regexp_match(line,'(?:مبلغ|برداشت|واریز|خرید|پرداخت|انتقال|بستانکار|بدهکار)(?:[[:blank:]]+(?:از|به|نقدی|اینترنتی|کارت|پایانه|مبلغ))*[[:blank:]:：=+−-]*(?:[(][[:blank:]]*(ریال|تومان)[[:blank:]]*[)][[:blank:]:：=]*)?([0-9][0-9,٬،]*)(?:[[:blank:]]*(ریال|تومان)|[[:blank:]]*$)');
    if matched is null then
      matched:=regexp_match(line,'^[[:blank:]+−-]*()([0-9][0-9,٬،]*)[[:blank:]]*(ریال|تومان)[[:blank:]]*(?:برداشت|واریز|خرید|پرداخت)');
    end if;
    if matched is null then continue;end if;
    unit:=coalesce(nullif(matched[1],''),matched[3]);
    if unit is null or (matched[3] is not null and matched[3]<>unit) then continue;end if;
    if matched[2] !~ '^([0-9]+|[0-9]{1,3}([,٬،][0-9]{3})+)$' or length(translate(matched[2],',٬،',''))>14 then continue;end if;
    candidate:=nullif(translate(matched[2],',٬،','')::bigint,0)*case when unit='تومان' then 10 else 1 end;
    if amount is not null and amount<>candidate then amount:=null;exit;end if;
    amount:=candidate;
  end loop;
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
end $function$