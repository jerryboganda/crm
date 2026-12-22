'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Setup, SetupStep } from '../../src/setup';
import CatalogueImport from './catalogue-import';
import { Page } from './frame';
import { InviteForm } from './invitations';
import { fill, usePreferences, useText } from './preferences';
import { ProductForm } from './product-form';
import { useFormats, useWorkspace } from './session';
import { ThreadLine } from './thread-line';

const order: SetupStep[] = ['catalogue', 'pipeline', 'channel', 'team', 'reply'];
const label = {
  catalogue: 'stepCatalogue',
  pipeline: 'stepPipeline',
  channel: 'stepChannel',
  team: 'stepTeam',
  reply: 'stepReply',
} as const;

const settled = (setup: Setup, step: SetupStep) => setup[step] || setup.skipped.includes(step);
export const nextStep = (setup: Setup) => order.find((step) => !settled(setup, step));

/** Today's reminder that setup is unfinished. It goes away for good once the owner finishes. */
export function SetupPrompt() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { setup } = snapshot;
  if (!setup || setup.finished) return null;
  const next = nextStep(setup);
  const done = order.filter((step) => settled(setup, step)).length;
  return (
    <Link className="setup-prompt" href="/setup">
      <strong>{t.finishSetup}</strong>
      <span>
        {fill(t.setupProgress, { done: count(done), total: count(order.length) })}{' '}
        {next && fill(t.setupNext, { step: t[label[next]] })}
      </span>
    </Link>
  );
}

export function SetupGuide() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { setup } = snapshot;
  if (!setup)
    return (
      <Page title={t.setup}>
        <p>{t.denied}</p>
      </Page>
    );
  return (
    <Page title={fill(t.setupTitle, { business: active.name })} note={t.setupHelp}>
      <Guide setup={setup} key={active.id} />
    </Page>
  );
}

function Guide({ setup }: { setup: Setup }) {
  const t = useText();
  const router = useRouter();
  const { active, busy, run, write } = useWorkspace();
  const next = nextStep(setup);
  const [open, setOpen] = useState(next);
  const [shown, setShown] = useState(next);
  const list = useRef<HTMLOListElement>(null);
  // A new invitation shows a link worth copying, so its step stays open.
  const stays = shown === 'team' && setup.team;
  if (shown !== next) {
    setShown(next);
    if (!stays) setOpen(next);
  }
  const step = useRef(open);

  useEffect(() => {
    if (step.current === next || open !== next) return;
    step.current = next;
    // The form that held the focus has just closed.
    const target = next
      ? list.current?.querySelector<HTMLElement>(`[data-step="${next}"] summary`)
      : list.current?.parentElement?.querySelector<HTMLElement>('.guide-finish button');
    target?.focus();
  }, [next, open]);

  const content: Record<SetupStep, ReactNode> = {
    catalogue: <CatalogueStep />,
    pipeline: <PipelineStep setup={setup} />,
    channel: <ChannelStep setup={setup} />,
    team: <InviteForm />,
    reply: <ReplyStep setup={setup} />,
  };

  return (
    <div className="stack">
      <ol className="guide" ref={list}>
        <li className="is-done">
          <div className="guide-head">
            <span>{t.stepBusiness}</span>
            <span className="small muted">{t.stepDone}</span>
          </div>
        </li>
        {order.map((step) => {
          const skipped = !setup[step] && setup.skipped.includes(step);
          const state = setup[step]
            ? t.stepDone
            : skipped
              ? t.stepSkipped
              : step === next
                ? t.stepNext
                : t.stepLater;
          return (
            <li key={step} data-step={step} className={setup[step] ? 'is-done' : skipped ? 'is-skipped' : ''}>
              <details open={open === step}>
                <summary
                  className="guide-head"
                  onClick={(event) => {
                    event.preventDefault();
                    setOpen(open === step ? undefined : step);
                  }}
                >
                  <span>{t[label[step]]}</span>
                  <span className="small muted">{state}</span>
                </summary>
                <div className="guide-body stack">
                  {content[step]}
                  {!settled(setup, step) && (
                    <div>
                      <button
                        className="text"
                        disabled={busy}
                        onClick={() => void run(() => write({ action: 'skip-setup', step, skip: true }))}
                      >
                        {t.skipStep}
                      </button>
                    </div>
                  )}
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      {next ? (
        <Link className="line-link" href="/today">
          {t.finishLater}
        </Link>
      ) : (
        <section className="guide-finish stack">
          <h2>{fill(t.setupReady, { business: active.name })}</h2>
          <ThreadLine
            stage="Fulfilled"
            completion={setup.pipelineChosen === 'education' ? 'Active' : 'Fulfilled'}
          />
          <p>{setup.skipped.some((step) => !setup[step]) ? t.setupReadySkipped : t.setupReadyHelp}</p>
          <div>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (!setup.finished) await write({ action: 'finish-setup' });
                  router.push('/today');
                })
              }
            >
              {t.goToday}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function CatalogueStep() {
  const { locale } = usePreferences();
  const { active, refresh } = useWorkspace();
  return (
    <>
      <ProductForm />
      <CatalogueImport
        workspace={active.id}
        locale={locale}
        onImported={async () => {
          await refresh();
        }}
      />
    </>
  );
}

function PipelineStep({ setup }: { setup: Setup }) {
  const t = useText();
  const { busy, submit, write } = useWorkspace();
  const delivery = setup.pipelineChosen === 'retail' ? 'retail' : 'general';
  const [chosen, setChosen] = useState(setup.pipelineChosen === 'education' ? 'education' : delivery);
  const choices = [
    { value: delivery, title: t.pipelineDelivery, help: t.pipelineDeliveryHelp },
    { value: 'education', title: t.pipelineAccess, help: t.pipelineAccessHelp },
  ];
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (fields) => write({ action: 'pipeline', pipeline: fields.get('pipeline') }))
      }
    >
      <fieldset className="choices stack tight">
        <legend>{t.pipelineQuestion}</legend>
        {choices.map(({ value, title, help }) => (
          <label className="choice" key={value}>
            <input
              type="radio"
              name="pipeline"
              value={value}
              checked={chosen === value}
              onChange={() => setChosen(value)}
            />
            <span>
              {title}
              <span className="hint">{help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <ThreadLine stage="Interested" completion={chosen === 'education' ? 'Active' : 'Fulfilled'} />
      <div>
        <button className="primary" disabled={busy}>
          {t.savePipeline}
        </button>
      </div>
    </form>
  );
}

function ChannelStep({ setup }: { setup: Setup }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  return (
    <>
      <p>{setup.testConversation ? t.practiceReady : t.practiceHelp}</p>
      {!setup.testConversation && (
        <div>
          <button
            className="primary"
            disabled={busy}
            onClick={() => void run(() => write({ action: 'test-channel' }))}
          >
            {t.addPractice}
          </button>
        </div>
      )}
    </>
  );
}

function ReplyStep({ setup }: { setup: Setup }) {
  const t = useText();
  if (!setup.testConversation) return <p>{t.practiceFirst}</p>;
  return (
    <>
      <p>{setup.reply ? t.practiceReplied : t.practiceReplyHelp}</p>
      <div>
        <Link className="button quiet" href={`/inbox/${setup.testConversation}`}>
          {t.openPractice}
        </Link>
      </div>
    </>
  );
}
