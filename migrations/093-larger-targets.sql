-- One order holds a billion of the smallest unit. A target adds up many of them, also in a currency with small units.
alter table sales_targets drop constraint sales_targets_value_check,
  add constraint sales_targets_value_check check (value between 1 and 1000000000000);
