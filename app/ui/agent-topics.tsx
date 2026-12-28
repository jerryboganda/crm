'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useState } from 'react';
import type { AgentTopic, AgentTopics, TopicExample, TopicExamples } from '../../src/ai/topics';
import type { en } from '../language';
import { useRecord } from './data';
import { Dialog } from './dialog';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { Bubble } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ShareBar, State } from './toolbar';

type Label = keyof typeof en;
const routeIcons: Record<AgentTopic['route'], IconName> = { agent: 'draft', team: 'users', link: 'link' };
type Mode = AgentTopics['mode'];
export const topicsPath = '/api/ai/topics';

function useChange() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object) => {
    cache.set(topicsPath, await post(topicsPath, action));
    await refresh();
    notify('saved');
  };
}
const useTopicName = () => {
  const { locale } = usePreferences();
  return ({ nameEn, nameAr }: Pick<AgentTopic, 'nameEn' | 'nameAr'>) => (locale === 'ar' ? nameAr : nameEn);
};

const modes: Record<Mode, [name: Label, help: Label]> = {
  off: ['modeOff', 'modeOffHelp'],
  drafts: ['modeDrafts', 'modeDraftsHelp'],
  automatic: ['modeAutomatic', 'modeAutomaticHelp'],
};
const switches: Record<Mode, Label> = {
  off: 'modeToOff',
  drafts: 'modeToDrafts',
  automatic: 'modeToAutomatic',
};

/** The one step that lets the agent do more. Every other button takes a step back. */
const upwards: Partial<Record<Mode, Mode>> = { off: 'drafts', drafts: 'automatic' };

/** What the agent does now, what that rests on, and a button for everything else it could do. */
export function AgentMode({ value, published }: { value: AgentTopics; published: boolean }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const change = useChange();
  const { mode, mayEdit, connected, paused } = value;
  const usable = connected && !paused;
  const [name, help] = modes[usable ? mode : 'off'];
  // A topic that a team answers never waits for an approval.
  const own = value.topics.filter(({ route }) => route !== 'team');
  const approved = own.filter(({ approvedAt }) => approvedAt).length;
  const facts: [done: boolean, href: string, name: string, state: string][] = [
    [
      usable,
      '/settings/ai',
      t.factService,
      connected ? (paused ? t.factPausedNow : t.factServiceOn) : t.factServiceOff,
    ],
    [published, '#agent-who', t.agentWho, published ? t.factWordsOn : t.factWordsOff],
    [
      approved > 0,
      '#agent-topics',
      t.topicsTitle,
      own.length ? fill(t.factTopics, { done: count(approved), count: count(own.length) }) : t.factTopicsNone,
    ],
  ];
  async function turn(to: Mode) {
    const agreed =
      to !== 'automatic' ||
      (await ask({ title: t.modeAutomatic, detail: t.modeToAutomaticHelp, confirm: t.modeToAutomatic }));
    if (agreed) await run(() => change({ action: 'mode', mode: to }));
  }
  return (
    <section className="flow-state" data-on={usable && mode !== 'off' ? '' : undefined} aria-live="polite">
      <div>
        <h2>{t[name]}</h2>
        <p className="muted">{usable ? t[help] : connected ? t.modePausedHelp : t.modeNeedsService}</p>
      </div>
      {!usable ? (
        <Link className="button primary" href="/settings/ai">
          {t.modeToService}
        </Link>
      ) : (
        mayEdit &&
        value.modes
          .filter((one) => one !== mode)
          .map((one) => (
            <button
              key={one}
              className={one === upwards[mode] ? 'primary' : 'quiet'}
              disabled={busy}
              onClick={() => void turn(one)}
            >
              {t[one === 'drafts' && mode === 'automatic' ? 'modeBackToDrafts' : switches[one]]}
            </button>
          ))
      )}
      <ol className="flow-path agent-facts" aria-label={t.agentNeeds}>
        {facts.map(([done, href, name, state]) => (
          <li key={href} data-reached={done ? '' : undefined}>
            <Link href={href}>{name}</Link>
            <span className="muted">{state}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Topics({ value }: { value: AgentTopics }) {
  const t = useText();
  const { topics, teams, mayEdit } = value;
  const [reading, setReading] = useState<string>();
  const read = topics.find(({ id }) => id === reading);
  return (
    <section className="panel chat-panel" aria-labelledby="agent-topics">
      <div className="kind-name">
        <span className="sign" aria-hidden="true">
          <Icon name="tag" />
        </span>
        <h2 id="agent-topics">{t.topicsTitle}</h2>
      </div>
      <p className="muted">{t.topicsHelp}</p>
      {!mayEdit && <p className="muted">{t.agentLeadOnly}</p>}
      {topics.length ? (
        <ul className="lines">
          {topics.map((topic) => (
            <Line
              key={topic.id}
              topic={topic}
              teams={teams}
              mayEdit={mayEdit}
              onRead={() => setReading(topic.id)}
            />
          ))}
        </ul>
      ) : (
        <Empty icon="tag" title={t.topicsEmpty} />
      )}
      {mayEdit && topics.some(({ route }) => route !== 'team') && (
        <p className="small">
          {t.topicTestHelp}{' '}
          <Link className="line-link" href="/settings/agent-tests">
            {t.topicTestLink}
          </Link>
        </p>
      )}
      {mayEdit && (
        <Fold key={topics.map(({ id }) => id).join()} icon="plus" label={t.topicAdd}>
          <TopicForm teams={teams} save={t.topicAdd} />
        </Fold>
      )}
      {read && <Examples topic={read} onClose={() => setReading(undefined)} />}
    </section>
  );
}

function Line({
  topic,
  teams,
  mayEdit,
  onRead,
}: {
  topic: AgentTopic;
  teams: AgentTopics['teams'];
  mayEdit: boolean;
  onRead: () => void;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, ask } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const change = useChange();
  const name = useTopicName()(topic);
  const helper = (locale === 'ar' ? topic.helperAr : topic.helperEn) ?? '';
  const team = teams.find(({ id }) => id === topic.team)?.name ?? '';
  const loses = async (title: string, detail: string, confirm: string, action: string) => {
    if (await ask({ title, detail, confirm })) await run(() => change({ action, id: topic.id }));
  };
  return (
    <m.li layout="position" className="topic">
      <div className="stack tight">
        <strong>
          <bdi>{name}</bdi>
        </strong>
        <p>
          <bdi>{topic.about}</bdi>
        </p>
        {topic.teamGone ? (
          <State tone="bad">{t.topicTeamGone}</State>
        ) : (
          <p className="topic-by small">
            <Icon name={routeIcons[topic.route]} size={18} />
            <span>
              {topic.route === 'agent'
                ? t.topicByAgent
                : fill(topic.route === 'team' ? t.topicByTeam : t.topicByLink, {
                    helper,
                    team,
                    link: topic.link ?? '',
                  })}{' '}
              {!topic.sells && t.topicNoSales}
            </span>
          </p>
        )}
        {topic.approvedAt ? (
          <State tone="good">
            {fill(t.topicApproved, { by: topic.approvedBy ?? '', time: date(topic.approvedAt) })}
          </State>
        ) : (
          topic.route !== 'team' && <State>{t.topicPending}</State>
        )}
      </div>
      {mayEdit && (
        <div className="actions">
          {/* A saved change closes the form, and a refused one leaves the words in it. */}
          <Fold
            key={JSON.stringify([
              topic.nameEn,
              topic.nameAr,
              topic.about,
              topic.route,
              topic.team,
              topic.link,
              topic.helperEn,
              topic.helperAr,
              topic.sells,
            ])}
            icon="edit"
            label={
              <span>
                {t.topicEdit}
                <span className="sr-only">: {name}</span>
              </span>
            }
          >
            <TopicForm topic={topic} teams={teams} save={t.saveFlow} />
          </Fold>
          <button
            className="quiet"
            aria-label={`${fill(t.topicExamples, { count: count(topic.examples) })}. ${name}`}
            onClick={onRead}
          >
            <Icon name="chat" size={20} />
            {fill(t.topicExamples, { count: count(topic.examples) })}
          </button>
          {topic.approvedAt && (
            <button
              className="quiet"
              disabled={busy}
              aria-label={`${t.topicWithdraw}: ${name}`}
              onClick={() => void loses(name, t.topicArchiveApproved, t.topicWithdraw, 'withdraw')}
            >
              <Icon name="undo" size={20} />
              {t.topicWithdraw}
            </button>
          )}
          <button
            className="danger at-end"
            disabled={busy}
            aria-label={`${t.topicArchive}: ${name}`}
            onClick={() =>
              void loses(
                name,
                topic.approvedAt ? t.topicArchiveApproved : t.topicArchiveHelp,
                t.topicArchive,
                'archive',
              )
            }
          >
            {t.topicArchive}
          </button>
        </div>
      )}
    </m.li>
  );
}

const routes = [
  ['agent', 'routeAgent'],
  ['team', 'routeTeam'],
  ['link', 'routeLink'],
] as const;

function TopicForm({
  topic,
  teams,
  save,
}: {
  topic?: AgentTopic;
  teams: AgentTopics['teams'];
  save: string;
}) {
  const t = useText();
  const { submit } = useWorkspace();
  const change = useChange();
  const [route, setRoute] = useState<AgentTopic['route']>(topic?.route ?? 'agent');
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (fields) => {
          const said = (name: string) => fields.get(name) || undefined;
          return change({
            action: 'topic',
            id: topic?.id,
            nameEn: said('nameEn'),
            nameAr: said('nameAr'),
            about: said('about'),
            sells: fields.has('sells'),
            route,
            ...(route !== 'agent' && { helperEn: said('helperEn'), helperAr: said('helperAr') }),
            ...(route === 'team' && { team: said('team') }),
            ...(route === 'link' && { link: said('link') }),
          });
        })
      }
    >
      <div className="fields">
        <label>
          {t.stageNameEn}
          <input name="nameEn" lang="en" dir="ltr" required maxLength={60} defaultValue={topic?.nameEn} />
        </label>
        <label>
          {t.stageNameAr}
          <input name="nameAr" lang="ar" dir="rtl" required maxLength={60} defaultValue={topic?.nameAr} />
        </label>
      </div>
      <label>
        {t.topicAbout}
        <textarea name="about" rows={2} dir="auto" required maxLength={300} defaultValue={topic?.about} />
        <span className="hint">{t.topicAboutHelp}</span>
      </label>
      <div>
        <label className="toggle">
          <input
            type="checkbox"
            name="sells"
            defaultChecked={topic?.sells ?? true}
            aria-describedby={`sells-${topic?.id ?? 'new'}`}
          />
          {t.topicSells}
        </label>
        <p id={`sells-${topic?.id ?? 'new'}`} className="hint">
          {t.topicSellsHelp}
        </p>
      </div>
      <label>
        {t.topicRoute}
        <select value={route} onChange={(event) => setRoute(event.target.value as AgentTopic['route'])}>
          {routes.map(([value, label]) => (
            <option key={value} value={value}>
              {t[label]}
            </option>
          ))}
        </select>
      </label>
      {route === 'team' &&
        (teams.length ? (
          <label>
            {t.topicTeam}
            <select name="team" required defaultValue={topic?.teamGone ? '' : (topic?.team ?? '')}>
              <option value="" disabled>
                {t.topicTeam}
              </option>
              {teams.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p role="status">{t.topicNoTeams}</p>
        ))}
      {route === 'link' && (
        <label>
          {t.topicLink}
          <input
            name="link"
            type="url"
            dir="ltr"
            required
            maxLength={500}
            pattern="https://.+"
            placeholder="https://"
            defaultValue={topic?.link ?? ''}
          />
        </label>
      )}
      {route !== 'agent' && (
        <div className="fields">
          <label>
            {t.topicHelperEn}
            <input
              name="helperEn"
              lang="en"
              dir="ltr"
              required
              maxLength={60}
              defaultValue={topic?.helperEn ?? ''}
            />
          </label>
          <label>
            {t.topicHelperAr}
            <input
              name="helperAr"
              lang="ar"
              dir="rtl"
              required
              maxLength={60}
              defaultValue={topic?.helperAr ?? ''}
            />
          </label>
        </div>
      )}
      {topic?.tested && <p className="hint">{t.topicChangeTested}</p>}
      <div>
        <Save disabled={route === 'team' && !teams.length}>{save}</Save>
      </div>
    </form>
  );
}

function Examples({ topic, onClose }: { topic: AgentTopic; onClose: () => void }) {
  const t = useText();
  const { active, busy, notice, run } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const change = useChange();
  const name = useTopicName()(topic);
  const { value, error, retry } = useRecord<TopicExamples>(`${topicsPath}?topic=${topic.id}`);
  return (
    <Dialog title={fill(t.topicReadTitle, { topic: name })} onClose={onClose}>
      <p className="muted">{t.topicReadHelp}</p>
      {error && <LoadFault label={t.topicReadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value?.examples.length === 0 && <Empty icon="chat" title={t.topicReadNone} />}
      {value && value.examples.length > 0 && (
        <ul className="verdicts">
          {value.examples.map((example) => (
            <Example key={`${example.id} ${example.judged}`} example={example} judging={topic.tested} />
          ))}
        </ul>
      )}
      {/* A mark and an approval count only once the topic passed its test, so nothing asks for them before. */}
      {value && topic.tested && !topic.approvedAt && (
        <div className="stack tight">
          <p role="status">
            {fill(t.topicRight, {
              right: count(topic.right),
              needed: count(value.enough),
              wrong: count(topic.wrong),
            })}
          </p>
          <ShareBar share={topic.right / value.enough} good={topic.right >= value.enough} />
        </div>
      )}
      {notice && <p role="alert">{t[notice]}</p>}
      <div className="row row-end">
        <button className="quiet" onClick={onClose}>
          {t.close}
        </button>
        {value && topic.tested && !topic.approvedAt && (
          <button
            className="primary"
            disabled={busy || topic.right < value.enough}
            onClick={() => void run(() => change({ action: 'approve', id: topic.id }))}
          >
            {t.topicApprove}
          </button>
        )}
      </div>
    </Dialog>
  );
}

function Example({ example, judging }: { example: TopicExample; judging: boolean }) {
  const t = useText();
  const { active, busy, run, submit } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const change = useChange();
  const judge = (verdict: object) => change({ action: 'judge', draft: example.id, ...verdict });
  return (
    <li className="verdict stack">
      <div className="exchange">
        <div className="stack tight">
          <span className="small muted">
            {t.topicAsked} · {date(example.at)}
          </span>
          <p className="message incoming" dir="auto">
            {example.asked}
          </p>
        </div>
        <Bubble label={t.topicReply} language={example.language} text={example.reply} />
      </div>
      {example.judged && (
        <State tone={example.judged === 'right' ? 'good' : 'bad'}>
          {example.judged === 'right' ? t.judgedRight : fill(t.judgedWrong, { note: example.note ?? '' })}
        </State>
      )}
      {judging && (
        <div className="actions">
          {example.judged !== 'right' && (
            <button className="quiet" disabled={busy} onClick={() => void run(() => judge({ right: true }))}>
              <Icon name="check" size={20} />
              {t.judgeRight}
            </button>
          )}
          {example.judged !== 'wrong' && (
            <Fold icon="close" label={t.judgeWrong}>
              <form
                className="stack"
                onSubmit={(event) =>
                  submit(event, (fields) => judge({ right: false, note: fields.get('note') }))
                }
              >
                <label>
                  {t.judgeWhy}
                  <input name="note" required maxLength={300} dir="auto" autoComplete="off" />
                </label>
                <div>
                  <Save className="quiet">{t.judgeSave}</Save>
                </div>
              </form>
            </Fold>
          )}
        </div>
      )}
    </li>
  );
}
