create table public.life_work_books(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users on delete cascade,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
 unique(user_id,name), unique(user_id,id)
);
create table public.life_work_categories(
 user_id uuid not null default auth.uid(),
 book_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
 primary key(user_id,book_id,name),
 foreign key(user_id,book_id) references public.life_work_books(user_id,id) on delete cascade
);
alter table public.life_money_entries add column book_id uuid,
 add foreign key(user_id,book_id) references public.life_work_books(user_id,id);
create index life_money_by_book on public.life_money_entries(user_id,book_id,entry_day desc);
alter table public.life_work_books enable row level security;
alter table public.life_work_categories enable row level security;
revoke all on public.life_work_books,public.life_work_categories from public,anon,authenticated;
grant select,insert on public.life_work_books,public.life_work_categories to authenticated;
create policy own_work_books on public.life_work_books to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy own_work_categories on public.life_work_categories to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
