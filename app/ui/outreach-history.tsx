'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { OutreachRow } from '../../src/outreach-settings';
import type { Delivery } from '../../src/records';
import { useList } from './data';
import { Page } from './frame';
import { stateLabels } from './message';
import { flowNames, useReason } from './outreach-words';
import { fill, useChannelName, useText } from './preferences';
import { conversationLink } from './queue';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Flow = OutreachRow['workflow'];

export function OutreachHistory() {
  const t = useText();
  const [planned, setPlanned] = useState(false);
  const [flow, setFlow] = useState<Flow | ''>('');
  const query = new URLSearchParams({ view: 'history', when: planned ? 'planned' : 'done' });
  if (flow) query.set('workflow', flow);
  const { rows, more, busy, failed, retry, showMore } = useList<OutreachRow>(`/api/outreach?${query}`);
  return (
    <Page title={t.outreachHistory} note={t.outreachHistoryHelp}>
      <div className="narrow">
        <label>
          {t.whichFollowup}
          <select value={flow} onChange={(event) => setFlow(event.target.value as Flow | '')}>
            <option value="">{t.anyFollowup}</option>
            {(Object.keys(flowNames) as Flow[]).map((name) => (
              <option key={name} value={name}>
                {t[flowNames[name]]}
              </option>
            ))}
          </select>
        </label>
        <div className="switch" role="group" aria-label={t.view}>
          <button aria-pressed={!planned} onClick={() => setPlanned(false)}>
            {t.outreachDone}
          </button>
          <button aria-pressed={planned} onClick={() => setPlanned(true)}>
            {t.outreachPlanned}
          </button>
        </div>
      </div>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.queueError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!rows && !failed && <ThreadLoader label={t.loading} />}
      {rows?.length === 0 && <p className="muted">{planned ? t.noOutreachPlanned : t.noOutreachDone}</p>}
      {rows && rows.length > 0 && (
        <ul className="lines">
          {rows.map((row) => (
            <Entry key={row.id} row={row} />
          ))}
        </ul>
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
  const { date } = useFormats(active.time_zone);
  const channelName = useChannelName();
  const reason = useReason();
  const label =
    row.state === 'scheduled'
      ? fill(t.goesAt, { time: date(row.at) })
      : row.state === 'stopped'
        ? t.stoppedState
        : row.state === 'task'
          ? t.taskState
          : t[row.delivery ? stateLabels[row.delivery as Delivery] : 'sentState'];
  return (
    <li className="stack tight rehearsal-row">
      <p>
        <Link href={conversationLink(row.conversation)}>
          <bdi>{row.name}</bdi>
        </Link>{' '}
        <span className="small muted">
          {t[flowNames[row.workflow]]} · <bdi>{channelName(row.channel)}</bdi>
        </span>
      </p>
      {row.text && (
        <p dir="auto" className="reply-body">
          {row.text}
        </p>
      )}
      <p className="small">
        <strong className={row.delivery === 'failed' ? 'channel-bad' : undefined}>{label}</strong>
        {row.reason && ` · ${reason(row.reason, row.workflow)}`}
        {row.score !== null && ` · ${fill(t.rated, { score: String(row.score) })}`}
        <span className="muted">
          {row.state !== 'scheduled' && ` · ${date(row.at)}`}
          {row.by && (
            <>
              {' · '}
              <bdi>{fill(t.settledBy, { by: row.by })}</bdi>
            </>
          )}
        </span>
      </p>
    </li>
  );
}
