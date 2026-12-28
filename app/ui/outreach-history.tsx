'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { OutreachRow } from '../../src/outreach-settings';
import type { Delivery } from '../../src/records';
import { useList } from './data';
import { DayList } from './day-list';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { stateLabels } from './message';
import { flowNames, useReason } from './outreach-words';
import { fill, useChannelName, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useWorkspace } from './session';
import { Segmented, State } from './toolbar';

type Flow = OutreachRow['workflow'];

export function OutreachHistory() {
  const t = useText();
  const { active } = useWorkspace();
  const [planned, setPlanned] = useState(false);
  const [flow, setFlow] = useState<Flow | ''>('');
  const query = new URLSearchParams({ view: 'history', when: planned ? 'planned' : 'done' });
  if (flow) query.set('workflow', flow);
  const { rows, more, busy, failed, retry, showMore } = useList<OutreachRow>(`/api/outreach?${query}`);
  return (
    <Page title={t.outreachHistory} note={t.outreachHistoryHelp}>
      <div className="toolbar">
        <label className="with-filter">
          <Icon name="filter" size={20} />
          <span className="sr-only">{t.whichFollowup}</span>
          <select value={flow} onChange={(event) => setFlow(event.target.value as Flow | '')}>
            <option value="">{t.anyFollowup}</option>
            {(Object.keys(flowNames) as Flow[]).map((name) => (
              <option key={name} value={name}>
                {t[flowNames[name]]}
              </option>
            ))}
          </select>
        </label>
        <Segmented
          label={t.view}
          value={planned ? 'planned' : 'done'}
          options={[
            { value: 'done', label: t.outreachDone },
            { value: 'planned', label: t.outreachPlanned },
          ]}
          onChange={(value) => setPlanned(value === 'planned')}
        />
      </div>
      {failed && <LoadFault label={t.queueError} onRetry={retry} />}
      {!rows && !failed && <Skeleton label={t.loading} />}
      {rows?.length === 0 &&
        (flow ? (
          <Empty
            icon="filter"
            title={t.historyNoneOf}
            action={
              <button className="quiet" onClick={() => setFlow('')}>
                {t.historyAll}
              </button>
            }
          />
        ) : (
          <Empty
            icon={planned ? 'clock' : 'history'}
            title={planned ? t.noOutreachPlanned : t.noOutreachDone}
            action={
              <Link className="button quiet" href="/settings/followups">
                {t.autoFollowups}
              </Link>
            }
          />
        ))}
      {rows && rows.length > 0 && (
        <DayList rows={rows} at={({ at }) => at} timeZone={active.time_zone}>
          {(row) => <Entry key={row.id} row={row} />}
        </DayList>
      )}
      {more && (
        <div>
          <button className="quiet" disabled={busy} onClick={() => void showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
    </Page>
  );
}

function Entry({ row }: { row: OutreachRow }) {
  const t = useText();
  const { active } = useWorkspace();
  const { locale } = usePreferences();
  const channelName = useChannelName();
  const reason = useReason();
  const clock = useMemo(
    () => new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone }),
    [locale, active.time_zone],
  );
  const time = clock.format(new Date(row.at));
  const sent = row.delivery as Delivery | null;
  const [tone, icon, label]: ['good' | 'wait' | 'bad' | 'off', IconName, string] =
    row.state === 'scheduled'
      ? ['wait', 'clock', fill(t.goesAt, { time })]
      : row.state === 'stopped'
        ? ['off', 'stop', t.stoppedState]
        : row.state === 'task'
          ? ['off', 'tasks', t.taskState]
          : sent === 'failed'
            ? ['bad', 'alert', t[stateLabels.failed]]
            : sent === 'queued' || sent === 'sending' || sent === 'unsure'
              ? ['wait', 'clock', t[stateLabels[sent]]]
              : ['good', 'check', t[sent ? stateLabels[sent] : 'sentState']];
  return (
    <li className="stack tight rehearsal-row">
      <div className="entry-line">
        <Link href={conversationLink(row.conversation)}>
          <bdi>{row.name}</bdi>
        </Link>
        <span className="small muted">
          {t[flowNames[row.workflow]]} · <bdi>{channelName(row.channel)}</bdi>
        </span>
        {row.state !== 'scheduled' && <time dateTime={new Date(row.at).toISOString()}>{time}</time>}
      </div>
      {/* The outcome and its reason are what one comes here for, so they stand before the words. */}
      <div className="entry-line">
        <State tone={tone} icon={icon}>
          {label}
        </State>
        {row.reason && <span>{reason(row.reason, row.workflow)}</span>}
        {row.score !== null && <span>{fill(t.rated, { score: String(row.score) })}</span>}
        {row.by && <bdi className="small muted">{fill(t.settledBy, { by: row.by })}</bdi>}
      </div>
      {row.text && (
        <p dir="auto" className="muted small entry-words">
          {row.text}
        </p>
      )}
    </li>
  );
}
