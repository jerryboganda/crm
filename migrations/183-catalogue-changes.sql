-- A price, name or status that changed reaches every open screen at once. A version is written only for a real change.
create trigger live_product after insert on product_versions for each row execute function announce_change('sale');

-- The account a website priced an offer for, to ask it again before the offer is sent. No key on purpose: an erased
-- customer leaves no account behind.
alter table quotes add column account_id uuid;

-- An offer whose price moved before it was sent ends at once.
grant update (expires_at) on quotes to crm_runtime;
