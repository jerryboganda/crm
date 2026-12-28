'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CustomFields, FieldFilter } from '../../src/custom-fields';
import type { Labels } from '../../src/labels';
import type { Contact, ContactRecord, ContactRow, HistoryEvent } from '../../src/records';
import type { en } from '../language';
import { settledStages } from '../stages';
import { LinkedAccounts } from './accounts';
import { Cases } from './cases';
import { ConsentByChat } from './consent';
import { ContactCard, CustomerTime, useNames } from './contact';
import { FieldFilters, fieldsPath, useFieldWords } from './custom-fields';
import { useList, useRecord } from './data';
import { DayList, useDayName } from './day-list';
import { DealFacts } from './deal-facts';
import { Stage } from './deals';
import { Empty, Skeleton } from './empty';
import { Export } from './export';
import { Fold } from './fold';
import { Page, Person } from './frame';
import { HowTheyFoundUs } from './heard';
import { useHeld } from './held';
import { Icon, type IconName } from './icons';
import { SalesOnly } from './inbox';
import { ContactLabels, LabelChips, LabelFilter, labelsPath } from './labels';
import { LoadFault } from './load-fault';
import { OrderCard } from './order-card';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { SamePeople, SameProfiles, useMatches } from './same-person';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { OtherTasks } from './tasks';
import { ThreadLine } from './thread-line';
import { FilterChips, SearchBox } from './toolbar';

export function Customers() {
  const { active } = useWorkspace();
  return active.role === 'finance' ? <SalesOnly page="customers" /> : <CustomerList />;
}

function CustomerList() {
  const t = useText();
  const { active, cache } = useWorkspace();
  const [typed, setTyped] = useState((cache.get('customers:search') as string | undefined) ?? '');
  const [chosen, setChosen] = useState((cache.get('customers:fields') as FieldFilter[] | undefined) ?? []);
  const [label, setLabel] = useState((cache.get('customers:label') as string | undefined) ?? '');
  const query = new URLSearchParams({
    q: typed.trim(),
    ...(label && { label }),
    ...(chosen.length && { fields: JSON.stringify(chosen) }),
  });
  const wanted = `/api/contacts?${query}`;
  const [path, setPath] = useState(wanted);
  const { rows, more, busy, failed, retry, showMore } = useList<ContactRow>(path);
  const { value: fields } = useRecord<CustomFields>(fieldsPath);
  const { count } = useFormats(active.time_zone);
  /** A new count of this empties the boxes, which keep what was typed. */
  const [cleared, setCleared] = useState(0);
  const filtered = !!label || chosen.length > 0;
  const narrowed = !!typed.trim() || filtered;
  const clear = () => {
    setTyped('');
    setLabel('');
    setChosen([]);
    setCleared(cleared + 1);
  };
  const ready = !!rows;
  const { value: last } = useHeld(rows);
  // After a failure the rows of another question would pass for the answer to this one.
  const held = rows ?? (failed ? undefined : last);
  const stale = !rows && !!held;
  const dayName = useDayName(active.time_zone);
  const words = useFieldWords();
  const labels = useRecord<Labels>(labelsPath).value?.rows;

  useEffect(() => {
    cache.set('customers:search', typed);
    cache.set('customers:label', label);
    cache.set('customers:fields', chosen);
    const timer = window.setTimeout(() => setPath(wanted), 200);
    return () => window.clearTimeout(timer);
  }, [typed, label, chosen, wanted, cache]);
  useEffect(() => {
    if (!ready) return;
    window.scrollTo(0, (cache.get('scroll:customers') as number | undefined) ?? 0);
    const remember = () => void cache.set('scroll:customers', window.scrollY);
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [ready, cache]);

  /** What a field is narrowed to, in the words of the business. */
  const said = ({ field: id, values, from, to }: FieldFilter) => {
    const field = fields?.rows.find((one) => one.id === id);
    if (!field) return '';
    const name = words.name(field);
    if (values.length) return `${name}: ${values.map((value) => words.show(field, value)).join(' · ')}`;
    return [
      from !== null && fill(t.filterFrom, { name, value: words.show(field, from) }),
      to !== null && fill(t.filterUntil, { name, value: words.show(field, to) }),
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const chips = [
    ...(label
      ? [
          {
            id: 'label',
            name: `${t.labels}: ${labels?.find((one) => one.id === label)?.name ?? ''}`,
            onRemove: () => setLabel(''),
          },
        ]
      : []),
    ...chosen.map((one) => ({
      id: one.field,
      name: said(one),
      onRemove: () => {
        setChosen(chosen.filter(({ field }) => field !== one.field));
        setCleared(cleared + 1);
      },
    })),
  ];
  // Whoever searches reads names, so the days would only break up the answer.
  const byDay = !typed.trim();
  const row = (row: ContactRow) => {
    cache.set(`name:${row.id}`, row.name);
    const at = held!.indexOf(row);
    return (
      <m.li
        key={row.id}
        layout="position"
        initial={at < 8 ? { opacity: 0, y: 6 } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, delay: Math.min(at, 8) * 0.01, layout: { duration: 0.2 } }}
      >
        <CustomerRow row={row} timed={byDay || dayName(row.at) === t.today} />
      </m.li>
    );
  };

  return (
    <Page title={t.customers}>
      <SamePeople />
      <div className="stack tight">
        <div className="toolbar people-tools">
          <SearchBox
            label={t.searchCustomers}
            placeholder={t.searchShort}
            value={typed}
            onChange={(value) => setTyped(value.slice(0, 140))}
          />
          <LabelFilter chosen={label} onChange={setLabel} bare />
          {(chosen.length > 0 || fields?.rows.some(({ archived }) => !archived)) && (
            <Fold
              icon="filter"
              label={
                <span>
                  {t.customersNarrow}
                  {chosen.length > 0 && ` (${count(chosen.length)})`}
                </span>
              }
            >
              <div className="panel">
                <FieldFilters key={cleared} chosen={chosen} onChange={setChosen} />
              </div>
            </Fold>
          )}
          <Export kind="customers" query={query} />
        </div>
        <FilterChips items={chips}>
          <button className="text" onClick={clear}>
            {t.customersShowAll}
          </button>
        </FilterChips>
      </div>
      {failed && <LoadFault label={t.recordError} onRetry={retry} />}
      {!held && !failed && (
        <div className="panel">
          <Skeleton rows={6} label={t.customersLoading} />
        </div>
      )}
      {held && held.length > 0 && (
        <section className="panel people" aria-label={t.customers} aria-busy={stale}>
          {stale && <i className="passing" key={path} />}
          {byDay ? (
            <DayList rows={held} at={(one) => one.at} timeZone={active.time_zone}>
              {row}
            </DayList>
          ) : (
            <ul className="lines">{held.map(row)}</ul>
          )}
          {more && (
            <button className="quiet show-more" disabled={busy} onClick={() => void showMore()}>
              {t.showMore}
            </button>
          )}
        </section>
      )}
      {held?.length === 0 &&
        (narrowed ? (
          <Empty
            icon="search"
            title={t.customersNoMatch}
            action={
              // With a filter in force the button beside it does the same.
              !filtered && (
                <button className="quiet" onClick={clear}>
                  {t.clearSearch}
                </button>
              )
            }
          />
        ) : (
          <Empty
            icon="customers"
            title={t.customersEmptyTitle}
            text={t.customersEmptyText}
            action={
              active.role === 'owner' ? (
                <Link className="button primary" href="/settings/channels">
                  {t.customersConnect}
                </Link>
              ) : (
                <Link className="button quiet" href="/inbox">
                  {t.openInbox}
                </Link>
              )
            }
          />
        ))}
    </Page>
  );
}

/** Who it is first, then how to know them again. The clock is enough under the name of the day. */
function CustomerRow({ row, timed }: { row: ContactRow; timed: boolean }) {
  const channelName = useChannelName();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const at = new Date(row.at);
  return (
    <Link className="line person-row" href={`/customers/${row.id}`} prefetch={false}>
      <Person id={row.id} name={row.name} travels />
      <span className="person-facts small muted">
        <span>{row.channels.map(channelName).join(' · ')}</span>
        {row.phone && <bdi dir="ltr">{row.phone}</bdi>}
      </span>
      <LabelChips labels={row.labels} />
      <time className="small muted" dateTime={row.at} title={date(row.at)}>
        {new Intl.DateTimeFormat(locale, {
          timeZone: active.time_zone,
          ...(timed ? { timeStyle: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }),
        }).format(at)}
      </time>
      <Icon name="chevron" size={18} />
    </Link>
  );
}

const eventWords: Record<HistoryEvent['kind'], keyof typeof en> = {
  enquiry: 'eventEnquiry',
  opportunity: 'eventOpportunity',
  quote: 'eventQuote',
  checkout: 'eventCheckout',
  paid: 'eventPaid',
  renewal: 'eventRenewal',
  top_up: 'eventTopUp',
  refund: 'eventRefund',
  dispatched: 'eventDispatched',
  active: 'eventActive',
  ended: 'eventEnded',
  lost: 'eventLost',
  reopened: 'eventReopened',
};
const eventIcons: Record<HistoryEvent['kind'], IconName> = {
  enquiry: 'chat',
  opportunity: 'sales',
  quote: 'draft',
  checkout: 'card',
  paid: 'coins',
  renewal: 'refresh',
  top_up: 'plus',
  refund: 'undo',
  dispatched: 'box',
  active: 'key',
  ended: 'lock',
  lost: 'close',
  reopened: 'refresh',
};

export function Customer({ id }: { id: string }) {
  const t = useText();
  const { cache } = useWorkspace();
  const router = useRouter();
  const { value, began, error, retry } = useRecord<ContactRecord>(`/api/contacts/${id}`);
  const name = value?.contact.name ?? (cache.get(`name:${id}`) as string | undefined);

  useEffect(() => {
    if (name) document.title = `${name} · ${t.brand}`;
  }, [name, t.brand]);

  // A link to a profile that was merged leads to the customer it became.
  const now = value?.contact.id;
  useEffect(() => {
    if (now && now !== id) router.replace(`/customers/${now}`);
  }, [now, id, router]);

  if (error === 'missing')
    return (
      <div className="page">
        <section className="panel stack" role="alert">
          <h1>{t.recordMissing}</h1>
          <p>{t.recordMissingHelp}</p>
          <p>
            <Link className="button quiet" href="/customers">
              {t.backToCustomers}
            </Link>
          </p>
        </section>
      </div>
    );
  return (
    <div className="page record">
      <Link className="back-link" href="/customers">
        <Icon name="back" size={18} />
        {t.backToCustomers}
      </Link>
      {name && <RecordHead id={id} name={name} value={value} began={began} />}
      {error && <LoadFault label={t.recordError} onRetry={retry} />}
      {!value && !error && (
        <div className="panel">
          <Skeleton rows={5} label={t.loading} />
        </div>
      )}
      {value && (
        <div className="customer">
          <div className="stack">
            {value.opportunities.length > 0 && <Offers value={value} />}
            <History events={value.history} latest={value.contact.conversations[0]?.id} />
            <Chats chats={value.contact.conversations} />
            {!value.contact.erased && (
              <div className="panel record-group">
                <ConsentByChat chats={value.contact.conversations} />
              </div>
            )}
          </div>
          <Beside value={value} />
        </div>
      )}
    </div>
  );
}

/** Opens the form for a follow-up that stands further down, and puts the cursor in it. */
function openFollowup(words: string) {
  const summary = [...document.querySelectorAll<HTMLElement>('.record summary')].find(
    (one) => one.textContent?.trim() === words,
  );
  const box = summary?.closest('details');
  if (!summary || !box) return;
  box.open = true;
  summary.scrollIntoView({
    block: 'center',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
  // The form is drawn once the box is open.
  window.setTimeout(
    () => box.querySelector<HTMLElement>('textarea, input, select')?.focus({ preventScroll: true }),
    60,
  );
}

function RecordHead({
  id,
  name,
  value,
  began,
}: {
  id: string;
  name: string;
  value?: ContactRecord;
  began?: number;
}) {
  const t = useText();
  const names = useNames();
  const readOnly = useReadOnly();
  const contact = value?.contact;
  const phone = contact?.identities.find(({ kind }) => kind === 'phone');
  const email = contact?.identities.find(({ kind }) => kind === 'email');
  const latest = contact?.conversations[0]?.id;
  const actions = contact && !contact.erased && (latest || !readOnly) && (
    <>
      {latest && (
        <Link className="button primary" href={`/inbox/${latest}`}>
          <Icon name="chat" size={20} />
          {t.openConversation}
        </Link>
      )}
      {!readOnly && (
        <button className="quiet" onClick={() => openFollowup(t.taskForCustomer)}>
          <Icon name="calendar" size={20} />
          {t.followAdd}
        </button>
      )}
    </>
  );
  return (
    <>
      <header className="panel record-head">
        <div className="record-who">
          <h1>
            <Person id={id} name={name} travels />
          </h1>
          {contact && !contact.erased && (
            <ul className="record-facts">
              {phone && (
                <li>
                  <Icon name="phone" size={18} />
                  <bdi dir="ltr">{phone.value}</bdi>
                </li>
              )}
              {email && (
                <li>
                  <Icon name="mail" size={18} />
                  <bdi dir="ltr">{email.value}</bdi>
                </li>
              )}
              {contact.country && (
                <li>
                  <Icon name="globe" size={18} />
                  {names.country(contact.country)}
                </li>
              )}
              {contact.time_zone && (
                <li>
                  <Icon name="clock" size={18} />
                  <CustomerTime zone={contact.time_zone} />
                </li>
              )}
            </ul>
          )}
        </div>
        {actions && <div className="record-actions">{actions}</div>}
        {contact && <ContactLabels contact={contact} began={began} heading="h2" />}
      </header>
      {actions && <div className="foot-bar record-foot">{actions}</div>}
    </>
  );
}

function Offers({ value }: { value: ContactRecord }) {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <section className="panel record-part record-offers" aria-label={t.offers}>
      <h2>{t.offers}</h2>
      {value.opportunities.map((deal) => (
        <article className="deal" key={deal.id} aria-label={deal.name}>
          <div className="deal-head">
            <h3>
              <Link href={conversationLink(deal.conversation_id, 'all', deal.id)}>{deal.name}</Link>
            </h3>
            <Stage stage={deal.stage} id={deal.stage_id} />
          </div>
          <ThreadLine stage={deal.stage} completion={active.completion_stage} />
          <DealFacts deal={deal} open={!['Lost', ...settledStages].includes(deal.stage)} />
          {value.orders
            .filter((order) => order.opportunity_id === deal.id)
            .map((order) => (
              <OrderCard
                key={order.ref}
                order={order}
                conversation={value.contact.erased ? null : deal.conversation_id}
              />
            ))}
        </article>
      ))}
    </section>
  );
}

function History({ events, latest }: { events: HistoryEvent[]; latest?: string }) {
  const t = useText();
  const channelName = useChannelName();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date, money } = useFormats(active.time_zone);
  const dayName = useDayName(active.time_zone);
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone });
  let day = '';
  return (
    <section className="panel record-part">
      <h2>{t.history}</h2>
      {events.length === 0 && (
        <Empty
          icon="history"
          title={t.noHistory}
          action={
            latest && (
              <Link className="button quiet" href={`/inbox/${latest}`}>
                {t.openConversation}
              </Link>
            )
          }
        />
      )}
      {events.length > 0 && (
        <ol className="history">
          {events.map((event) => {
            const delivered = event.kind === 'active' && active.completion_stage === 'Fulfilled';
            const words = delivered ? t.eventDelivered : t[eventWords[event.kind]];
            const now = dayName(event.at);
            const first = now !== day;
            day = now;
            return (
              <li key={event.id} data-kind={event.kind}>
                {first && <p className="history-day">{now}</p>}
                <span className="knot" aria-hidden="true">
                  <Icon name={delivered ? 'box' : eventIcons[event.kind]} size={16} />
                </span>
                <Link href={conversationLink(event.conversation, 'all', event.opportunity)}>
                  {fill(words, { name: event.kind === 'enquiry' ? channelName(event.name) : event.name })}
                </Link>
                {event.amount !== null && event.currency && (
                  <bdi className="history-sum">{money(event.amount, event.currency)}</bdi>
                )}
                <p className="small muted">
                  <time dateTime={event.at} title={date(event.at)}>
                    {clock.format(new Date(event.at))}
                  </time>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Chats({ chats }: { chats: Contact['conversations'] }) {
  const t = useText();
  const channelName = useChannelName();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  if (!chats.length) return null;
  return (
    <section className="panel record-part" aria-label={t.conversations}>
      <h2>{t.conversations}</h2>
      <ul className="lines">
        {chats.map((row) => (
          <li key={row.id}>
            <Link className="line chat-row" href={`/inbox/${row.id}`}>
              <span>
                <strong>{channelName(row.channel)}</strong>
                <span className="small muted one-line" dir="auto">
                  {row.subject ?? row.preview}
                </span>
              </span>
              <time className="small muted" dateTime={row.at}>
                {date(row.at)}
              </time>
              <Icon name="chevron" size={18} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What is known about the person and what is agreed with them, beside what happened. */
function Beside({ value }: { value: ContactRecord }) {
  const t = useText();
  const { active } = useWorkspace();
  const { contact } = value;
  const same = useMatches(contact.id);
  // A suggestion waits for an answer. What was decided before is only there to be looked up.
  const asks = !!same.value?.matches.length;
  const profiles = <SameProfiles contact={contact} same={same} />;
  const settled = same.error === 'failed' || !!(same.value?.apart.length || same.value?.merges.length);
  const more =
    value.site || !contact.erased || active.role === 'owner' || (!asks && settled) ? (
      <div className="panel record-group" role="group" aria-label={t.moreAboutCustomer}>
        {value.site && (
          <LinkedAccounts contact={contact} accounts={value.accounts} deals={value.opportunities} />
        )}
        {!contact.erased && (
          <HowTheyFoundUs heard={value.heard} conversation={contact.conversations[0]?.id} />
        )}
        {!asks && settled && profiles}
        {active.role === 'owner' && (
          <p>
            <Link href={`/settings/views?customer=${contact.id}`} className="record-views">
              <Icon name="eye" size={20} />
              {t.viewsOfCustomer}
            </Link>
          </p>
        )}
      </div>
    ) : null;
  return (
    <div className="record-side">
      {asks && <div className="panel record-group">{profiles}</div>}
      <div className="panel record-group">
        <ContactCard contact={contact} />
      </div>
      <div className="panel record-group">
        <Cases
          cases={value.cases}
          held={value.inCase}
          about={contact.erased ? null : { contact: contact.id }}
          orders={value.orders}
        />
        <OtherTasks
          tasks={value.tasks}
          about={contact.erased ? null : { contact: contact.id }}
          helpers={value.helpers}
        />
      </div>
      {more}
      {active.role === 'owner' && !contact.erased && <Forget id={contact.id} name={contact.name} />}
    </div>
  );
}

function Forget({ id, name }: { id: string; name: string }) {
  const t = useText();
  const { busy, ask, run, post, notify } = useWorkspace();
  return (
    <div className="record-end">
      <button
        className="text danger-text"
        disabled={busy}
        onClick={() =>
          void ask({
            title: fill(t.forgetTitle, { name }),
            detail: t.forgetHelp,
            confirm: t.forgetConfirm,
          }).then((agreed) => {
            if (!agreed) return;
            void run(async () => {
              await post('/api/data', { action: 'forget', contact: id });
              notify('forgetStarted');
            });
          })
        }
      >
        <Icon name="trash" size={20} />
        {t.forgetCustomer}
      </button>
    </div>
  );
}
