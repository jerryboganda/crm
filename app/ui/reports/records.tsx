'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useRef, useState } from 'react';
import type { Age } from '../../../src/reports/facts';
import type { Measure, RecordPage, ReportRecord } from '../../../src/reports/records';
import type { WaitBand } from '../../../src/reports/replies';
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
import { Empty } from '../empty';
import { Icon } from '../icons';
import { LoadFault } from '../load-fault';
import { Save } from '../save';
import { State } from '../toolbar';
import { Export } from '../export';
import { Page } from '../frame';
import { fill, usePreferences, useText } from '../preferences';
import { conversationLink } from '../queue';
import { useFormats, useWorkspace } from '../session';
import { useReadOnly } from '../support';
import { usePersonName } from '../tasks';
import { ThreadLoader } from '../thread-line';
import { useStages } from '../use-stages';
import { Applied, Face, NotForYou, useDays, useFamily, useFilterLists } from './frame';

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
  if (active.role !== 'owner' && active.role !== 'manager') return <NotForYou title={t.overview} />;
  return Object.hasOwn(measureLabels, measure) ? (
    <Records key={params.toString()} measure={measure as Measure} params={params} />
  ) : (
    <Page title={t.fileRecords} back={{ href: '/overview', label: t.recBack }}>
      <Empty icon="search" title={t.recNone} />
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
  const box = useRef<HTMLElement>(null);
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
      back={{
        href: `/overview${reports.includes(back) ? `/${back}` : ''}?${kept}`,
        label: t.recBack,
      }}
      actions={
        <div className="actions">
          <Export kind="records" query={asked} />
        </div>
      }
    >
      <Applied facts={applied as [string, string][]}>
        {page && <strong>{fill(t.recTotal, { count: count(page.total) })}</strong>}
      </Applied>
      {list.failed && <LoadFault label={t.repLoadError} onRetry={list.retry} />}
      {!rows && !list.failed && <ThreadLoader label={t.loading} />}
      {page && rows && (
        <section className="panel stack" aria-label={t[measureLabels[measure]]} ref={box} tabIndex={-1}>
          {rows.length ? (
            <>
              {ready.length > 0 && (
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={picked.length === Math.min(ready.length, most)}
                    onChange={(event) => setChosen(event.target.checked ? ready.slice(0, most) : [])}
                  />
                  {t.recChooseAll}
                </label>
              )}
              <ul className="lines records">
                <AnimatePresence initial={false}>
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
                </AnimatePresence>
              </ul>
            </>
          ) : (
            <Empty icon={movable ? 'check' : 'search'} title={t.recNone} />
          )}
          {list.more && (
            <div>
              <button className="quiet" disabled={list.busy} onClick={() => void list.showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
          {picked.length > 0 && (
            <GiveAway
              picked={picked}
              helpers={rows.filter(({ id }) => picked.includes(id)).map(({ helpers = [] }) => helpers)}
              onDone={() => {
                setChosen([]);
                // The button that was pressed goes away with the bar, so the reader is put back at the list.
                box.current?.focus({ preventScroll: true });
              }}
            />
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
  onDone,
}: {
  picked: string[];
  /** For each of them, who can open its conversation. */
  helpers: string[][];
  onDone: () => void;
}) {
  const t = useText();
  const { active, snapshot, submit, post, refresh, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const nameOf = usePersonName();
  const people = snapshot.colleagues.filter(({ user_id }) => helpers.every((one) => one.includes(user_id)));
  return (
    <form
      className="foot-bar give-bar"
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
      <p className="give-count" aria-live="polite">
        {fill(t.recChosen, { count: count(picked.length) })}
      </p>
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
      <Save>{t.recGive}</Save>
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
  const { locale } = usePreferences();
  const { nameOf } = useStages();
  const { lost } = row;
  // Without this, the list of lost deals said why each was lost and not what was lost or where it came from.
  const about = lost && [
    lost.item,
    ...lost.also,
    family(lost.journey),
    lost.campaign,
    lost.stageId && lost.stage && `${t.repLostFrom}: ${nameOf(lost.stageId, lost.stage)}`,
  ];
  const why =
    row.reason && Object.hasOwn(recordReasons, row.reason) ? t[recordReasons[row.reason]] : undefined;
  return (
    <m.li
      className={chosen === undefined ? undefined : 'pickable'}
      exit={{ opacity: 0, x: locale === 'ar' ? 8 : -8 }}
      transition={{ duration: 0.18 }}
    >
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
        <Face name={row.customer} />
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
                {/* The mark takes its direction from the page. A bdi would take that of the name. */}
                {row.absent ? fill(t[absences[row.absent]], { name: row.staff }) : <bdi>{row.staff}</bdi>}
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
          {row.seconds !== null &&
            (measure === 'waiting' ? (
              <State tone="wait">{fill(t.recWaited, { time: wait(row.seconds) })}</State>
            ) : (
              <span>{fill(row.deal_id ? t.recStood : t.recWaited, { time: wait(row.seconds) })}</span>
            ))}
          {row.unanswered && <State tone="wait">{t.resUnanswered}</State>}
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
          <Icon name="target" size={18} />
          {t.eviOpen}
        </Link>
      )}
    </m.li>
  );
}
