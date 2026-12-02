alter table public.life_money_entries
  add column funding_source text,
  add column deleted_at timestamptz,
  drop constraint life_money_entries_check,
  add constraint life_money_entries_posted_fields check (
    not posted or (direction is not null and rial is not null and
    (length(trim(category))>0 or (book_id is null and direction='in' and coalesce(length(trim(funding_source)),0)>0)))),
  add constraint life_money_personal_source check(funding_source is null or (book_id is null and direction='in')),
  add constraint life_money_manual_removal check(deleted_at is null or fingerprint is null);
