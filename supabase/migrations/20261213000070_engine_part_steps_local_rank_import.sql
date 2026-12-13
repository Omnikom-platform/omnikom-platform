-- PARTS-LISTS-TRUTH 2: engine_part_steps follows engine-parts.json again (58 rows). b714ca40 moved local-rank-import into the directories part (engine-parts.json:20); the table had no row for it (T58k).
insert into public.engine_part_steps (part, step) values ('directories', 'local-rank-import') on conflict do nothing;
