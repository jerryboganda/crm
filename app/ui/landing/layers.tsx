'use client';

import * as m from 'motion/react-m';
import { useMotionValueEvent, useScroll, useSpring, useTransform } from 'motion/react';
import { useRef, useState } from 'react';
import { Icon } from '../icons';
import { initials } from '../frame';
import { usePreferences, useText } from '../preferences';
import { ThreadStroke } from '../thread-line';

/** The scroll at which each promise has the floor. Before the first and after the last the screen is whole. */
const turns = [0.1, 0.3, 0.5, 0.7, 0.88];

/**
 * Four promises, each kept by one layer of the working screen. Scrolling takes the screen apart, holds up the layer
 * that keeps the promise, and puts it together again. Without room or without motion it stays whole beside the words.
 */
export function Layers({ price }: { price: number }) {
  const t = useText();
  const { locale } = usePreferences();
  const track = useRef<HTMLElement>(null);
  const [on, setOn] = useState(-1);
  const { scrollYProgress } = useScroll({
    target: track,
    offset: ['start start', 'end end'],
  });
  useMotionValueEvent(scrollYProgress, 'change', (at) => {
    const turn = turns.findIndex((from, index) => at >= from && at < (turns[index + 1] ?? 0));
    setOn(turn);
  });
  const calm = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 26,
    mass: 0.4,
  });
  const side = locale === 'ar' ? 1 : -1;
  const rotateX = useTransform(calm, [0, 0.1, 0.84, 0.97], [0, 50, 50, 0]);
  const rotateZ = useTransform(calm, [0, 0.1, 0.84, 0.97], [0, 30 * side, 38 * side, 0]);
  const scale = useTransform(calm, [0, 0.1, 0.84, 0.97], [0.94, 0.88, 0.88, 1]);
  const drawn = useTransform(calm, [0.06, 0.9], [0, 1]);
  const money = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EGP',
  }).format(price / 100);
  const facts = [
    [t.factMoney, t.factMoneyText],
    [t.factAi, t.factAiText],
    [t.factStop, t.factStopText],
    [t.factData, t.factDataText],
  ];
  const people = [
    [t.morningA, t.morningAWait],
    [t.morningB, t.morningBWait],
    [t.morningC, t.morningCWait],
    [t.morningD, t.morningDWait],
  ];
  const layer = (own: number) => ({
    'data-up': on === own || undefined,
    'data-apart': on >= 0 || undefined,
  });
  return (
    <section ref={track} className="layers" aria-labelledby="landing-facts">
      <div className="layers-stage">
        <div className="layers-say">
          <h2 id="landing-facts">{t.landingFacts}</h2>
          <div className="layers-facts">
            <span className="layers-line" aria-hidden="true">
              <m.i style={{ scaleY: drawn }} />
            </span>
            <dl>
              {facts.map(([name, text], index) => (
                <div key={name} data-on={on === index || undefined}>
                  <dt>{name}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <div className="layers-view" aria-hidden="true">
          <m.div className="layers-box" style={{ rotateX, rotateZ, scale }}>
            <div className="layer layer-base" {...layer(3)}>
              <span className="layer-rail">
                <Icon name="inbox" size={18} />
                <Icon name="customers" size={18} />
                <Icon name="sales" size={18} />
              </span>
              <span className="layer-list">
                {people.map(([name, wait]) => (
                  <span key={name}>
                    <span className="avatar">{initials(name)}</span>
                    <span>
                      <b>{name}</b>
                      <small>{wait}</small>
                    </span>
                  </span>
                ))}
                <span className="layer-copy">
                  <Icon name="download" size={18} />
                  {t.sceneCopy}
                </span>
              </span>
            </div>
            <div className="layer layer-talk" {...layer(2)}>
              <span className="is-incoming">{t.morningBWhy}</span>
              <span className="layer-held">
                <Icon name="pause" size={16} />
                {t.sceneHeld}
              </span>
            </div>
            <div className="layer layer-draft" {...layer(1)}>
              <small>{t.sceneDraft}</small>
              <span>{t.sceneDraftText}</span>
              <span className="layer-send">
                {t.sceneSend}
                <Icon name="send" size={16} />
              </span>
            </div>
            <div className="layer layer-money" {...layer(0)}>
              <small>{t.scenePaid}</small>
              <strong>
                <bdi>{money}</bdi>
              </strong>
              <span className="threadline">
                <ThreadStroke reached={1} />
              </span>
            </div>
          </m.div>
        </div>
      </div>
    </section>
  );
}
