-- the listing part's steps now name capture-collect (it reads the business's own profile for a business that is not local); engine-parts.json lists it, run-local.mjs compares the two
insert into public.engine_part_steps (part, step) values ('listing', 'capture-collect');
