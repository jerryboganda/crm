-- A file comes as CSV, as an Excel workbook or as a page to print, in the language of whoever asked. More reports and
-- lists can be asked for, and a file that could not be made says why.
alter table exports
  add column format text not null default 'csv' check (format in ('csv','xlsx','page')),
  add column locale text not null default 'en' check (locale in ('en','ar')),
  add column failure text check (failure in ('tooLarge','tooLong')),
  drop constraint exports_kind_check,
  add constraint exports_kind_check check (kind in ('sales','customers','staff','business','overview','campaigns',
    'stalled','losses','records','deals','targets'));
grant update (failure) on exports to crm_runtime;
