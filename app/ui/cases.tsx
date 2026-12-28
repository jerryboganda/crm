'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import type { CaseStatus, CustomerCase } from '../../src/cases';
import type { Order } from '../../src/records';
import type { en } from '../language';
import { useChoices } from './choices';
import { orderNumber } from './claims';
import { localOf } from './clock';
import { useList } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page, Person } from './frame';
import { Icon, type IconName } from './icons';
import { SalesOnly } from './inbox';
import { LoadFault } from './load-fault';
import { serverNow } from './now';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { usePersonName, WhenFields, whenIn } from './tasks';
import { Segmented, State } from './toolbar';

const statuses: Record<CaseStatus, keyof typeof en> = {
  open: 'caseIsOpen',
  waiting: 'caseIsWaiting',
  closed: 'caseIsClosed',
};
const looks: Record<CaseStatus, { tone: 'off' | 'wait' | 'good'; icon: IconName }> = {
  open: { tone: 'off', icon: 'cases' },
  waiting: { tone: 'wait', icon: 'chat' },
  closed: { tone: 'good', icon: 'check' },
};
const views = {
  mine: { label: 'casesMine', none: 'casesMineNone' },
  open: { label: 'casesOpen', none: 'casesOpenNone' },
  closed: { label: 'casesClosed', none: 'casesClosedNone' },
} as const;
type View = keyof typeof views;

function useCategories() {
  const { locale } = usePreferences();
  const { snapshot } = useWorkspace();
  const all = snapshot.caseCategories.map(({ id, en, ar, hidden }) => ({
    id,
    hidden,
    name: locale === 'ar' ? ar : en,
  }));
  return { all, nameOf: (id: string) => all.find((one) => one.id === id)?.name ?? '' };
}

function useCaseChange() {
  const { post, refresh, notify } = useWorkspace();
  return async (action: object) => {
    await post('/api/cases', action);
    await refresh();
    notify('saved');
  };
}

const filled = (fields: FormData, name: string) => String(fields.get(name) ?? '').trim() || undefined;

function CategoryField({ chosen }: { chosen?: string }) {
  const t = useText();
  const { all } = useCategories();
  return (
    <label>
      {t.caseAbout}
      <select name="category" required defaultValue={chosen}>
        {all
          .filter(({ id, hidden }) => !hidden || id === chosen)
          .map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
      </select>
    </label>
  );
}

/** Anybody who answers customers can have a case, also without its chat. Finance is not among them. */
function OwnerField({ chosen, name }: { chosen: string | null; name?: string | null }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const nameOf = usePersonName();
  return (
    <label>
      {t.caseOwner}
      <select name="owner" defaultValue={chosen ?? ''}>
        <option value="">{t.nobody}</option>
        {/* A team hands over only among itself, and keeps whoever a manager of the whole business chose. */}
        {chosen && !snapshot.colleagues.some(({ user_id }) => user_id === chosen) && (
          <option value={chosen}>{name}</option>
        )}
        {snapshot.colleagues.map((person) => (
          <option key={person.user_id} value={person.user_id}>
            {person.user_id === snapshot.viewer ? t.me : nameOf(person)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Every case of one customer that this person may see, and why sales messages wait. */
export function Cases({
  cases,
  held,
  about,
  orders,
}: {
  cases: CustomerCase[];
  held: boolean;
  /** Null where nothing can be opened, such as for a customer who was erased. */
  about: { conversation: string } | { contact: string } | null;
  orders: Order[];
}) {
  const t = useText();
  const readOnly = useReadOnly();
  const [opening, setOpening] = useState(false);
  const open = cases.filter(({ status }) => status !== 'closed');
  const closed = cases.filter(({ status }) => status === 'closed');
  if (!cases.length && !held && (readOnly || !about)) return null;
  return (
    <section aria-label={t.cases}>
      <h3>{t.cases}</h3>
      {held && (
        <p className="held small">
          <Icon name="lock" size={18} />
          <span>{t.caseHolds}</span>
        </p>
      )}
      {open.map((one) => (
        <CaseCard key={one.id} one={one} />
      ))}
      {about && !readOnly && (
        <Fold label={t.caseOpen} icon="plus" open={opening} onToggle={setOpening}>
          {opening && <OpenForm about={about} orders={orders} onOpened={() => setOpening(false)} />}
        </Fold>
      )}
      {closed.length > 0 && (
        <details>
          <summary>{t.casesClosed}</summary>
          {closed.map((one) => (
            <CaseCard key={one.id} one={one} />
          ))}
        </details>
      )}
    </section>
  );
}

function OpenForm({ about, orders, onOpened }: { about: object; orders: Order[]; onOpened: () => void }) {
  const t = useText();
  const { snapshot, submit } = useWorkspace();
  const change = useCaseChange();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const ref = fields.get('ref');
          await change({
            action: 'open',
            ...(ref ? { ref } : about),
            category: fields.get('category'),
            note: fields.get('note'),
            due: whenIn(fields),
            owner: fields.get('owner') || null,
          });
          onOpened();
        })
      }
    >
      <CategoryField />
      <label>
        {t.caseWrong}
        <textarea name="note" rows={3} required maxLength={4000} dir="auto" />
      </label>
      {orders.length > 0 && (
        <label>
          {t.caseOrder}
          <select name="ref">
            <option value="">{t.caseNoOrder}</option>
            {orders.map(({ ref, name }) => (
              <option key={ref} value={ref}>
                {`${name} · ${orderNumber(ref)}`}
              </option>
            ))}
          </select>
        </label>
      )}
      <OwnerField chosen={snapshot.viewer} />
      <WhenFields label={t.caseWhen} />
      <div>
        <Save>{t.caseOpen}</Save>
      </div>
    </form>
  );
}

/** One case: what it is about, who has it, what was said last and what can be done now. */
function CaseCard({ one, listed }: { one: CustomerCase; listed?: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const { nameOf } = useCategories();
  const closed = one.status === 'closed';
  const late = !closed && Date.parse(one.due_at) < serverNow();
  const last = one.entries.find(({ note }) => note);
  const Heading = listed ? 'h2' : 'h4';
  return (
    <article className="case" aria-label={nameOf(one.category)}>
      <div className="case-head">
        {listed &&
          (one.open ? (
            <Link className="line-link" href={conversationLink(one.conversation, 'all')} prefetch={false}>
              <Person id={one.contact} name={one.customer} travels={false} />
            </Link>
          ) : (
            <Person id={one.contact} name={one.customer} travels={false} />
          ))}
        <Heading>{nameOf(one.category)}</Heading>
        <div className="case-states">
          {closed ? (
            <State tone="good">{fill(t.caseClosedAt, { time: date(one.closed_at!) })}</State>
          ) : (
            <>
              <State {...looks[one.status]}>{t[statuses[one.status]]}</State>
              <State tone={late ? 'bad' : 'off'} icon={late ? undefined : 'clock'}>
                {fill(late ? t.caseWasDue : t.caseDue, { time: date(one.due_at) })}
              </State>
            </>
          )}
        </div>
      </div>
      {one.late && <State tone="bad">{t.whyLate}</State>}
      {one.agent && <p className="small muted">{t.whyAgentCase}</p>}
      {last?.note && (
        <p className="reply-body" dir="auto">
          {last.note}
        </p>
      )}
      <p className="small muted">
        <span className={one.owner || closed ? undefined : 'unowned'}>
          <bdi>{one.owner ?? t.nobody}</bdi>
        </span>
        {one.order && (
          <>
            {' · '}
            <bdi>{one.order.name}</bdi> · {fill(t.orderNumber, { number: orderNumber(one.order.ref) })}
          </>
        )}
      </p>
      <div className="actions">
        {!readOnly && (closed ? <Reopen one={one} /> : <Steps one={one} />)}
        <Fold
          label={fill(t.caseHistory, { count: count(one.entries.length) })}
          icon="history"
          name={`case-${one.id}`}
        >
          <History entries={one.entries} />
        </Fold>
      </div>
    </article>
  );
}

function Steps({ one }: { one: CustomerCase }) {
  const t = useText();
  return (
    <>
      <NoteForm one={one} status="closed" label={t.caseClose} question={t.caseHow} icon="check" leads />
      <Closing one={one} label={t.caseUpdate} icon="edit">
        {(done) => <UpdateForm one={one} onSaved={done} />}
      </Closing>
    </>
  );
}

/** Sends only what was changed here, so what a colleague changed since the form opened stands. */
function UpdateForm({ one, onSaved }: { one: CustomerCase; onSaved: () => void }) {
  const t = useText();
  const { active, submit } = useWorkspace();
  const change = useCaseChange();
  const [was] = useState(one);
  const due = localOf(was.due_at, active.time_zone);
  const before: Record<string, string> = {
    status: was.status,
    category: was.category,
    owner: was.owner_id ?? '',
    due,
  };
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const changed = Object.keys(before)
            .filter((name) => fields.get(name) !== before[name])
            .map((name) => [name, fields.get(name) || null]);
          await change({
            action: 'update',
            case: one.id,
            note: filled(fields, 'note'),
            ...Object.fromEntries(changed),
          });
          onSaved();
        })
      }
    >
      <label>
        {t.caseNew}
        <textarea name="note" rows={3} maxLength={4000} dir="auto" />
      </label>
      <div className="pairs">
        <label>
          {t.caseStatus}
          <select name="status" defaultValue={was.status}>
            <option value="open">{t.caseIsOpen}</option>
            <option value="waiting">{t.caseIsWaiting}</option>
          </select>
        </label>
        <OwnerField chosen={was.owner_id} name={was.owner} />
        <label>
          {t.caseWhen}
          <input name="due" type="datetime-local" required defaultValue={due} />
        </label>
        <CategoryField chosen={was.category} />
      </div>
      <div>
        <Save>{t.caseSave}</Save>
      </div>
    </form>
  );
}

const Reopen = ({ one }: { one: CustomerCase }) => {
  const t = useText();
  return <NoteForm one={one} status="open" label={t.caseReopen} question={t.caseWhyAgain} icon="undo" />;
};

/** Closing a case says how it ended, and opening it again says why. */
function NoteForm({
  one,
  status,
  question,
  ...look
}: {
  one: CustomerCase;
  status: CaseStatus;
  question: string;
  label: string;
  icon: IconName;
  leads?: boolean;
}) {
  const { submit } = useWorkspace();
  const change = useCaseChange();
  return (
    <Closing one={one} {...look}>
      {(done) => (
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              await change({ action: 'update', case: one.id, status, note: fields.get('note') });
              done();
            })
          }
        >
          <label>
            {question}
            <textarea name="note" rows={2} required maxLength={4000} dir="auto" />
          </label>
          <div>
            <Save>{look.label}</Save>
          </div>
        </form>
      )}
    </Closing>
  );
}

/** One step of a case. Of the steps of one case only the last opened shows its form. */
function Closing({
  one,
  label,
  icon,
  leads,
  children,
}: {
  one: CustomerCase;
  label: string;
  icon: IconName;
  leads?: boolean;
  children: (done: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Fold
      label={label}
      icon={icon}
      name={`case-${one.id}`}
      className={leads ? 'leads' : ''}
      open={open}
      onToggle={setOpen}
    >
      {open && children(() => setOpen(false))}
    </Fold>
  );
}

function History({ entries }: { entries: CustomerCase['entries'] }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { nameOf } = useCategories();
  return (
    <ul className="lines small">
      {entries.map(({ id, at, by, note, changes }) => {
        const said = (words: string, pair: [string, string]) => fill(words, { from: pair[0], to: pair[1] });
        const { status, owner, due, category } = changes;
        return (
          <li key={id} className="stack tight">
            {note && (
              <span className="reply-body">
                <bdi>{note}</bdi>
              </span>
            )}
            {status && (
              <span>{said(t.caseChangedStatus, [t[statuses[status[0]]], t[statuses[status[1]]]])}</span>
            )}
            {owner && <span>{said(t.taskNewOwner, [owner[0] ?? t.nobody, owner[1] ?? t.nobody])}</span>}
            {due && <span>{said(t.taskNewDate, [date(due[0]), date(due[1])])}</span>}
            {category && <span>{said(t.caseChangedAbout, [nameOf(category[0]), nameOf(category[1])])}</span>}
            <span className="muted">
              <bdi>{by ?? t.caseByApp}</bdi> · {date(at)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Coming here is reading that a case was given to you. */
function useReadCases() {
  const { snapshot, post, refresh } = useWorkspace();
  const waiting = snapshot.notices.some(({ kind }) => kind === 'case');
  useEffect(() => {
    if (!waiting) return;
    void post('/api/workspace', { action: 'read-notices', kind: 'case' })
      .then(() => refresh())
      .catch(() => {});
  }, [waiting, post, refresh]);
}

export function CasesPage() {
  const { active } = useWorkspace();
  return active.role === 'finance' ? <SalesOnly page="cases" /> : <CaseList />;
}

function CaseList() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const { chosen, choose } = useChoices(['view']);
  const view: View = chosen.view in views ? (chosen.view as View) : 'mine';
  const list = useList<CustomerCase>(`/api/cases?view=${view}`);
  useReadCases();
  return (
    <Page title={t.cases} note={t.casesHelp}>
      <div className="stack tight">
        <Segmented
          label={t.view}
          value={view}
          options={(Object.keys(views) as View[]).map((name) => ({
            value: name,
            label: t[views[name].label],
            count: name === 'mine' ? snapshot.cases.count || undefined : undefined,
          }))}
          onChange={(name) => choose({ view: name === 'mine' ? '' : name })}
        />
        {view === 'mine' && <p className="hint">{t.casesMineHelp}</p>}
      </div>
      {list.failed && <LoadFault label={t.casesLoadError} onRetry={list.retry} />}
      {!list.rows && !list.failed && <Skeleton rows={3} label={t.loading} />}
      {list.rows?.length === 0 && (
        <Empty
          icon="cases"
          title={t[views[view].none]}
          action={
            view !== 'closed' && (
              <Link className="button quiet" href="/inbox">
                {t.openInbox}
              </Link>
            )
          }
        />
      )}
      {list.rows && (
        <ul className="case-list">
          <AnimatePresence initial={false}>
            {list.rows.map((one) => (
              <m.li
                key={one.id}
                className="panel"
                layout="position"
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <CaseCard one={one} listed />
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {list.more && (
        <div>
          <button className="quiet" disabled={list.busy} onClick={() => void list.showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
    </Page>
  );
}
