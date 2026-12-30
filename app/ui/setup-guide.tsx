'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LessonId } from '../../src/learning/catalogue';
import type { Setup, SetupStep } from '../../src/setup';
import CatalogueImport from './catalogue-import';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { InviteForm } from './invitations';
import { fill, usePreferences, useText } from './preferences';
import { ProductForm } from './product-form';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLine, ThreadStroke } from './thread-line';
import { State } from './toolbar';

const order: SetupStep[] = ['catalogue', 'pipeline', 'channel', 'team', 'reply'];
const label = {
  catalogue: 'stepCatalogue',
  pipeline: 'stepPipeline',
  channel: 'stepChannel',
  team: 'stepTeam',
  reply: 'stepReply',
} as const;
const drawn: Record<SetupStep, IconName> = {
  catalogue: 'tag',
  pipeline: 'flag',
  channel: 'chat',
  team: 'customers',
  reply: 'send',
};

/** The lesson that shows how each step is done. */
const shows: Record<SetupStep, LessonId> = {
  catalogue: 'catalogue',
  pipeline: 'set-stages',
  channel: 'channels',
  team: 'invite',
  reply: 'reply',
};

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
      <span className="sign" aria-hidden="true">
        <Icon name="steps" />
      </span>
      <span className="setup-words">
        <strong>{next ? t.finishSetup : fill(t.setupReady, { business: active.name })}</strong>{' '}
        <span className="muted">
          {next
            ? `${fill(t.setupProgress, { done: count(done), total: count(order.length) })} ${fill(t.setupNext, { step: t[label[next]] })}`
            : t.setupClose}
        </span>
      </span>
      {next && (
        <span className="threadline" aria-hidden="true">
          <ThreadStroke reached={done / order.length} />
        </span>
      )}
      <Icon name="chevron" size={20} />
    </Link>
  );
}

export function SetupGuide() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { setup } = snapshot;
  const next = setup && nextStep(setup);
  if (!setup)
    return (
      <Page title={t.setup}>
        <p>{t.denied}</p>
      </Page>
    );
  return (
    <Page
      title={fill(next ? t.setupTitle : t.setupReady, { business: active.name })}
      note={next && t.setupHelp}
      actions={
        next && (
          <Link className="button quiet" href="/today">
            {t.finishLater}
          </Link>
        )
      }
    >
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
  const finish = useRef<HTMLButtonElement>(null);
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
      : finish.current;
    target?.focus();
  }, [next, open]);

  const content: Record<SetupStep, ReactNode> = {
    catalogue: <CatalogueStep />,
    pipeline: <PipelineStep setup={setup} />,
    channel: <ChannelStep setup={setup} />,
    team: (
      <>
        <InviteForm />
        {setup.team && next && (
          <div>
            <button className="quiet" onClick={() => setOpen(next)}>
              {t.stepGoOn}
              <Icon name="arrow" size={20} />
            </button>
          </div>
        )}
      </>
    ),
    reply: <ReplyStep setup={setup} />,
  };

  return (
    <div className="split-frame">
      <div className="split guide-split">
        <div className="stack">
          {!next && (
            <section className="guide-finish stack">
              <ThreadLine
                stage="Fulfilled"
                completion={setup.pipelineChosen === 'education' ? 'Active' : 'Fulfilled'}
              />
              <p>{setup.skipped.some((step) => !setup[step]) ? t.setupReadySkipped : t.setupReadyHelp}</p>
              <div>
                <button
                  ref={finish}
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
          <ol className="guide" ref={list}>
            <li className="is-done">
              <GuideMark />
              <div className="guide-head">
                <Icon name="building" size={20} />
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
                <li
                  key={step}
                  data-step={step}
                  className={setup[step] ? 'is-done' : skipped ? 'is-skipped' : ''}
                >
                  <GuideMark />
                  <details open={open === step}>
                    <summary
                      className="guide-head"
                      onClick={(event) => {
                        event.preventDefault();
                        setOpen(open === step ? undefined : step);
                      }}
                    >
                      <Icon name={drawn[step]} size={20} />
                      <span>{t[label[step]]}</span>
                      <span className="small muted">{state}</span>
                    </summary>
                    <div className="guide-body stack">
                      {content[step]}
                      <div className="row">
                        <Link className="line-link" href={`/learn/${shows[step]}`}>
                          <Icon name="learn" size={20} />
                          {t.learnHowTo}
                        </Link>
                        {!settled(setup, step) && (
                          <button
                            className="text"
                            disabled={busy}
                            onClick={() => void run(() => write({ action: 'skip-setup', step, skip: true }))}
                          >
                            {t.skipStep}
                          </button>
                        )}
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        </div>
        <SoFar setup={setup} />
      </div>
    </div>
  );
}

/** The node of a step and the line to the next one. Both fill once the step is settled. */
function GuideMark() {
  return (
    <span className="guide-mark" aria-hidden="true">
      <i />
      <Icon name="check" size={16} />
    </span>
  );
}

const recent = 3;

/** What the steps have made. A line stands here only once it is true. */
function SoFar({ setup }: { setup: Setup }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { money, count } = useFormats(active.time_zone);
  const { products, invitations } = snapshot;
  const rows: { id: string; icon: IconName; title: string; body: ReactNode }[] = [];
  if (products.length)
    rows.push({
      id: 'items',
      icon: drawn.catalogue,
      title: t.soFarItems,
      body: (
        <ul>
          {products.slice(0, recent).map(({ id, name, amount, currency }) => (
            <li key={id} className="so-far-item">
              <span dir="auto">{name}</span>
              <bdi className="muted">{money(amount, currency)}</bdi>
            </li>
          ))}
          {products.length > recent && (
            <li className="muted">{fill(t.soFarMore, { count: count(products.length - recent) })}</li>
          )}
        </ul>
      ),
    });
  if (setup.pipelineChosen)
    rows.push({
      id: 'sale',
      icon: drawn.pipeline,
      title: t.soFarSale,
      body: setup.pipelineChosen === 'education' ? t.soFarOnAccess : t.soFarOnDelivery,
    });
  if (setup.testConversation)
    rows.push({
      id: 'practice',
      icon: drawn.channel,
      title: t.soFarPractice,
      body: (
        <State tone={setup.reply ? 'good' : 'wait'} icon={setup.reply ? 'check' : 'clock'}>
          {setup.reply ? t.soFarAnswered : t.soFarWaiting}
        </State>
      ),
    });
  if (invitations.length)
    rows.push({
      id: 'team',
      icon: drawn.team,
      title: t.soFarInvited,
      body: (
        <ul>
          {invitations.slice(0, recent).map(({ id, email }) => (
            <li key={id}>
              <bdi>{email}</bdi>
            </li>
          ))}
          {invitations.length > recent && (
            <li className="muted">{fill(t.soFarMore, { count: count(invitations.length - recent) })}</li>
          )}
        </ul>
      ),
    });
  return (
    <aside className="panel stack so-far" aria-labelledby="so-far">
      <h2 id="so-far">{t.soFar}</h2>
      {!rows.length && <p className="muted small">{t.soFarEmpty}</p>}
      <AnimatePresence initial={false}>
        {rows.map(({ id, icon, title, body }) => (
          <m.div
            key={id}
            className="so-far-row"
            layout="position"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22 }}
          >
            <Icon name={icon} size={20} />
            <div>
              <strong>{title}</strong>
              <div>{body}</div>
            </div>
          </m.div>
        ))}
      </AnimatePresence>
    </aside>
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
  const { submit, write } = useWorkspace();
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
        <Save>{t.savePipeline}</Save>
      </div>
    </form>
  );
}

function ChannelStep({ setup }: { setup: Setup }) {
  const t = useText();
  const { run, write } = useWorkspace();
  return (
    <>
      <p>{setup.testConversation ? t.practiceReady : t.practiceHelp}</p>
      <div className="row">
        {!setup.testConversation && (
          <Save type="button" onClick={() => void run(() => write({ action: 'test-channel' }))}>
            {t.addPractice}
          </Save>
        )}
        <Link className="button quiet" href="/settings/channels">
          <Icon name="plug" size={20} />
          {t.connectReal}
        </Link>
      </div>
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
        <Link
          className={setup.reply ? 'button quiet' : 'button primary'}
          href={`/inbox/${setup.testConversation}`}
        >
          <Icon name="chat" size={20} />
          {t.openPractice}
        </Link>
      </div>
    </>
  );
}
