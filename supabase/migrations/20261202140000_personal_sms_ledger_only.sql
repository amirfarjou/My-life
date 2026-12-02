-- Fingerprints currently identify imports from the personal EN Bank SMS feed.
alter table public.life_money_entries add constraint life_personal_sms_book
  check (fingerprint is null or book_id is null);
