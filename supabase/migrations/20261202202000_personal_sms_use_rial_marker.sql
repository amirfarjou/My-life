create or replace function public.life_en_confirmed_rial(body text) returns bigint
language plpgsql immutable strict set search_path='' as $parser$
declare
  msg text; part text; scope text := ''; found text[]; token text; value bigint; amount bigint;
begin
  msg:=translate(body,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك','01234567890123456789یک');
  msg:=replace(translate(msg,chr(8204)||chr(8206)||chr(8207)||chr(160),'    '),'﷼','ریال');
  -- Start a separate field for balances and transaction labels on the same line.
  msg:=regexp_replace(msg,'(قابل[[:blank:]]+برداشت|مانده|ماندۀ|موجودی|شماره حساب|شماره کارت|شماره پیگیری|کد پیگیری|برداشت|واریز|خرید|پرداخت|بدهکار|بستانکار|مبلغ)',E'\n\\1','g');
  -- A currency on its own line belongs to the immediately preceding number.
  msg:=regexp_replace(msg,'([0-9])[[:blank:]]*[\r\n]+[[:blank:]]*(ریال)','\1 \2','g');
  for part in select regexp_split_to_table(msg,E'[\\r\\n;؛]+') loop
    part:=btrim(part);
    if part ~ '^(قابل[[:blank:]]+برداشت|مانده|ماندۀ|موجودی|شماره حساب|شماره کارت|شماره پیگیری|کد پیگیری)' then scope:='other';continue;end if;
    if part ~ '^(برداشت|واریز|خرید|پرداخت|بدهکار|بستانکار)' then scope:='transaction';end if;
    if scope='other' then continue;end if;
    if part ~ '[0-9][[:blank:]]+[0-9,٬،]+[[:blank:]]*ریال|ریال[[:blank:]:：=()]*[0-9,٬،]+[[:blank:]]+[0-9]|[0-9][.٫/−-][0-9,٬،]+[[:blank:]]*ریال|ریال[[:blank:]:：=()]*[0-9,٬،]+[.٫/−-][0-9]' then return null;end if;
    for found in select regexp_matches(part,'([0-9][0-9,٬،]*)[[:blank:]]*ریال|ریال[[:blank:]:：=()]*([0-9][0-9,٬،]*)','g') loop
      token:=coalesce(found[1],found[2]);
      if token !~ '^([0-9]+|[0-9]{1,3}([,٬،][0-9]{3})+)$' or length(translate(token,',٬،',''))>14 then return null;end if;
      value:=translate(token,',٬،','')::bigint;
      if value=0 or (amount is not null and amount<>value) then return null;end if;
      amount:=value;
    end loop;
  end loop;
  return amount;
end $parser$;
do $test$ begin
if exists(select from (values
(E'برداشت\n۱۲٬۷۵۰٬۰۰۰ ریال\nمانده: ۸۰۰ ریال',12750000::bigint),
('واریز ۴۰ ریال موجودی ۳۰۰ ریال',40),
('برداشت مبلغ (ریال): 12750000',12750000),
(E'واریز\n12750000\nریال',12750000),
('مانده قابل برداشت: 900 ریال',null),
('موجودی مبلغ 700 ریال',null),
('برداشت ۱۰۰ ریال پرداخت ۲۰۰ ریال',null),
('برداشت ۱۲۷۵۰۰۰۰',null),
('برداشت 12.50 ریال',null)) t(sample,expected)
where public.life_en_confirmed_rial(sample) is distinct from expected) then raise exception 'rial amount regression';end if;end $test$;