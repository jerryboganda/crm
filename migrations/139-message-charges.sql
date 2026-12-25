-- Every WhatsApp message that reached a customer, once, with what decides its price. No price is kept here.

-- What the message server says about a template someone sent on its own screens, where this app never chose one.
alter table messages add column charge_category text
  check (charge_category in ('marketing','utility','authentication','service','unknown'));

create table message_charges (
  workspace_id uuid not null,
  message_id uuid not null,
  channel_id uuid not null,
  -- When the report of the delivery came in. The provider counts by delivery, not by sending.
  delivered_at timestamptz not null,
  -- Where the customer's number belongs. Empty when the number is not known.
  country char(2) check (country ~ '^[A-Z]{2}$'),
  category text not null check (category in ('marketing','utility','authentication','service','unknown')),
  -- Why this message costs nothing whatever the price list says.
  exempt text check (exempt in ('advert','phone')),
  followup boolean not null,
  primary key (workspace_id,message_id),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id)
);
create index message_charges_month on message_charges(workspace_id,delivered_at,message_id);

alter table message_charges enable row level security;
alter table message_charges force row level security;
create policy workspace_scope on message_charges to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on message_charges to crm_runtime;
create policy operator_read on message_charges for select to crm_operator_reader using (true);
grant select on message_charges to crm_operator_reader;

-- The country a full international number belongs to. The longest code that fits wins, so 1-868 is not the United States.
create function phone_country(digits text) returns text language sql immutable set search_path=pg_catalog as $$
  select coalesce(codes->>left(digits,4),codes->>left(digits,3),codes->>left(digits,2),codes->>left(digits,1)) from (select '{
    "1":"US","7":"RU","20":"EG","27":"ZA","30":"GR","31":"NL","32":"BE","33":"FR","34":"ES","36":"HU","39":"IT",
    "40":"RO","41":"CH","43":"AT","44":"GB","45":"DK","46":"SE","47":"NO","48":"PL","49":"DE",
    "51":"PE","52":"MX","53":"CU","54":"AR","55":"BR","56":"CL","57":"CO","58":"VE",
    "60":"MY","61":"AU","62":"ID","63":"PH","64":"NZ","65":"SG","66":"TH","76":"KZ","77":"KZ","81":"JP","82":"KR",
    "84":"VN","86":"CN","90":"TR","91":"IN","92":"PK","93":"AF","94":"LK","95":"MM","98":"IR",
    "211":"SS","212":"MA","213":"DZ","216":"TN","218":"LY","220":"GM","221":"SN","222":"MR","223":"ML","224":"GN",
    "225":"CI","226":"BF","227":"NE","228":"TG","229":"BJ","230":"MU","231":"LR","232":"SL","233":"GH","234":"NG",
    "235":"TD","236":"CF","237":"CM","238":"CV","239":"ST","240":"GQ","241":"GA","242":"CG","243":"CD","244":"AO",
    "245":"GW","246":"IO","247":"SH","248":"SC","249":"SD","250":"RW","251":"ET","252":"SO","253":"DJ","254":"KE",
    "255":"TZ","256":"UG","257":"BI","258":"MZ","260":"ZM","261":"MG","262":"RE","263":"ZW","264":"NA","265":"MW",
    "266":"LS","267":"BW","268":"SZ","269":"KM","290":"SH","291":"ER","297":"AW","298":"FO","299":"GL",
    "350":"GI","351":"PT","352":"LU","353":"IE","354":"IS","355":"AL","356":"MT","357":"CY","358":"FI","359":"BG",
    "370":"LT","371":"LV","372":"EE","373":"MD","374":"AM","375":"BY","376":"AD","377":"MC","378":"SM","379":"VA",
    "380":"UA","381":"RS","382":"ME","383":"XK","385":"HR","386":"SI","387":"BA","389":"MK","420":"CZ","421":"SK",
    "423":"LI","500":"FK","501":"BZ","502":"GT","503":"SV","504":"HN","505":"NI","506":"CR","507":"PA","508":"PM",
    "509":"HT","590":"GP","591":"BO","592":"GY","593":"EC","594":"GF","595":"PY","596":"MQ","597":"SR","598":"UY",
    "599":"CW","670":"TL","672":"NF","673":"BN","674":"NR","675":"PG","676":"TO","677":"SB","678":"VU","679":"FJ",
    "680":"PW","681":"WF","682":"CK","683":"NU","685":"WS","686":"KI","687":"NC","688":"TV","689":"PF","690":"TK",
    "691":"FM","692":"MH","850":"KP","852":"HK","853":"MO","855":"KH","856":"LA","880":"BD","886":"TW","960":"MV",
    "961":"LB","962":"JO","963":"SY","964":"IQ","965":"KW","966":"SA","967":"YE","968":"OM","970":"PS","971":"AE",
    "972":"IL","973":"BH","974":"QA","975":"BT","976":"MN","977":"NP","992":"TJ","993":"TM","994":"AZ","995":"GE",
    "996":"KG","998":"UZ",
    "1204":"CA","1226":"CA","1236":"CA","1249":"CA","1250":"CA","1257":"CA","1263":"CA","1289":"CA","1306":"CA",
    "1343":"CA","1354":"CA","1365":"CA","1367":"CA","1368":"CA","1382":"CA","1403":"CA","1416":"CA","1418":"CA",
    "1428":"CA","1431":"CA","1437":"CA","1438":"CA","1450":"CA","1460":"CA","1468":"CA","1474":"CA","1506":"CA",
    "1514":"CA","1519":"CA","1548":"CA","1579":"CA","1581":"CA","1584":"CA","1587":"CA","1604":"CA","1613":"CA",
    "1639":"CA","1647":"CA","1672":"CA","1683":"CA","1705":"CA","1709":"CA","1742":"CA","1753":"CA","1778":"CA",
    "1780":"CA","1782":"CA","1807":"CA","1819":"CA","1825":"CA","1867":"CA","1873":"CA","1879":"CA","1902":"CA",
    "1905":"CA","1242":"BS","1246":"BB","1264":"AI","1268":"AG","1284":"VG","1340":"VI","1345":"KY","1441":"BM",
    "1473":"GD","1649":"TC","1658":"JM","1664":"MS","1670":"MP","1671":"GU","1684":"AS","1721":"SX","1758":"LC",
    "1767":"DM","1784":"VC","1787":"PR","1809":"DO","1829":"DO","1849":"DO","1868":"TT","1869":"KN","1876":"JM",
    "1939":"PR"
  }'::jsonb codes) known where digits ~ '^[1-9][0-9]{6,14}$'
$$;

-- Where the customer of this chat is, from the number that WhatsApp itself delivers to.
create function customer_country(workspace uuid,conversation uuid) returns text
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select coalesce(public.phone_country(substr(c.person_key,7)),
      (select public.phone_country(substr(i.value,2)) from public.contact_identities i where i.workspace_id=c.workspace_id
        and i.contact_id=c.contact_id and i.kind='phone' and i.value like '+%' order by i.verified_at nulls last,i.created_at limit 1),
      p.country)
    from public.conversations c join public.contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
    where c.workspace_id=workspace and c.id=conversation
  $$;

-- The provider charges nothing for a chat that an advert started. The business has a day to answer, and its first
-- answer opens a week in which every message is free. An older advert and a later answer cannot count, and saying so
-- keeps a chat of thousands of messages from being read whole for each of them. The spare day covers a clock change.
create function free_by_advert(workspace uuid,conversation uuid,at timestamptz) returns boolean
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select exists (select 1 from public.touches t cross join lateral (
        select least(min(coalesce(m.attempted_at,m.created_at)),at) answered from public.messages m
        where m.workspace_id=t.workspace_id and m.conversation_id=t.conversation_id and m.direction='outgoing' and not m.imported
          and m.state in ('sending','sent','delivered','read','unsure') and coalesce(m.attempted_at,m.created_at)>=t.occurred_at
          and m.created_at<=t.occurred_at+interval '24 hours') r
      where t.workspace_id=workspace and t.conversation_id=conversation and t.evidence='platform' and t.medium='ad'
        and t.occurred_at<=at and t.occurred_at>=at-interval '9 days' and r.answered<=t.occurred_at+interval '24 hours' and at<=r.answered+interval '7 days')
  $$;

create function charge_of(workspace uuid,message uuid,delivered timestamptz) returns setof message_charges
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select m.workspace_id,m.id,c.channel_id,delivered,public.customer_country(m.workspace_id,c.id)::char(2),
      case when m.template is not null then case when lower(m.template->>'category') in ('marketing','utility','authentication')
          then lower(m.template->>'category') else 'unknown' end
        when m.charge_category is not null then m.charge_category
        -- Free text can only be an answer, so without a recent question something else was sent.
        when exists (select 1 from public.messages q where q.workspace_id=m.workspace_id and q.conversation_id=m.conversation_id
          and q.direction='incoming' and q.created_at<=s.at and q.created_at>s.at-interval '24 hours') then 'service'
        else 'unknown' end,
      case when m.sent_from='phone' then 'phone' when public.free_by_advert(m.workspace_id,c.id,s.at) then 'advert' end,
      m.outreach_id is not null
    from public.messages m cross join lateral (select coalesce(m.attempted_at,m.created_at) at) s
    join public.conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
    join public.channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
    where m.workspace_id=workspace and m.id=message and h.kind='whatsapp'
  $$;

-- One place counts, however the report arrived. The key is the message, so a second report adds nothing.
-- A read of the message server finds deliveries that nobody reported and says no time for them, so sending stands in.
create function count_charge() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.message_charges
    select * from public.charge_of(new.workspace_id,new.id,case when tg_op='INSERT' then new.created_at
      when current_setting('crm.found_late',true)='1' then coalesce(new.attempted_at,new.created_at) else now() end)
    on conflict do nothing;
  return null;
end $$;
create trigger count_charge_found after insert on messages for each row
  when (new.direction='outgoing' and not new.imported and new.state in ('delivered','read')) execute function count_charge();
create trigger count_charge after update of state on messages for each row
  when (new.direction='outgoing' and not new.imported and new.state in ('delivered','read')
    and old.state is distinct from new.state) execute function count_charge();

-- Messages delivered before this was kept. The time of their delivery was not, so the time of sending stands in for it.
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
do $$ declare item text; tables text[] := array['messages','conversations','contacts','contact_identities','channels','touches','message_charges'];
begin
  foreach item in array tables loop execute format('alter table %I no force row level security',item); end loop;
  insert into message_charges select r.* from messages m
    cross join lateral charge_of(m.workspace_id,m.id,coalesce(m.attempted_at,m.created_at)) r
    where m.direction='outgoing' and not m.imported and m.state in ('delivered','read');
  foreach item in array tables loop execute format('alter table %I force row level security',item); end loop;
end $$;

-- Automatic replies written a moment apart may be joined before the first of them leaves, and are paid for as one.
-- Words that a person wrote, and words that may have reached somebody, stay as they were.
create function keep_words() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  raise exception 'only a waiting automatic reply may change' using errcode='insufficient_privilege';
end $$;
create trigger keep_words before update of text on messages for each row
  when (new.text is distinct from old.text and current_user='crm_runtime' and not (old.direction='outgoing' and old.automated
    and old.actor is null and old.outreach_id is null and old.state='queued' and old.attempted_at is null))
  execute function keep_words();
grant update (text) on messages to crm_runtime;

-- How much each business sends, for whoever runs the service. Numbers only: no chat, no customer, no price.
create function operator_message_counts() returns table
    (workspace_id uuid,name text,month date,messages integer,followups integer,exempt integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,w.name,date_trunc('month',c.delivered_at at time zone w.time_zone)::date,count(*)::int,
      count(*) filter (where c.followup)::int,count(*) filter (where c.exempt is not null)::int
    from public.message_charges c join public.workspaces w on w.id=c.workspace_id
    where public.acting_operator()
      and c.delivered_at>=(date_trunc('month',now() at time zone w.time_zone)-interval '2 months') at time zone w.time_zone
    group by 1,2,3 order by 3 desc,4 desc,2
  $$;
alter function operator_message_counts() owner to crm_operator_reader;
revoke execute on function operator_message_counts() from public;
grant execute on function operator_message_counts() to crm_runtime;

select let_eraser_in();
