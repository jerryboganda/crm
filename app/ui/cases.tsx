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
import { Page, Person } from './frame';
import { SalesOnly } from './inbox';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';
import { usePersonName, WhenFields, whenIn } from './tasks';
import { ThreadLoader } from './thread-line';

const statuses: Record<CaseStatus, keyof typeof en> = {
  open: 'caseIsOpen',
  waiting: 'caseIsWaiting',
  closed: 'caseIsClosed',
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
      {held && <p className="small unowned">{t.caseHolds}</p>}
      {open.map((one) => (
        <CaseCard key={one.id} one={one} />
      ))}
      {about && !readOnly && (
        <details open={opening} onToggle={(event) => setOpening(event.currentTarget.open)}>
          <summary>{t.caseOpen}</summary>
          {opening && <OpenForm about={about} orders={orders} onOpened={() => setOpening(false)} />}
        </details>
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
  const { snapshot, busy, submit } = useWorkspace();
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
        <button className="primary" disabled={busy}>
          {t.caseOpen}
        </button>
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
  const late = !closed && Date.parse(one.due_at) < Date.now();
  const last = one.entries.find(({ note }) => note);
  const Heading = listed ? 'h2' : 'h4';
  return (
    <article className="case" aria-label={nameOf(one.category)}>
      <div className="deal-head">
        <Heading>{nameOf(one.category)}</Heading>
        <span className="small">{t[statuses[one.status]]}</span>
      </div>
      {listed &&
        (one.open ? (
          <Link
            className="line-link"
            href={conversationLink(one.conversation, 'all')}
            prefetch={false}
            dir="auto"
          >
            <Person id={one.contact} name={one.customer} travels={false} />
          </Link>
        ) : (
          <Person id={one.contact} name={one.customer} travels={false} />
        ))}
      {one.late && <p>{t.whyLate}</p>}
      {last?.note && (
        <p className="reply-body" dir="auto">
          {last.note}
        </p>
      )}
      <p className="small muted">
        <span className={one.owner || closed ? undefined : 'unowned'}>
          <bdi>{one.owner ?? t.nobody}</bdi>
        </span>
        {' · '}
        <span className={late ? 'is-late' : undefined}>
          {closed
            ? fill(t.caseClosedAt, { time: date(one.closed_at!) })
            : fill(late ? t.caseWasDue : t.caseDue, { time: date(one.due_at) })}
        </span>
        {one.order && (
          <>
            {' · '}
            <bdi>{one.order.name}</bdi> · {fill(t.orderNumber, { number: orderNumber(one.order.ref) })}
          </>
        )}
      </p>
      {!readOnly && (closed ? <Reopen one={one} /> : <Steps one={one} />)}
      <details>
        <summary>{fill(t.caseHistory, { count: count(one.entries.length) })}</summary>
        <History entries={one.entries} />
      </details>
    </article>
  );
}

function Steps({ one }: { one: CustomerCase }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const change = useCaseChange();
  return (
    <>
      {/* Saved, it closes. News from a colleague leaves the words somebody is writing alone. */}
      <Closing label={t.caseUpdate}>
        {(done) => (
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, async (fields) => {
                const due = String(fields.get('due'));
                await change({
                  action: 'update',
                  case: one.id,
                  note: filled(fields, 'note'),
                  status: fields.get('status'),
                  category: fields.get('category'),
                  owner: fields.get('owner') || null,
                  ...(due !== localOf(one.due_at, active.time_zone) && { due }),
                });
                done();
              })
            }
          >
            <label>
              {t.caseNew}
              <textarea name="note" rows={3} maxLength={4000} dir="auto" />
            </label>
            <label>
              {t.caseStatus}
              <select name="status" defaultValue={one.status}>
                <option value="open">{t.caseIsOpen}</option>
                <option value="waiting">{t.caseIsWaiting}</option>
              </select>
            </label>
            <OwnerField chosen={one.owner_id} name={one.owner} />
            <label>
              {t.caseWhen}
              <input
                name="due"
                type="datetime-local"
                required
                defaultValue={localOf(one.due_at, active.time_zone)}
              />
            </label>
            <CategoryField chosen={one.category} />
            <div>
              <button className="primary" disabled={busy}>
                {t.caseSave}
              </button>
            </div>
          </form>
        )}
      </Closing>
      <NoteForm one={one} status="closed" label={t.caseClose} question={t.caseHow} />
    </>
  );
}

const Reopen = ({ one }: { one: CustomerCase }) => {
  const t = useText();
  return <NoteForm one={one} status="open" label={t.caseReopen} question={t.caseWhyAgain} />;
};

/** Closing a case says how it ended, and opening it again says why. */
function NoteForm({
  one,
  status,
  label,
  question,
}: {
  one: CustomerCase;
  status: CaseStatus;
  label: string;
  question: string;
}) {
  const { busy, submit } = useWorkspace();
  const change = useCaseChange();
  return (
    <Closing label={label}>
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
            <button className="primary" disabled={busy}>
              {label}
            </button>
          </div>
        </form>
      )}
    </Closing>
  );
}

function Closing({ label, children }: { label: string; children: (done: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open && children(() => setOpen(false))}
    </details>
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
  return active.role === 'finance' ? <SalesOnly /> : <CaseList />;
}

function CaseList() {
  const t = useText();
  const { chosen, choose } = useChoices(['view']);
  const view: View = chosen.view in views ? (chosen.view as View) : 'mine';
  const list = useList<CustomerCase>(`/api/cases?view=${view}`);
  useReadCases();
  return (
    <Page title={t.cases} note={t.casesHelp}>
      <div className="switch is-fitted" role="group" aria-label={t.view}>
        {(Object.keys(views) as View[]).map((name) => (
          <button
            key={name}
            aria-pressed={view === name}
            onClick={() => choose({ view: name === 'mine' ? '' : name })}
          >
            {t[views[name].label]}
          </button>
        ))}
      </div>
      {view === 'mine' && <p className="hint">{t.casesMineHelp}</p>}
      {list.failed && (
        <div role="alert" className="row">
          <p>{t.casesLoadError}</p>
          <button className="quiet" onClick={list.retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!list.rows && !list.failed && <ThreadLoader label={t.loading} />}
      {list.rows?.length === 0 && <p>{t[views[view].none]}</p>}
      {list.rows && (
        <ul className="reviews">
          <AnimatePresence initial={false}>
            {list.rows.map((one) => (
              <m.li key={one.id} className="panel" layout="position" exit={{ opacity: 0 }}>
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
