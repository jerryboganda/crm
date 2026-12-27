'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { CustomFields, FieldFilter } from '../../src/custom-fields';
import type { ContactRecord, ContactRow, HistoryEvent } from '../../src/records';
import type { en } from '../language';
import { settledStages } from '../stages';
import { LinkedAccounts } from './accounts';
import { ConsentByChat } from './consent';
import { ContactCard } from './contact';
import { FieldFilters, fieldsPath } from './custom-fields';
import { useList, useRecord } from './data';
import { DealFacts } from './deal-facts';
import { Export } from './export';
import { Stage } from './deals';
import { Cases } from './cases';
import { HowTheyFoundUs } from './heard';
import { SalesOnly } from './inbox';
import { ContactLabels, LabelChips, LabelFilter } from './labels';
import { Page, Person } from './frame';
import { OrderCard } from './order-card';
import { fill, useChannelName, useText } from './preferences';
import { conversationLink } from './queue';
import { SamePeople, SamePerson } from './same-person';
import { useFormats, useWorkspace } from './session';
import { OtherTasks } from './tasks';
import { ThreadLine, ThreadLoader } from './thread-line';

export function Customers() {
  const { active } = useWorkspace();
  return active.role === 'finance' ? <SalesOnly /> : <CustomerList />;
}

function CustomerList() {
  const t = useText();
  const channelName = useChannelName();
  const { active, cache } = useWorkspace();
  const { date } = useFormats(active.time_zone);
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

  return (
    <Page title={t.customers}>
      <SamePeople />
      <div className="fields">
        <label>
          {t.searchCustomers}
          <input
            type="search"
            maxLength={140}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <LabelFilter chosen={label} onChange={setLabel} />
      </div>
      {(chosen.length > 0 || fields?.rows.some(({ archived }) => !archived)) && (
        <details>
          <summary>
            {t.customersNarrow}
            {chosen.length > 0 && ` (${count(chosen.length)})`}
          </summary>
          <div className="stack">
            <FieldFilters key={cleared} chosen={chosen} onChange={setChosen} />
            {chosen.length > 0 && (
              <div>
                <button className="quiet" onClick={clear}>
                  {t.customersShowAll}
                </button>
              </div>
            )}
          </div>
        </details>
      )}
      <Export kind="customers" query={query} />
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.recordError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!rows && !failed && <ThreadLoader label={t.customersLoading} />}
      {rows && rows.length > 0 && (
        <ul className="lines" aria-label={t.customers}>
          {rows.map((row) => {
            cache.set(`name:${row.id}`, row.name);
            return (
              <m.li layout="position" key={row.id}>
                <Link className="line" href={`/customers/${row.id}`} prefetch={false}>
                  <span className="stack tight">
                    <Person id={row.id} name={row.name} travels />
                    <span className="small muted">
                      {row.channels.map(channelName).join(' · ')}
                      {row.phone && (
                        <>
                          {' · '}
                          <bdi dir="ltr">{row.phone}</bdi>
                        </>
                      )}
                    </span>
                    <LabelChips labels={row.labels} />
                  </span>
                  <time className="small muted" dateTime={row.at}>
                    {date(row.at)}
                  </time>
                </Link>
              </m.li>
            );
          })}
        </ul>
      )}
      {rows?.length === 0 &&
        (narrowed ? (
          <div className="stack tight">
            <p className="muted">{t.customersNoMatch}</p>
            <button className="quiet" onClick={clear}>
              {filtered ? t.customersShowAll : t.clearSearch}
            </button>
          </div>
        ) : (
          <p className="muted">{t.customersEmpty}</p>
        ))}
      {more && (
        <button className="quiet" disabled={busy} onClick={() => void showMore()}>
          {t.showMore}
        </button>
      )}
    </Page>
  );
}

const events: Record<HistoryEvent['kind'], keyof typeof en> = {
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

export function Customer({ id }: { id: string }) {
  const t = useText();
  const channelName = useChannelName();
  const { active, cache } = useWorkspace();
  const { date, money } = useFormats(active.time_zone);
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
      <section className="panel stack" role="alert">
        <h1>{t.recordMissing}</h1>
        <p>{t.recordMissingHelp}</p>
        <Link href="/customers">{t.backToCustomers}</Link>
      </section>
    );
  return (
    <div className="page">
      <Link className="line-link" href="/customers">
        {t.backToCustomers}
      </Link>
      {name && (
        <h1>
          <Person id={id} name={name} travels />
        </h1>
      )}
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.recordError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && <ContactLabels contact={value.contact} began={began} heading="h2" />}
      {value && (
        <div className="customer">
          <div className="stack">
            <h2>{t.history}</h2>
            {value.history.length === 0 && <p className="muted">{t.noHistory}</p>}
            <ol className="history">
              {value.history.map((event) => {
                const label =
                  event.kind === 'active' && active.completion_stage === 'Fulfilled'
                    ? t.eventDelivered
                    : t[events[event.kind]];
                return (
                  <li key={event.id} data-kind={event.kind}>
                    <Link href={conversationLink(event.conversation, 'all', event.opportunity)}>
                      {fill(label, {
                        name: event.kind === 'enquiry' ? channelName(event.name) : event.name,
                      })}
                    </Link>
                    <p className="small muted">
                      <time dateTime={event.at}>{date(event.at)}</time>
                      {event.amount !== null && event.currency && (
                        <>
                          {' · '}
                          <bdi>{money(event.amount, event.currency)}</bdi>
                        </>
                      )}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="context">
            {value.opportunities.length > 0 && (
              <section aria-label={t.offers}>
                <h3>{t.offers}</h3>
                {value.opportunities.map((deal) => (
                  <article className="deal" key={deal.id} aria-label={deal.name}>
                    <div className="deal-head">
                      <h4>
                        <Link href={conversationLink(deal.conversation_id, 'all', deal.id)}>{deal.name}</Link>
                      </h4>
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
            )}
            <Cases
              cases={value.cases}
              held={value.inCase}
              about={value.contact.erased ? null : { contact: id }}
              orders={value.orders}
            />
            <OtherTasks
              tasks={value.tasks}
              about={value.contact.erased ? null : { contact: value.contact.id }}
              helpers={value.helpers}
            />
            <ContactCard contact={value.contact} />
            <SamePerson contact={value.contact} />
            {value.site && (
              <LinkedAccounts contact={value.contact} accounts={value.accounts} deals={value.opportunities} />
            )}
            {!value.contact.erased && (
              <HowTheyFoundUs heard={value.heard} conversation={value.contact.conversations[0]?.id} />
            )}
            {active.role === 'owner' && (
              <p>
                <Link href={`/settings/views?customer=${value.contact.id}`} className="line-link">
                  {t.viewsOfCustomer}
                </Link>
              </p>
            )}
            <section aria-label={t.conversations}>
              <h3>{t.conversations}</h3>
              <ul className="lines">
                {value.contact.conversations.map((row) => (
                  <li key={row.id}>
                    <Link className="line" href={`/inbox/${row.id}`}>
                      <span className="stack tight">
                        <strong>{channelName(row.channel)}</strong>
                        <span className="small muted">
                          <bdi>{row.subject ?? row.preview}</bdi>
                        </span>
                        <time className="small muted" dateTime={row.at}>
                          {date(row.at)}
                        </time>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
            {!value.contact.erased && <ConsentByChat chats={value.contact.conversations} />}
            {active.role === 'owner' && !value.contact.erased && (
              <Forget id={value.contact.id} name={value.contact.name} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Forget({ id, name }: { id: string; name: string }) {
  const t = useText();
  const { busy, ask, run, post, notify } = useWorkspace();
  return (
    <div>
      <button
        className="danger"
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
        {t.forgetCustomer}
      </button>
    </div>
  );
}
