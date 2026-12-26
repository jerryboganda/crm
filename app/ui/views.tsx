'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { View, Views as Found } from '../../src/view-history';
import { keepViews, viewKinds } from '../../src/views';
import { useChoices } from './choices';
import { useList } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const choices = ['person', 'kind', 'customer', 'from', 'through'] as const;
const lengths = [1, 3, 6, 12, 24];

function What({ view }: { view: View }) {
  const t = useText();
  const { kind, list, file, export: made } = view;
  if (list) return fill(t.sawList, { list: t[`list_${list}`] });
  if (kind === 'export') return made === 'business' ? t.sawBusiness : t.sawExport;
  const name = `\u2068${view.about ?? t.sawGone}\u2069`;
  if (kind === 'file') return fill(t.sawFile, { name, file: `\u2068${file ?? t.sawGone}\u2069` });
  return fill(kind === 'customer' ? t.sawCustomer : t.sawConversation, { name });
}

export function Views() {
  const t = useText();
  const { active } = useWorkspace();
  const { locale } = usePreferences();
  const { chosen, choose } = useChoices(choices);
  const query = new URLSearchParams(Object.entries(chosen).filter(([, value]) => value));
  const { page, rows, more, busy, failed, retry, showMore } = useList<View, Found>(`/api/views?${query}`);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: active.time_zone });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone });
  const days = Map.groupBy(rows ?? [], ({ at }) => day.format(new Date(at)));
  return (
    <Page title={t.viewsTitle} note={t.viewsHelp}>
      {chosen.customer && page?.customer && (
        <p>
          {fill(t.viewsCustomer, { name: `\u2068${page.customer}\u2069` })}{' '}
          <button className="text" onClick={() => choose({ customer: '' })}>
            {t.viewsCustomerAll}
          </button>
        </p>
      )}
      <div className="fields">
        <label>
          {t.viewsPerson}
          <select value={chosen.person} onChange={(event) => choose({ person: event.target.value })}>
            <option value="">{t.anyone}</option>
            {(page?.people ?? []).map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            <option value="programs">{t.viewsPrograms}</option>
            <option value="support">{t.bySupport}</option>
          </select>
        </label>
        <label>
          {t.viewsKind}
          <select value={chosen.kind} onChange={(event) => choose({ kind: event.target.value })}>
            <option value="">{t.viewsAnyKind}</option>
            {viewKinds.map((kind) => (
              <option key={kind} value={kind}>
                {t[`view_${kind}`]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.viewsFrom}
          <input
            type="date"
            dir="ltr"
            value={chosen.from}
            max={chosen.through || undefined}
            onChange={(event) => choose({ from: event.target.value })}
          />
        </label>
        <label>
          {t.viewsThrough}
          <input
            type="date"
            dir="ltr"
            value={chosen.through}
            min={chosen.from || undefined}
            onChange={(event) => choose({ through: event.target.value })}
          />
        </label>
      </div>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.viewsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!rows && !failed && <ThreadLoader label={t.loading} />}
      {rows?.length === 0 && <p className="muted">{t.viewsNone}</p>}
      {[...days].map(([name, views]) => (
        <section className="section" key={name}>
          <h2>{name}</h2>
          <ul className="lines">
            {views.map((view) => {
              const { id, at, by, person, program, customer, chat } = view;
              const link = chat ? conversationLink(chat) : customer && `/customers/${customer}`;
              return (
                <li className="line" key={id}>
                  <span>
                    <strong>
                      <bdi>
                        {by === 'person' ? person : by === 'program' ? (program ?? t.byProgram) : t.bySupport}
                      </bdi>
                    </strong>
                    <br />
                    <span className="small muted">
                      <What view={view} />
                      {link && (
                        <>
                          {' · '}
                          <Link href={link}>{chat ? t.activityChat : t.activityCustomer}</Link>
                        </>
                      )}
                    </span>
                  </span>
                  <time className="small muted" dateTime={at}>
                    {time.format(new Date(at))}
                  </time>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {more && (
        <div>
          <button className="quiet" disabled={busy} onClick={() => void showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
      {page && <Keep months={page.months} />}
    </Page>
  );
}

/** The list says where staff have been, so it always has an end. */
function Keep({ months }: { months: number }) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, run, post, ask, refresh, notify } = useWorkspace();
  const [chosen, setChosen] = useState(months);
  const long = new Intl.NumberFormat(locale, { style: 'unit', unit: 'month', unitDisplay: 'long' });
  const offered = [...new Set([...lengths, months])]
    .filter((length) => length >= keepViews.least && length <= keepViews.most)
    .sort((a, b) => a - b);
  const save = async () => {
    const agreed =
      chosen >= months ||
      (await ask({ title: t.viewsKeep, detail: t.viewsKeepConfirm, confirm: t.viewsKeepGo }));
    if (!agreed) return;
    await run(async () => {
      await post('/api/views', { action: 'keep', months: chosen });
      await refresh();
      notify('saved');
    });
  };
  return (
    <form
      className="section"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2>{t.viewsKeep}</h2>
      <p className="muted">{t.viewsKeepHelp}</p>
      <label>
        {t.viewsKeepMonths}
        <select value={chosen} onChange={(event) => setChosen(Number(event.target.value))}>
          {offered.map((length) => (
            <option key={length} value={length}>
              {long.format(length)}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button className="primary" disabled={busy}>
          {t.saveFlow}
        </button>
      </div>
    </form>
  );
}
