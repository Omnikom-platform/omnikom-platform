-- PARTS-LISTS-TRUTH 3: engine_part_steps follows engine-parts.json again (59 rows). B4 (merge 3a9a1793) added the site step google-crawl (pipeline.json, skipWhen site-none, module technical); engine-parts.json puts it in the site-checks part (T58k).
insert into public.engine_part_steps (part, step) values ('site-checks', 'google-crawl') on conflict do nothing;
