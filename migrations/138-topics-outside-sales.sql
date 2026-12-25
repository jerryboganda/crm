-- Some questions are not about buying. A chat handed over for one of them gets no sales reminders.
alter table agent_topics add column sells boolean not null default true;
grant insert (sells),update (sells) on agent_topics to crm_runtime;
