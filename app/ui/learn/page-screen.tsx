'use client';

import type { ReactNode } from 'react';
import { initials } from '../frame';
import { Icon, type IconName } from '../icons';
import { usePreferences } from '../preferences';
import { formatsFor } from '../session';
import { ThreadLine } from '../thread-line';
import { State } from '../toolbar';
import {
  pageShown,
  seen,
  type Block,
  type LessonContent,
  type Row,
  type Shown,
  type Value,
  type Words,
} from './content';
import { useHost } from './host';
import { usePick } from './load';
import { Press, Spot, Typed, useStage } from './stage';

const rails: Record<'app' | 'console', IconName[]> = {
  app: ['today', 'inbox', 'tasks', 'customers', 'sales', 'overview', 'learn', 'settings'],
  console: ['steps', 'building', 'coins', 'globe', 'palette', 'check', 'bell'],
};

/** A value in the reader's language, and as text when it was typed during the lesson. */
function useSay(shown: Shown) {
  const pick = usePick();
  const { locale } = usePreferences();
  const { currency } = useHost();
  // Times in a lesson are made up, so they are the same wherever somebody reads them.
  const { money, count, left } = formatsFor(locale, 'UTC');
  return (value: Value): string => {
    if (typeof value === 'number') return count(value);
    if (typeof value === 'string' || 'en' in value) return pick(value);
    if ('money' in value) return money(value.money, currency);
    if ('percent' in value)
      return new Intl.NumberFormat(locale, { style: 'percent' }).format(value.percent / 100);
    if ('minutes' in value) return left(value.minutes);
    if ('date' in value)
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(value.date),
      );
    if ('time' in value)
      return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'UTC' }).format(
        new Date(`2026-01-05T${value.time}:00Z`),
      );
    const held = shown[value.from];
    return held === undefined || held === null || held === false
      ? ''
      : typeof held === 'string'
        ? held
        : typeof held === 'number'
          ? count(held)
          : pick(held as Words);
  };
}
const tones = { good: 'good', wait: 'wait', bad: 'bad', plain: 'off' } as const;

/** Any page of the product, drawn small from a description. It uses the product's own words and parts. */
export function PageScreen({ pages, shown }: { pages: NonNullable<LessonContent['pages']>; shown: Shown }) {
  const say = useSay(shown);
  const { title, nav, frame = 'app', blocks } = pageShown(pages, shown);
  const icons = frame === 'app' || frame === 'console' ? rails[frame] : undefined;
  return (
    <div className={`stage-page is-${frame}`}>
      {icons && (
        <div className="stage-rail">
          {icons.map((icon) => (
            <span key={icon} className={icon === nav ? 'is-here' : undefined}>
              <Icon name={icon} size={20} />
            </span>
          ))}
        </div>
      )}
      <div className="stage-scroll" key={(shown.page as string) ?? 'first'}>
        <div className="stage-body">
          <h3 className="stage-title">{say(title)}</h3>
          <Blocks blocks={blocks} shown={shown} />
        </div>
      </div>
    </div>
  );
}

const Blocks = ({ blocks, shown }: { blocks: Block[]; shown: Shown }) => (
  <>
    {blocks.map((block, index) =>
      seen(block, shown) ? <Part key={`${index}/${block.at ?? ''}`} block={block} shown={shown} /> : null,
    )}
  </>
);

const Named = ({ at, className, children }: { at?: string; className?: string; children: ReactNode }) =>
  at ? (
    <Spot name={at} className={className}>
      {children}
    </Spot>
  ) : (
    <div className={className}>{children}</div>
  );

function Part({ block, shown }: { block: Block; shown: Shown }) {
  const say = useSay(shown);
  const { completion } = useHost();
  const { live, into, draft, write } = useStage();
  const { at } = block;
  const inside = (parts: Block[]) => <Blocks blocks={parts} shown={shown} />;

  if ('text' in block)
    return (
      <Named at={at} className={`arrives ${block.quiet ? 'muted small' : ''}`}>
        <p dir="auto">{say(block.text)}</p>
      </Named>
    );
  if ('heading' in block)
    return (
      <Named at={at} className="arrives">
        <h4>{say(block.heading)}</h4>
      </Named>
    );
  if ('card' in block)
    return (
      <Named at={at} className="panel stage-card arrives">
        {(block.card || block.end) && (
          <div className="stage-card-head">
            {block.card && <h4>{say(block.card)}</h4>}
            {block.end && <State tone={tones[block.end[0]]}>{say(block.end[1])}</State>}
          </div>
        )}
        {inside(block.parts)}
      </Named>
    );
  if ('sides' in block)
    return (
      <Named at={at} className="stage-sides">
        {block.sides.map((parts, index) => (
          <div key={index} className="stage-stack">
            {inside(parts)}
          </div>
        ))}
      </Named>
    );
  if ('line' in block)
    return (
      <Named at={at} className="stage-buttons">
        {inside(block.line)}
      </Named>
    );
  if ('field' in block) {
    const { field, value, fill, tall } = block;
    const typed = fill ? say({ from: fill }) : '';
    const name = say(field);
    const box = { 'data-spot': at, 'aria-label': name, value: draft, dir: 'auto' as const, maxLength: 200 };
    return (
      <div className="stage-label arrives">
        <span className="small">{name}</span>
        {live && fill && into === fill && !typed ? (
          tall ? (
            <textarea rows={2} {...box} onChange={(event) => write(event.target.value)} />
          ) : (
            <input {...box} onChange={(event) => write(event.target.value)} />
          )
        ) : (
          <div data-spot={at} className={`stage-field ${tall ? 'is-tall' : ''}`} dir="auto">
            {typed ? <Typed key={typed} text={typed} /> : value !== undefined ? say(value) : '\u00a0'}
          </div>
        )}
      </div>
    );
  }
  if ('button' in block)
    return (
      <Press
        name={at ?? 'other'}
        className={`${block.main ? 'primary' : block.danger ? 'danger' : 'quiet'} arrives`}
      >
        {block.icon && <Icon name={block.icon} size={20} />}
        {say(block.button)}
      </Press>
    );
  if ('toggle' in block) {
    const on = !!shown[block.on];
    return (
      <Press name={at ?? 'other'} className="text stage-switch arrives" aria-pressed={on}>
        <span className={`stage-knob ${on ? 'is-on' : ''}`} aria-hidden="true" />
        <span className="stage-words">
          {say(block.toggle)}
          {block.note && <span className="muted small">{say(block.note)}</span>}
        </span>
      </Press>
    );
  }
  if ('choice' in block)
    return (
      <Named at={at} className="stage-label arrives">
        {block.choice && <span className="small">{say(block.choice)}</span>}
        <div className="stage-options">
          {block.options.map((option) => {
            const chosen = shown[block.chosen] === option.at;
            return (
              <Press
                key={option.at}
                name={option.at}
                className={`quiet stage-option ${chosen ? 'is-chosen' : ''}`}
                aria-pressed={chosen}
              >
                {chosen && <Icon name="check" size={16} />}
                {say(option.label)}
              </Press>
            );
          })}
        </div>
      </Named>
    );
  if ('rows' in block)
    return (
      <Named at={at} className="stage-rows">
        {block.rows
          .filter((row) => seen(row, shown))
          .map((row, index) => (
            <Line key={row.at ?? index} row={row} say={say} />
          ))}
      </Named>
    );
  if ('figures' in block)
    return (
      <Named at={at} className="stage-figures">
        {block.figures
          .filter((figure) => seen(figure, shown))
          .map((figure, index) => {
            const words = (
              <>
                <span className="muted small">{say(figure.label)}</span>
                <strong className="stage-figure" key={say(figure.value)}>
                  <bdi>{say(figure.value)}</bdi>
                </strong>
                {figure.note !== undefined && <span className="muted small">{say(figure.note)}</span>}
              </>
            );
            return figure.at ? (
              <Press key={figure.at} name={figure.at} className="quiet stage-tile arrives">
                {words}
              </Press>
            ) : (
              <div key={index} className="stage-tile arrives">
                {words}
              </div>
            );
          })}
      </Named>
    );
  if ('bars' in block)
    return (
      <Named at={at} className="stage-bars">
        {block.bars
          .filter((bar) => seen(bar, shown))
          .map((bar, index) => {
            const words = (
              <>
                <span>{say(bar.label)}</span>
                <bdi>{say(bar.value)}</bdi>
                <span className="stage-bar" aria-hidden="true">
                  <i style={{ inlineSize: `${bar.size * 100}%`, animationDelay: `${index * 90}ms` }} />
                </span>
              </>
            );
            return bar.at ? (
              <Press key={bar.at} name={bar.at} className="text">
                {words}
              </Press>
            ) : (
              <div key={index}>{words}</div>
            );
          })}
      </Named>
    );
  if ('state' in block)
    return (
      <Named at={at} className="arrives">
        <State tone={tones[block.state[0]]} icon={block.icon}>
          {say(block.state[1])}
        </State>
      </Named>
    );
  if ('thread' in block)
    return (
      <Named at={at}>
        <ThreadLine
          stage={block.thread === 'Fulfilled' ? completion : block.thread}
          completion={completion}
        />
      </Named>
    );
  if ('message' in block)
    return (
      <Named
        at={at}
        className={`message ${block.from === 'customer' ? 'arrives' : block.from === 'note' ? 'note arrives' : 'outgoing flies'}`}
      >
        <p dir="auto">{say(block.message)}</p>
        {block.meta !== undefined && <span className="meta">{say(block.meta)}</span>}
      </Named>
    );
  if ('board' in block)
    return (
      <Named at={at} className="stage-board">
        {block.board.map((column, index) => (
          <div key={index}>
            <h4 className="small">{say(column.title)}</h4>
            {column.cards
              .filter((card) => seen(card, shown))
              .map((card, order) => (
                <Line key={card.at ?? order} row={card} say={say} />
              ))}
          </div>
        ))}
      </Named>
    );
  if ('ask' in block)
    return (
      <div className="stage-veil">
        <Named at={at} className="stage-ask arrives">
          <h4>{say(block.ask)}</h4>
          {inside(block.parts)}
        </Named>
      </div>
    );
  return (
    <Named at={at} className="stage-drop arrives">
      <Icon name={block.icon ?? 'attach'} size={28} />
      <span>{say(block.drop)}</span>
    </Named>
  );
}

function Line({ row, say }: { row: Row; say: (value: Value) => string }) {
  const title = say(row.title);
  const words = (
    <>
      {row.person ? (
        <span className="avatar" aria-hidden="true">
          {initials(title)}
        </span>
      ) : (
        row.icon && <Icon name={row.icon} size={20} />
      )}
      <span className="stage-words">
        <strong dir="auto">{title}</strong>
        {row.note !== undefined && <span className="muted small">{say(row.note)}</span>}
      </span>
      {(row.end !== undefined || row.state) && (
        <span className="stage-row-end">
          {row.end !== undefined && <bdi>{say(row.end)}</bdi>}
          {row.state && <State tone={tones[row.state[0]]}>{say(row.state[1])}</State>}
        </span>
      )}
    </>
  );
  return row.at ? (
    <Press name={row.at} className="stage-row arrives">
      {words}
    </Press>
  ) : (
    <div className="stage-row arrives">{words}</div>
  );
}
