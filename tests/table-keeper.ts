import type { PGlite } from '@electric-sql/pglite';

/** Goes on as an owner of the tables who is no superuser, from whom row security hides rows too. */
export async function becomeKeeper(db: PGlite) {
  await db.exec(`create role keeper nologin;
    grant create,usage on schema public to keeper;
    grant crm_eraser to keeper with inherit false,set true;
    do $$ declare item record; begin
      for item in select oid::regclass name from pg_class where relnamespace='public'::regnamespace and relkind='r' loop
        execute format('alter table %s owner to keeper',item.name);
      end loop;
      for item in select oid::regprocedure name from pg_proc where pronamespace='public'::regnamespace loop
        execute format('alter function %s owner to keeper',item.name);
      end loop;
    end $$;
    set role keeper`);
}
