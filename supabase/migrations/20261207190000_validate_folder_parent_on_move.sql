create or replace function public.life_validate_folder_move() returns trigger
language plpgsql security invoker set search_path='' as $$
declare ancestor uuid; parent uuid; visited uuid[]:=array[new.id];
begin
  if new.parent_id is not distinct from old.parent_id then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 7851));
  ancestor:=new.parent_id;
  while ancestor is not null loop
    if ancestor=any(visited) then raise exception 'پوشه را نمی‌توان داخل خودش یا زیرپوشه‌اش گذاشت'; end if;
    visited:=array_append(visited,ancestor);
    select c.parent_id into parent from public.life_categories c where c.id=ancestor and c.user_id=new.user_id and c.deleted_at is null for share;
    if not found then raise exception 'پوشهٔ مقصد در دسترس نیست'; end if;
    ancestor:=parent;
  end loop;
  return new;
end $$;
create trigger life_validate_folder_move before update of parent_id on public.life_categories
for each row execute function public.life_validate_folder_move();