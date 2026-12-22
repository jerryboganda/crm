-- Education businesses finish on access, retailers on delivery.
alter table workspaces add column completion_stage text not null default 'Fulfilled'
  check (completion_stage in ('Active','Fulfilled'));

alter table opportunities drop constraint opportunities_stage_check;
alter table opportunities add constraint opportunities_stage_check
  check (stage in ('New','Interested','Offer sent','Awaiting payment','Paid','Active','Fulfilled','Lost'));
