'use client';

import Link from 'next/link';
import type { DataView } from '../../src/closure';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useDays } from './reports/frame';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const fileMonths = [1, 3, 6, 12, 24, 36];
const peopleMonths = [6, 12, 24, 36, 60];

export function BusinessData() {
  const t = useText();
  const { value, error, retry } = useRecord<DataView>('/api/data');
  return (
    <Page title={t.dataTitle} note={t.dataHelp}>
      {error && (
        <div role="alert" className="row">
          <p>{t.dataLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {value.closing && <Closing closing={value.closing} />}
          <Copy />
          {!value.closing && (
            <>
              <Keep key={JSON.stringify(value.keep)} keep={value.keep} />
              <Close data={value} />
            </>
          )}
        </>
      )}
    </Page>
  );
}

function useDate() {
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const day = useDays();
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: active.time_zone });
  return { time: date, day: (moment: string | number) => day(local.format(new Date(moment))) };
}

function Closing({ closing }: { closing: NonNullable<DataView['closing']> }) {
  const t = useText();
  const { busy, run, post, refresh, notify } = useWorkspace();
  const { day } = useDate();
  return (
    <section className="section plan-standing is-urgent">
      <h2>{t.dataClosing}</h2>
      <p>
        {fill(t.dataClosingHelp, {
          name: closing.by,
          asked: day(closing.requested_at),
          date: day(closing.erase_at),
        })}
      </p>
      <p className="muted">{t.dataReopenHelp}</p>
      <div>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await post('/api/data', { action: 'reopen' });
              await refresh();
              notify('dataReopened');
            })
          }
        >
          {t.dataReopen}
        </button>
      </div>
    </section>
  );
}

function Copy() {
  const t = useText();
  const { busy, run, post, notify } = useWorkspace();
  return (
    <section className="section">
      <h2>{t.dataCopy}</h2>
      <p className="muted">{t.dataCopyHelp}</p>
      <div className="row">
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await post('/api/exports', { action: 'business' });
              notify('dataCopyStarted');
            })
          }
        >
          {t.dataCopyMake}
        </button>
        <Link className="line-link" href="/downloads">
          {t.dataCopySee}
        </Link>
      </div>
    </section>
  );
}

function Keep({ keep }: { keep: DataView['keep'] }) {
  const t = useText();
  const { busy, run, post, refresh, notify, ask } = useWorkspace();
  const choice = (name: 'files' | 'people', label: string, months: number[], hint?: string) => (
    <label>
      {label}
      <select name={name} defaultValue={keep[name] ?? ''}>
        <option value="">{t.dataForever}</option>
        {/* A rule set elsewhere keeps its place, so saving the other one cannot change it. */}
        {[...new Set([...months, ...(keep[name] ? [keep[name]] : [])])]
          .sort((a, b) => a - b)
          .map((count) => (
            <option key={count} value={count}>
              {fill(t.dataMonths, { count: String(count) })}
            </option>
          ))}
      </select>
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
  return (
    <form
      className="section"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const number = (name: string) => (fields.get(name) ? Number(fields.get(name)) : null);
        const [files, people] = [number('files'), number('people')];
        const save = () =>
          run(async () => {
            await post('/api/data', { action: 'keep', files, people });
            await refresh();
            notify('saved');
          });
        if (!files && !people) return void save();
        void ask({ title: t.dataKeepTitle, detail: t.dataKeepAsk, confirm: t.dataKeepConfirm }).then(
          (agreed) => {
            if (agreed) void save();
          },
        );
      }}
    >
      <h2>{t.dataKeep}</h2>
      <p className="muted">{t.dataKeepHelp}</p>
      <div className="fields">
        {choice('files', t.dataKeepFiles, fileMonths)}
        {choice('people', t.dataKeepPeople, peopleMonths, t.dataKeepPeopleHint)}
      </div>
      <div>
        <button className="quiet" disabled={busy}>
          {t.dataKeepSave}
        </button>
      </div>
    </form>
  );
}

function Close({ data: { holds, closingDays, subscribed } }: { data: DataView }) {
  const t = useText();
  const { active, snapshot, busy, submit, post, refresh } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { day } = useDate();
  const owner = snapshot.staff.find(({ role, deputy }) => role === 'owner' && !deputy);
  if (active.deputy)
    return (
      <section className="section">
        <h2>{t.dataClose}</h2>
        <p>{fill(t.dataCloseOwner, { name: owner?.name ?? '' })}</p>
      </section>
    );
  return (
    <section className="section">
      <h2>{t.dataClose}</h2>
      <p>
        {fill(t.dataHolds, {
          people: count(holds.people),
          messages: count(holds.messages),
          files: count(holds.files),
          channels: count(holds.channels),
          staff: count(holds.staff),
        })}
      </p>
      <dl className="facts is-roomy">
        <dt>{t.dataToday}</dt>
        <dd>
          {t.dataTodayHelp}
          {subscribed && ` ${t.dataTodayPlan}`}
        </dd>
        <dt>{fill(t.dataDuring, { days: String(closingDays) })}</dt>
        <dd>{t.dataDuringHelp}</dd>
        <dt>{fill(t.dataAfter, { date: day(Date.now() + closingDays * 86_400_000) })}</dt>
        <dd>
          {t.dataAfterHelp} {t.dataAccounts}
        </dd>
      </dl>
      <form
        className="narrow"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            await post('/api/data', { action: 'close', name: String(fields.get('name')) });
            await refresh();
            window.scrollTo(0, 0);
          })
        }
      >
        <label>
          {fill(t.dataNameAgain, { name: active.name })}
          <input name="name" required maxLength={200} dir="auto" autoComplete="off" />
        </label>
        <div>
          <button className="danger" disabled={busy}>
            {t.dataCloseNow}
          </button>
        </div>
      </form>
    </section>
  );
}
