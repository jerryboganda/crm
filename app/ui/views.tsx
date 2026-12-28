'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { View, Views as Found } from '../../src/view-history';
import { keepViews, viewKinds } from '../../src/views';
import { useChoices } from './choices';
import { useList } from './data';
import { DayList } from './day-list';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { useHeld } from './held';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { Save } from './save';
import { useWorkspace } from './session';

const choices = ['person', 'kind', 'customer', 'from', 'through'] as const;
const lengths = [1, 3, 6, 12, 24];
const kindIcons: Record<View['kind'], IconName> = {
  customer: 'user',
  conversation: 'chat',
  file: 'file',
  export: 'download',
  list: 'customers',
};
/** A program or somebody from support is the news, more than what was opened. */
const iconOf = ({ by, kind }: View): IconName =>
  by === 'program' ? 'code' : by === 'support' ? 'shield' : kindIcons[kind];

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
  const { page: fresh, more, busy, failed, retry, showMore } = useList<View, Found>(`/api/views?${query}`);
  const { value: page, old } = useHeld(fresh);
  const rows = page?.rows;
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone });
  return (
    <Page title={t.viewsTitle} note={t.viewsHelp}>
      {chosen.customer && page?.customer && (
        <p className="row">
          <Icon name="user" size={20} />
          {fill(t.viewsCustomer, { name: `\u2068${page.customer}\u2069` })}{' '}
          <button className="text" onClick={() => choose({ customer: '' })}>
            {t.viewsCustomerAll}
          </button>
        </p>
      )}
      <div className="fields log-filters">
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
      {failed && <LoadFault label={t.viewsError} onRetry={retry} />}
      {!rows && !failed && <Skeleton rows={6} label={t.loading} />}
      {rows?.length === 0 &&
        !failed &&
        (Object.values(chosen).some(Boolean) ? (
          <Empty
            icon="filter"
            title={t.viewsNone}
            action={
              <button
                className="quiet"
                onClick={() => choose({ person: '', kind: '', customer: '', from: '', through: '' })}
              >
                {t.clearChoices}
              </button>
            }
          />
        ) : (
          <Empty icon="eye" title={t.viewsEmpty} />
        ))}
      {!!rows?.length && !(old && failed) && (
        <div className={old ? 'is-old' : undefined} aria-busy={old}>
          <DayList rows={rows} at={({ at }) => at} timeZone={active.time_zone}>
            {(view) => {
              const { id, at, by, person, program, customer, chat } = view;
              const link = chat ? conversationLink(chat) : customer && `/customers/${customer}`;
              return (
                <li className="line log-line" key={id}>
                  <Icon name={iconOf(view)} size={20} />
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
            }}
          </DayList>
        </div>
      )}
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
  const { run, post, ask, refresh, notify } = useWorkspace();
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
      className="panel stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="stack tight">
        <PanelHead icon="clock" title={t.viewsKeep} />
        <p className="muted">{t.viewsKeepHelp}</p>
      </div>
      <label className="short">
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
        <Save>{t.saveFlow}</Save>
      </div>
    </form>
  );
}
