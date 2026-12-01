alter table public.life_categories add column display_name text check (display_name is null or length(btrim(display_name)) > 0);
