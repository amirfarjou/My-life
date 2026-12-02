create table public.life_money_categories (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
  primary key(user_id,name)
);
alter table public.life_money_categories enable row level security;
revoke all on public.life_money_categories from public,anon,authenticated;
grant select,insert on public.life_money_categories to authenticated;
create policy read_own_categories on public.life_money_categories for select to authenticated using(user_id=(select auth.uid()));
create policy add_own_categories on public.life_money_categories for insert to authenticated with check(user_id=(select auth.uid()));
