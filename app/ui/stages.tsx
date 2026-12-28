'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { StageSettings } from '../../src/stages';
import { stageLabels } from '../stages';
import { useRecord } from './data';
import { Dialog } from './dialog';
import { Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { Spoken } from './spoken';

type Stage = StageSettings['stages'][number];
const path = '/api/stages';
export const openKinds = ['New', 'Interested', 'Offer sent', 'Awaiting payment'];
const isOpen = ({ kind }: Stage) => openKinds.includes(kind);
/** Only a sent offer or payment link fills the later kinds, so a stage of those gives its opportunities to its own kind. */
const takes = (from: Stage, to: Stage) =>
  to.id !== from.id &&
  !to.hidden &&
  isOpen(to) &&
  (['New', 'Interested'].includes(to.kind) || to.kind === from.kind);

function useChange() {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function SalesStages() {
  const t = useText();
  const { active } = useWorkspace();
  const { value, error, retry } = useRecord<StageSettings>(path);
  const [hiding, setHiding] = useState<Stage>();
  const stages = value?.stages ?? [];
  const mayEdit = !!value?.mayEdit;
  const open = stages.filter((stage) => isOpen(stage) && !stage.hidden);
  const closed = stages.filter(
    (stage) =>
      !isOpen(stage) &&
      (!['Active', 'Fulfilled'].includes(stage.kind) ||
        stage.kind === active.completion_stage ||
        stage.deals),
  );
  const hidden = stages.filter((stage) => stage.hidden);
  return (
    <Page title={t.stagesTitle} note={t.stagesHelp}>
      {error && <LoadFault label={t.stagesLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!mayEdit && <p className="muted">{t.stagesLead}</p>}
          <section className="panel stack" aria-labelledby="stages-open">
            <div className="panel-head">
              <div>
                <h2 id="stages-open">{t.stagesOpen}</h2>
                <p className="small muted">{t.stagesOpenHelp}</p>
              </div>
              {mayEdit && <Add count={stages.length} />}
            </div>
            <ul className="lines on-thread">
              {open.map((stage, index) => (
                <Line key={stage.id} stage={stage} mayEdit={mayEdit}>
                  {(stage.kind === 'Interested' ||
                    open.some((other) => other !== stage && other.kind === stage.kind)) && (
                    <Hide stage={stage} onHide={setHiding} />
                  )}
                  <Order open={open} index={index} />
                </Line>
              ))}
            </ul>
          </section>
          <section className="panel stack" aria-labelledby="stages-closed">
            <div>
              <h2 id="stages-closed">{t.stagesClosed}</h2>
              <p className="small muted">{t.stagesClosedHelp}</p>
            </div>
            <ul className="lines">
              {closed.map((stage) => (
                <Line key={stage.id} stage={stage} mayEdit={mayEdit} />
              ))}
            </ul>
          </section>
          {hidden.length > 0 && (
            <section className="stack tight is-hidden-list" aria-labelledby="stages-hidden">
              <h2 id="stages-hidden">{t.stagesHidden}</h2>
              <p className="small muted">{t.stagesHiddenHelp}</p>
              <ul className="lines">
                {hidden.map((stage) => (
                  <Line key={stage.id} stage={stage} mayEdit={mayEdit}>
                    <Show stage={stage} />
                  </Line>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {hiding && <HideStage stage={hiding} stages={stages} onClose={() => setHiding(undefined)} />}
    </Page>
  );
}

function useNames() {
  const { locale } = usePreferences();
  return ({ en, ar, nextEn, nextAr }: Stage) =>
    locale === 'ar'
      ? { name: ar, other: en, next: nextAr ?? nextEn }
      : { name: en, other: ar, next: nextEn ?? nextAr };
}

function Line({ stage, mayEdit, children }: { stage: Stage; mayEdit: boolean; children?: ReactNode }) {
  const t = useText();
  const { active, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { name, other, next } = useNames()(stage);
  const change = useChange();
  const kind = t[stageLabels[stage.kind]];
  return (
    <m.li layout="position" className="line line-wraps stage-line">
      <span className="stack tight">
        <span>
          <strong>
            <bdi>{name}</bdi>
          </strong>{' '}
          <span className="small muted">
            <bdi>{other}</bdi>
          </span>
        </span>
        {next && <span className="small">{fill(t.nextStep, { step: next })}</span>}
        <span className="small muted">
          {name !== kind && <>{fill(t.stageKind, { kind })} · </>}
          {stage.deals > 0 && !stage.hidden && isOpen(stage) ? (
            <Link href="/sales?view=board">{fill(t.stageDeals, { count: count(stage.deals) })}</Link>
          ) : (
            fill(t.stageDeals, { count: count(stage.deals) })
          )}
        </span>
      </span>
      {mayEdit && children && <div className="row row-tools">{children}</div>}
      {mayEdit && (
        // A saved change closes the form, and a refused one leaves the words in it.
        <Fold
          key={`${stage.en} ${stage.ar} ${stage.nextEn} ${stage.nextAr}`}
          icon="edit"
          label={<Spoken shown={t.stageEdit} full={`${t.stageEdit}: ${name}`} />}
        >
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, (fields) => change({ action: 'save', id: stage.id, ...wordsIn(fields) }))
            }
          >
            <Words stage={stage} />
            <div>
              <Save>{t.saveFlow}</Save>
            </div>
          </form>
        </Fold>
      )}
    </m.li>
  );
}

const wordsIn = (fields: FormData) => ({
  en: fields.get('en'),
  ar: fields.get('ar'),
  nextEn: fields.get('nextEn'),
  nextAr: fields.get('nextAr'),
});

function Words({ stage }: { stage?: Stage }) {
  const t = useText();
  return (
    <>
      <div className="fields">
        <label>
          {t.stageNameEn}
          <input name="en" lang="en" dir="ltr" required maxLength={60} defaultValue={stage?.en} />
        </label>
        <label>
          {t.stageNameAr}
          <input name="ar" lang="ar" dir="rtl" required maxLength={60} defaultValue={stage?.ar} />
        </label>
      </div>
      <div className="fields">
        <label>
          {t.stageNextEn}
          <input name="nextEn" lang="en" dir="ltr" maxLength={200} defaultValue={stage?.nextEn ?? ''} />
        </label>
        <label>
          {t.stageNextAr}
          <input name="nextAr" lang="ar" dir="rtl" maxLength={200} defaultValue={stage?.nextAr ?? ''} />
        </label>
      </div>
      <p className="hint">{t.stageNextHelp}</p>
    </>
  );
}

function Order({ open, index }: { open: Stage[]; index: number }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const change = useChange();
  const { name } = useNames()(open[index]);
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const moved = useRef<1 | -1>(undefined);
  // Saving switches the buttons off for a moment, which would lose the keyboard's place in the list. An answer that was
  // on its way before can still show the old order for a moment, so the place is kept until the person goes elsewhere.
  useEffect(() => {
    if (busy || !moved.current) return;
    const [pressed, other] = moved.current < 0 ? [up, down] : [down, up];
    const at = document.activeElement;
    if (at && at !== document.body && at !== up.current && at !== down.current) moved.current = undefined;
    else (pressed.current?.disabled ? other : pressed).current?.focus();
  }, [busy, index]);
  const swap = (by: 1 | -1) => {
    const stages = open.map(({ id }) => id);
    [stages[index], stages[index + by]] = [stages[index + by], stages[index]];
    moved.current = by;
    void run(() => change({ action: 'order', stages }));
  };
  return (
    <>
      <button
        ref={up}
        className="icon-button"
        disabled={busy || index === 0}
        title={t.stageUp}
        aria-label={`${t.stageUp}: ${name}`}
        onClick={() => swap(-1)}
      >
        <Icon name="up" size={20} />
      </button>
      <button
        ref={down}
        className="icon-button"
        disabled={busy || index === open.length - 1}
        title={t.stageDown}
        aria-label={`${t.stageDown}: ${name}`}
        onClick={() => swap(1)}
      >
        <Icon name="down" size={20} />
      </button>
    </>
  );
}

function Hide({ stage, onHide }: { stage: Stage; onHide: (stage: Stage) => void }) {
  const t = useText();
  const { busy } = useWorkspace();
  const { name } = useNames()(stage);
  return (
    <button
      className="text"
      disabled={busy}
      aria-label={`${t.stageHide}: ${name}`}
      onClick={() => onHide(stage)}
    >
      {t.stageHide}
    </button>
  );
}

function Show({ stage }: { stage: Stage }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const change = useChange();
  const { name } = useNames()(stage);
  return (
    <button
      className="quiet"
      disabled={busy}
      aria-label={`${t.stageShow}: ${name}`}
      onClick={() => void run(() => change({ action: 'show', id: stage.id }))}
    >
      {t.stageShow}
    </button>
  );
}

function HideStage({ stage, stages, onClose }: { stage: Stage; stages: Stage[]; onClose: () => void }) {
  const t = useText();
  const { active, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const names = useNames();
  const change = useChange();
  const targets = stages.filter((to) => takes(stage, to));
  const stuck = stage.deals > 0 && !targets.length;
  return (
    <Dialog title={fill(t.stageHideTitle, { stage: names(stage).name })} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const to = new FormData(event.currentTarget).get('to') ?? undefined;
          onClose();
          void run(() => change({ action: 'hide', id: stage.id, to }));
        }}
      >
        <p>{t.stageHideHelp}</p>
        {stage.deals > 0 && <p>{fill(t.stageHolds, { count: count(stage.deals) })}</p>}
        {stuck && <p role="alert">{t.stageNowhere}</p>}
        {stage.deals > 0 && !stuck && (
          <label>
            {t.stageGoesTo}
            <select name="to" required defaultValue={targets.length === 1 ? targets[0].id : ''}>
              <option value="" disabled>
                {t.stageChoose}
              </option>
              {targets.map((to) => (
                <option key={to.id} value={to.id}>
                  {names(to).name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row row-end">
          <button type="button" className="quiet" autoFocus onClick={onClose}>
            {t.cancel}
          </button>
          <button className="primary" disabled={stuck}>
            {t.stageHide}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Add({ count }: { count: number }) {
  const t = useText();
  const { submit } = useWorkspace();
  const change = useChange();
  return (
    <Fold key={count} icon="plus" label={t.stageAdd}>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, (fields) => change({ action: 'add', kind: fields.get('kind'), ...wordsIn(fields) }))
        }
      >
        <label>
          {t.stageAddKind}
          <select name="kind" defaultValue="Interested">
            {openKinds.map((kind) => (
              <option key={kind} value={kind}>
                {t[stageLabels[kind]]}
              </option>
            ))}
          </select>
          <span className="hint">{t.stageAddKindHelp}</span>
        </label>
        <Words />
        <div>
          <Save>{t.stageAdd}</Save>
        </div>
      </form>
    </Fold>
  );
}
