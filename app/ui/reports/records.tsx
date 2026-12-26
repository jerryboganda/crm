'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { Age } from '../../../src/reports/facts';
import type { Measure, RecordPage, ReportRecord, WaitBand } from '../../../src/reports/records';
import {
  ageLabels,
  countedNow,
  journeyLabels,
  lossReasons,
  measureLabels,
  recordReasons,
  waitLabels,
} from '../../../src/reports/words';
import type { Journey } from '../../../src/reports/filters';
import { useList } from '../data';
import { Export } from '../export';
import { Page } from '../frame';
import { fill, useText } from '../preferences';
import { conversationLink } from '../queue';
import { useFormats, useWorkspace } from '../session';
import { useReadOnly } from '../support';
import { usePersonName } from '../tasks';
import { ThreadLoader } from '../thread-line';
import { useStages } from '../use-stages';
import { useDays, useFamily, useFilterLists } from './frame';

const absences = { left: 'personLeft', off: 'personOffShift', away: 'personAway' } as const;
const reports = ['team', 'campaigns', 'stalled', 'losses'];
/** Follow-ups that can be given to somebody else from here. */
const tasks: Measure[] = ['followups', 'overdue', 'planned', 'unowned'];
/** The server gives this many away at once. */
const most = 100;

export function RecordList() {
  const t = useText();
  const { active } = useWorkspace();
  const params = useSearchParams();
  const measure = params.get('measure') ?? '';
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.overview}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return Object.hasOwn(measureLabels, measure) ? (
    <Records key={params.toString()} measure={measure as Measure} params={params} />
  ) : (
    <Page title={t.overview}>
      <p>{t.recNone}</p>
      <Link className="line-link" href="/overview">
        {t.recBack}
      </Link>
    </Page>
  );
}

function Records({ measure, params }: { measure: Measure; params: URLSearchParams }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const day = useDays();
  const lists = useFilterLists();
  const asked = new URLSearchParams(params);
  asked.delete('back');
  const list = useList<ReportRecord, RecordPage>(`/api/reports/records?${asked}`);
  const { page, rows } = list;
  const { nameOf, all } = useStages();
  const readOnly = useReadOnly();
  const [chosen, setChosen] = useState<string[]>([]);
  const movable = tasks.includes(measure) && !readOnly;
  // A follow-up that somebody finished meanwhile leaves the choice as well as the list.
  const ready = rows?.filter(({ reason }) => movable && reason === 'scheduled').map(({ id }) => id) ?? [];
  const picked = chosen.filter((id) => ready.includes(id));

  const back = params.get('back') ?? '';
  const [from, through] = [params.get('from'), params.get('through')];
  const kept = new URLSearchParams();
  if (from && through)
    for (const [name, value] of Object.entries({ days: 'own', from, through })) kept.set(name, value);
  const reason = params.get('reason');
  const [item, came, stage, age, waited] = ['item', 'came', 'stage', 'age', 'waited'].map((name) =>
    params.get(name),
  );
  const atStage = all.find(({ id }) => id === stage);
  const applied = [
    ...lists.flatMap(({ name, label, options }) => {
      const value = params.get(name);
      const known = options.find(([id]) => id === value)?.[1];
      // A channel is stored by its name. Anything else is an id, which says nothing to a reader.
      return value ? [[t[label], known ?? (name === 'channel' ? value : t.repGone)]] : [];
    }),
    ...(item ? [[t.repByItem, item === 'none' ? t.repNoItem : (page?.about.item ?? '')]] : []),
    ...(came ? [[t.repCampaign, came === 'none' ? t.repNoCampaign : (page?.about.came ?? '')]] : []),
    ...(params.get('unit') ? [[t.costUnit, page?.about.unit ?? '']] : []),
    ...(stage
      ? [
          [
            measure === 'lost' ? t.repLostFrom : t.repByStage,
            stage === 'none' ? t.repNoStage : atStage ? nameOf(stage, atStage.kind) : '',
          ],
        ]
      : []),
    ...(age && Object.hasOwn(ageLabels, age) ? [[t.repAge, t[ageLabels[age as Age]]]] : []),
    ...(waited && Object.hasOwn(waitLabels, waited) ? [[t.repWait, t[waitLabels[waited as WaitBand]]]] : []),
    ...(['first', 'last'] as const).flatMap((end) => {
      const journey = params.get(end);
      return journey && Object.hasOwn(journeyLabels, journey)
        ? [[t[end === 'first' ? 'attFirst' : 'attLast'], t[journeyLabels[journey as Journey]]]]
        : [];
    }),
    ...(reason ? [[t.lossReason, lossReasons[reason] ? t[lossReasons[reason]] : reason]] : []),
    ...(params.get('currency') ? [[t.repCurrency, params.get('currency')!]] : []),
  ].filter(([, value]) => value);

  return (
    <Page
      title={t[measureLabels[measure]]}
      note={
        !countedNow.includes(measure) &&
        from &&
        through &&
        fill(t.repSpan, { from: day(from), through: day(through) })
      }
      actions={
        <Link className="line-link" href={`/overview${reports.includes(back) ? `/${back}` : ''}?${kept}`}>
          {t.recBack}
        </Link>
      }
    >
      {applied.length > 0 && (
        <dl className="facts">
          {applied.map(([label, value]) => (
            <div key={label} className="contents">
              <dt>{label}</dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <Export kind="records" query={asked} />
      {list.failed && (
        <div role="alert" className="row">
          <p>{t.repLoadError}</p>
          <button className="quiet" onClick={list.retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!rows && !list.failed && <ThreadLoader label={t.loading} />}
      {page && rows && (
        <section className="section" aria-label={t[measureLabels[measure]]}>
          {rows.length ? (
            <>
              <p className="muted">{fill(t.recTotal, { count: count(page.total) })}</p>
              {ready.length > 0 && (
                <GiveAway
                  picked={picked}
                  helpers={rows.filter(({ id }) => picked.includes(id)).map(({ helpers = [] }) => helpers)}
                  all={picked.length === Math.min(ready.length, most)}
                  onAll={(every) => setChosen(every ? ready.slice(0, most) : [])}
                  onDone={() => setChosen([])}
                />
              )}
              <ul className="lines">
                {rows.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    list={asked.toString()}
                    measure={measure}
                    chosen={ready.includes(row.id) ? picked.includes(row.id) : undefined}
                    full={picked.length >= most}
                    onChoose={(on) =>
                      setChosen(on ? [...picked, row.id] : picked.filter((id) => id !== row.id))
                    }
                  />
                ))}
              </ul>
            </>
          ) : (
            <p className="muted">{t.recNone}</p>
          )}
          {list.more && (
            <div>
              <button className="quiet" disabled={list.busy} onClick={() => void list.showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
        </section>
      )}
    </Page>
  );
}

/** Gives the chosen follow-ups to one person, all of them or none. */
function GiveAway({
  picked,
  helpers,
  all,
  onAll,
  onDone,
}: {
  picked: string[];
  /** For each of them, who can open its conversation. */
  helpers: string[][];
  all: boolean;
  onAll: (every: boolean) => void;
  onDone: () => void;
}) {
  const t = useText();
  const { active, snapshot, busy, submit, post, refresh, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const nameOf = usePersonName();
  const people = snapshot.colleagues.filter(({ user_id }) => helpers.every((one) => one.includes(user_id)));
  return (
    <form
      className="stack tight"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await post('/api/workspace', {
            action: 'reassign-tasks',
            tasks: picked,
            to: fields.get('to'),
            reason: fields.get('reason'),
          });
          onDone();
          await refresh();
          notify('recGiven');
        })
      }
    >
      <label className="toggle">
        <input type="checkbox" checked={all} onChange={(event) => onAll(event.target.checked)} />
        {t.recChooseAll}
      </label>
      {picked.length > 0 && (
        <>
          <p className="small muted" aria-live="polite">
            {fill(t.recChosen, { count: count(picked.length) })}
          </p>
          {people.length ? (
            <>
              <div className="fields">
                <label>
                  {t.dealGiveTo}
                  <select name="to" required defaultValue="">
                    <option value="">{t.chooseColleague}</option>
                    {people.map((person) => (
                      <option key={person.user_id} value={person.user_id}>
                        {nameOf(person)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t.taskWhyMove}
                  <input name="reason" required maxLength={400} dir="auto" />
                </label>
              </div>
              <div>
                <button className="primary" disabled={busy}>
                  {t.recGive}
                </button>
              </div>
            </>
          ) : (
            <p role="status">{t.recNobody}</p>
          )}
        </>
      )}
    </form>
  );
}

function Row({
  row,
  list,
  measure,
  chosen,
  full,
  onChoose,
}: {
  row: ReportRecord;
  /** What this list was asked for, so that the evidence of an order leads back to it. */
  list: string;
  measure: Measure;
  /** Undefined on a row that cannot be given to anybody. */
  chosen?: boolean;
  full: boolean;
  onChoose: (on: boolean) => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, money, wait } = useFormats(active.time_zone);
  const family = useFamily();
  const { nameOf } = useStages();
  const { lost } = row;
  // Without this, the list of lost deals said why each was lost and not what was lost or where it came from.
  const about = lost && [
    lost.item,
    family(lost.journey),
    lost.campaign,
    lost.stageId && lost.stage && `${t.repLostFrom}: ${nameOf(lost.stageId, lost.stage)}`,
  ];
  const why =
    row.reason && Object.hasOwn(recordReasons, row.reason) ? t[recordReasons[row.reason]] : undefined;
  return (
    <li className={chosen === undefined ? undefined : 'pickable'}>
      {chosen !== undefined && (
        <label>
          <span className="sr-only">
            {fill(t.recChoose, { task: row.label ?? '', customer: row.customer })}
          </span>
          <input
            type="checkbox"
            checked={chosen}
            disabled={full && !chosen}
            onChange={(event) => onChoose(event.target.checked)}
          />
        </label>
      )}
      <Link
        className="line"
        href={conversationLink(row.conversation_id, 'all', row.deal_id)}
        prefetch={false}
      >
        <span className="stack tight">
          <strong>
            <bdi>{row.customer}</bdi>
          </strong>
          {row.label && (
            <span className="clipped">
              <bdi>{row.label}</bdi>
            </span>
          )}
          {about && (
            <span className="small">
              <bdi>{about.filter(Boolean).join(' · ')}</bdi>
            </span>
          )}
          <span className="small muted">
            {date(row.at)}
            {row.staff ? (
              <>
                {' · '}
                <bdi>{row.absent ? fill(t[absences[row.absent]], { name: row.staff }) : row.staff}</bdi>
              </>
            ) : (
              tasks.includes(measure) && (
                <>
                  {' · '}
                  <span className="unowned">{t.nobody}</span>
                </>
              )
            )}
          </span>
        </span>
        <span className="deal-sum">
          {row.amount !== null && row.currency && (
            <bdi>
              <strong>{money(row.amount - (row.refunded ?? 0), row.currency)}</strong>
            </bdi>
          )}
          {!!row.refunded && row.currency && (
            <span className="small muted">
              {fill(t.afterRefunds, { amount: money(row.refunded, row.currency) })}
            </span>
          )}
          {row.seconds !== null && (
            <span className={measure === 'waiting' ? 'is-late' : undefined}>
              {fill(row.deal_id ? t.recStood : t.recWaited, { time: wait(row.seconds) })}
            </span>
          )}
          {row.score !== null && <span>{fill(t.recScore, { score: String(row.score) })}</span>}
          {why && <span>{why}</span>}
        </span>
      </Link>
      {row.paid && (
        <Link
          className="line-link small"
          href={`/overview/evidence?${new URLSearchParams({ order: row.id, list })}`}
          prefetch={false}
          aria-label={fill(t.eviOpenOf, { customer: row.customer, item: row.label ?? '' })}
        >
          {t.eviOpen}
        </Link>
      )}
    </li>
  );
}
