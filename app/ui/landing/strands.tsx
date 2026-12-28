'use client';

import { useEffect, useRef } from 'react';

const each = 8;
const samples = 44;
/** Where along the way the strands have become one rope. */
const joined = 0.6;
const smooth = (at: number) => at * at * (3 - 2 * at);
const mix = (from: number, to: number, share: number) => from + (to - from) * share;

type Place = {
  /** On a phone the strands run down the page, so the two axes change places. */
  down: boolean;
  starts: { along: number; across: number }[];
  end: { along: number; across: number };
};

/**
 * Every channel sends its strands into one line, which ends in the chat beside the headline. They give way to the
 * pointer and come to rest with it. `pulse` sends one message down the line each time it changes.
 */
export function Strands({ pulse }: { pulse: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const send = useRef<(from: number) => void>(() => {});
  const first = useRef(true);

  useEffect(() => {
    if (first.current) return void (first.current = false);
    send.current(pulse);
  }, [pulse]);

  useEffect(() => {
    const element = canvas.current;
    const stage = element?.parentElement;
    const pen = element?.getContext('2d');
    if (!element || !stage || !pen) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let place: Place | undefined;
    let [width, height] = [0, 0];
    let colours = { strand: '', line: '' };
    let frame = 0;
    let last = 0;
    let time = 0;
    let shown = still.matches ? 1 : 0;
    let seen = true;
    /** How much the strands still sway. It falls to nothing once the pointer rests. */
    let sway = still.matches ? 0 : 1;
    const pointer = { x: 0, y: 0, toX: 0, toY: 0, push: 0, toPush: 0 };
    let runs: { from: number; at: number }[] = [];

    const measure = () => {
      const box = stage.getBoundingClientRect();
      const ratio = Math.min(devicePixelRatio, 2);
      [width, height] = [box.width, box.height];
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      const style = getComputedStyle(stage);
      colours = {
        strand: style.getPropertyValue('--rail-muted'),
        line: style.getPropertyValue('--signal'),
      };
      // `light-dark()` stays unresolved in a variable, so an element has to resolve it.
      const probe = stage.appendChild(document.createElement('i'));
      for (const name of ['strand', 'line'] as const) {
        probe.style.color = name === 'line' ? 'var(--signal)' : 'var(--rail-muted)';
        colours[name] = getComputedStyle(probe).color;
      }
      probe.remove();
      const labels = [...stage.querySelectorAll('[data-strand]')].map((label) =>
        label.getBoundingClientRect(),
      );
      const talk = stage.querySelector('[data-strand-end]')?.getBoundingClientRect();
      const card = stage.querySelector('.sale')?.getBoundingClientRect();
      if (!talk || !card || !labels.length) return void (place = undefined);
      const rtl = style.direction === 'rtl';
      const down = card.top > labels[0].bottom;
      place = {
        down,
        starts: labels.map((label) =>
          down
            ? {
                along: label.bottom - box.top + 6,
                across: label.left + label.width / 2 - box.left,
              }
            : {
                along: (rtl ? label.left - 10 : label.right + 10) - box.left,
                across: label.top + label.height / 2 - box.top,
              },
        ),
        end: down
          ? {
              along: card.top - box.top + 1,
              across: card.left + card.width / 2 - box.left,
            }
          : {
              along: (rtl ? card.right - 1 : card.left + 1) - box.left,
              across: talk.top + talk.height * 0.62 - box.top,
            },
      };
    };

    /** One strand at a share of its way. */
    const pointOn = ({ down, starts, end }: Place, bundle: number, strand: number, at: number) => {
      const start = starts[bundle];
      const phase = bundle * 1.7 + strand * 0.785;
      const spread = (strand - (each - 1) / 2) * (down ? 3 : 2.2);
      const twist = Math.sin(phase + Math.max(0, at - joined) * 26) * 9;
      const along = mix(start.along, end.along, at);
      const toRope = smooth(Math.min(1, at / joined));
      const loose = at > joined ? (1 - at) / (1 - joined) : 1;
      const wave =
        Math.sin(at * 7 + time * 1.4 + phase) * 11 * sway * Math.sin(Math.PI * Math.min(1, at / joined));
      const across = mix(start.across, end.across, toRope) + mix(spread, twist * loose, toRope) + wave;
      let [x, y] = down ? [across, along] : [along, across];
      if (pointer.push > 0.01) {
        const [dx, dy] = [x - pointer.x, y - pointer.y];
        const far = Math.hypot(dx, dy) || 1;
        const push = pointer.push * 34 * Math.exp(-((far / 110) ** 2)) * Math.min(1, at * 6, (1 - at) * 8);
        x += (dx / far) * push;
        y += (dy / far) * push;
      }
      return [x, y] as const;
    };

    const draw = () => {
      pen.clearRect(0, 0, width, height);
      if (!place) return;
      pen.lineCap = pen.lineJoin = 'round';
      pen.strokeStyle = colours.strand;
      for (let bundle = 0; bundle < place.starts.length; bundle++)
        for (let strand = 0; strand < each; strand++) {
          // The strands of one channel leave a moment after those of the channel before it.
          const reach = Math.max(0, Math.min(1, shown * 1.45 - bundle * 0.09 - strand * 0.02));
          if (!reach) continue;
          pen.globalAlpha = 0.24 + (0.46 * ((strand * 5 + bundle * 3) % each)) / each;
          pen.lineWidth = strand % 3 === 0 ? 1.8 : 1.1;
          pen.beginPath();
          for (let step = 0; step <= samples; step++) {
            const [x, y] = pointOn(place, bundle, strand, (step / samples) * reach);
            if (step) pen.lineTo(x, y);
            else pen.moveTo(x, y);
          }
          pen.stroke();
        }
      pen.globalAlpha = 1;
      // The one line, from where the strands have met to the chat.
      const reach = Math.max(0, Math.min(1, shown * 1.9 - 0.9));
      if (reach > 0) {
        pen.strokeStyle = colours.line;
        pen.lineWidth = 4.5;
        pen.beginPath();
        for (let step = 0; step <= samples; step++) {
          const at = mix(joined - 0.14, 1, (step / samples) * reach);
          let [x, y] = [0, 0];
          // Its middle is the middle of the rope, so it bends with the strands.
          for (let bundle = 0; bundle < place.starts.length; bundle++) {
            const [ax, ay] = pointOn(place, bundle, 0, Math.max(at, joined));
            const [bx, by] = pointOn(place, bundle, 4, Math.max(at, joined));
            x += (ax + bx) / 2 / place.starts.length;
            y += (ay + by) / 2 / place.starts.length;
          }
          if (at < joined) {
            const [bx, by] = pointOn(place, 1, 3, at);
            const near = smooth((at - joined + 0.14) / 0.14);
            const [ex, ey] = pointOn(place, 1, 3, joined);
            x = bx + (x - ex) * near;
            y = by + (y - ey) * near;
          }
          if (step) pen.lineTo(x, y);
          else pen.moveTo(x, y);
        }
        pen.stroke();
      }
      pen.fillStyle = colours.line;
      for (const { from, at } of runs) {
        const [x, y] = pointOn(place, from % place.starts.length, 3, smooth(at));
        pen.beginPath();
        pen.arc(x, y, 6.5 * Math.min(1, at * 8, (1 - at) * 8), 0, 7);
        pen.fill();
      }
    };

    const tick = (now: number) => {
      frame = 0;
      const passed = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      time += passed;
      shown = Math.min(1, shown + passed / 1.7);
      const ease = 1 - Math.exp(-passed * 9);
      pointer.x += (pointer.toX - pointer.x) * ease;
      pointer.y += (pointer.toY - pointer.y) * ease;
      pointer.push += (pointer.toPush - pointer.push) * ease;
      sway *= Math.exp(-passed * (shown < 1 ? 0 : 0.55));
      runs = runs.map((run) => ({ ...run, at: run.at + passed / 1.1 })).filter(({ at }) => at < 1);
      draw();
      const moving =
        shown < 1 || sway > 0.02 || runs.length > 0 || Math.abs(pointer.push - pointer.toPush) > 0.01;
      const follows =
        Math.hypot(pointer.x - pointer.toX, pointer.y - pointer.toY) > 0.5 && pointer.push > 0.01;
      if (seen && (moving || follows)) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (frame || !seen || still.matches) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const box = stage.getBoundingClientRect();
      [pointer.toX, pointer.toY] = [event.clientX - box.left, event.clientY - box.top];
      if (!pointer.toPush && pointer.push < 0.02) [pointer.x, pointer.y] = [pointer.toX, pointer.toY];
      pointer.toPush = 1;
      sway = Math.min(1, sway + 0.03);
      wake();
    };
    const leave = () => {
      pointer.toPush = 0;
      wake();
    };
    send.current = (from) => {
      if (still.matches) return;
      runs.push({ from, at: 0 });
      sway = Math.max(sway, 0.5);
      wake();
    };
    const again = () => {
      measure();
      draw();
      wake();
    };

    const size = new ResizeObserver(again);
    size.observe(stage);
    const card = stage.querySelector('.sale');
    if (card) size.observe(card);
    // A change of language or theme turns the page round without changing its size.
    const turned = new MutationObserver(() => requestAnimationFrame(again));
    turned.observe(document.documentElement, {
      attributeFilter: ['dir', 'data-theme'],
    });
    const sight = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen) wake();
    });
    sight.observe(stage);
    void document.fonts.ready.then(again);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      turned.disconnect();
      sight.disconnect();
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerleave', leave);
    };
  }, []);

  return <canvas ref={canvas} className="strands" aria-hidden="true" />;
}
