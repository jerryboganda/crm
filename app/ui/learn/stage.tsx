'use client';

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';

type Held = {
  live: boolean;
  pressed?: string;
  press: (name: string) => void;
  draft: string;
  write: (text: string) => void;
  /** The box of a page that is written in now, by its `fill`. */
  into?: string;
};
const StageContext = createContext<Held>({
  live: false,
  press() {},
  draft: '',
  write() {},
});
export const useStage = () => useContext(StageContext);

/** Words that appear one after another, the way somebody types them. */
export const Typed = ({ text }: { text: string }) => (
  <>
    {text.split(' ').map((word, at) => (
      <span key={at} className="stage-word" style={{ animationDelay: `${at * 55}ms` }}>
        {word}{' '}
      </span>
    ))}
  </>
);

/** A part of the small screen that a scene can look at. */
export const Spot = ({ name, ...rest }: { name: string } & ComponentProps<'div'>) => (
  <div data-spot={name} {...rest} />
);

/** A control of the small screen. While a scene plays the pointer presses it, in practice the person does. */
export function Press({
  name,
  className = 'quiet',
  ...rest
}: { name: string } & Omit<ComponentProps<'button'>, 'name'>) {
  const { pressed, press } = useStage();
  return (
    <button
      type="button"
      data-spot={name}
      className={`${className} ${pressed === name ? 'is-pressed' : ''}`}
      onClick={() => press(name)}
      {...rest}
    />
  );
}

type Box = { x: number; y: number; width: number; height: number };
/** Where a part lies in the small screen, whatever the camera does. */
function boxOf(world: HTMLElement, names: (string | undefined)[]): Box | undefined {
  for (const name of names) {
    const part = name && world.querySelector<HTMLElement>(`[data-spot="${name}"]`);
    if (!part || !part.offsetWidth) continue;
    let [x, y] = [0, 0];
    for (let at: HTMLElement | null = part; at && at !== world; at = at.offsetParent as HTMLElement | null) {
      x += at.offsetLeft - (at === part ? 0 : at.scrollLeft);
      y += at.offsetTop - (at === part ? 0 : at.scrollTop);
    }
    return { x, y, width: part.offsetWidth, height: part.offsetHeight };
  }
}
const same = (one?: object, other?: object) => JSON.stringify(one) === JSON.stringify(other);
/** The place of the ring around a part, which stays in the picture on every side. */
function inside(part: Box | undefined, width: number, height: number) {
  if (!part) return;
  const [x, y] = [Math.max(2, part.x - 5), Math.max(2, part.y - 5)];
  return {
    x,
    y,
    width: Math.min(part.x + part.width + 5, width - 2) - x,
    height: Math.min(part.y + part.height + 5, height - 2) - y,
  };
}
const between = (least: number, value: number, most: number) => Math.max(least, Math.min(value, most));

export function Stage({
  label,
  live = false,
  paused = false,
  look,
  hand,
  pressed,
  ring,
  pulse = 0,
  draft = '',
  into,
  onPress = () => {},
  onWrite = () => {},
  children,
}: {
  label: string;
  /** The person works here. Otherwise the picture is only looked at, and the words beside it say the same. */
  live?: boolean;
  paused?: boolean;
  look?: string;
  /** Where the pointer is. */
  hand?: string;
  pressed?: string;
  /** Parts to put a ring around: the first of them that is there. */
  ring?: (string | undefined)[];
  /** Goes up with each pulse of the ring. */
  pulse?: number;
  draft?: string;
  into?: string;
  onPress?: (name: string) => void;
  onWrite?: (text: string) => void;
  children: ReactNode;
}) {
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState({ x: 0, y: 0, scale: 1 });
  const [places, setPlaces] = useState<{ hand?: Box; ring?: Box }>({});
  const [, resized] = useState(0);

  useEffect(() => {
    const watch = new ResizeObserver(() => resized((count) => count + 1));
    watch.observe(view.current!);
    return () => watch.disconnect();
  }, []);

  // The result of a press moves what is around it, so the places are measured after every change.
  useLayoutEffect(() => {
    const [width, height] = [view.current!.clientWidth, view.current!.clientHeight];
    // A page longer than the stage moves up until the part stands in the middle, as somebody would scroll it.
    const page = live ? null : world.current!.querySelector<HTMLElement>('.stage-body');
    const part = page && boxOf(page, [look, hand]);
    const up = part
      ? Math.round(between(0, part.y + part.height / 2 - height / 2, Math.max(0, page.offsetHeight - height)))
      : 0;
    if (page) page.style.transform = up ? `translateY(${-up}px)` : '';
    const placed = (names: (string | undefined)[]) => {
      const box = boxOf(world.current!, names);
      const moves = box && page && names.some((name) => name && page.querySelector(`[data-spot="${name}"]`));
      return moves ? { ...box, y: box.y - up } : box;
    };
    const seen = look && !live ? placed([look]) : undefined;
    // Closer only to a small part. A wide one would lose its edges for nothing.
    const scale = seen && width >= 560 && seen.width * 1.24 < width * 0.8 ? 1.24 : 1;
    const next =
      seen && scale > 1
        ? {
            x: Math.round(between(width - width * scale, width / 2 - (seen.x + seen.width / 2) * scale, 0)),
            y: Math.round(
              between(height - height * scale, height / 2 - (seen.y + seen.height / 2) * scale, 0),
            ),
            scale,
          }
        : { x: 0, y: 0, scale: 1 };
    if (!same(next, camera)) setCamera(next);
    const found = {
      hand: hand ? placed([hand]) : undefined,
      ring: ring && inside(placed(ring), width, height),
    };
    if (!same(found, places)) setPlaces(found);
  });

  // Practice scrolls by itself only to show where something is.
  const [ringed] = ring ?? [];
  useEffect(() => {
    if (live && pulse && ringed)
      world
        .current!.querySelector(`[data-spot="${ringed}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [live, pulse, ringed]);

  useEffect(() => {
    for (const move of view.current!.getAnimations({ subtree: true }))
      if (paused) move.pause();
      else if (move.playState === 'paused') move.play();
  }, [paused]);

  return (
    <div
      ref={view}
      className={`lesson-stage ${live ? 'is-live' : ''}`}
      role={live ? 'group' : undefined}
      aria-label={live ? label : undefined}
      aria-hidden={live ? undefined : true}
      inert={!live}
    >
      <div
        ref={world}
        className="stage-world"
        onScrollCapture={() => resized((count) => count + 1)}
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
        }}
      >
        <StageContext value={{ live, pressed, press: onPress, draft, write: onWrite, into }}>
          {children}
        </StageContext>
        {places.ring && (
          <span
            key={pulse}
            className={`stage-ring ${pulse ? 'is-pulsing' : ''}`}
            style={{
              transform: `translate(${places.ring.x}px, ${places.ring.y}px)`,
              width: places.ring.width,
              height: places.ring.height,
            }}
          />
        )}
        {!live && (
          <span
            className={`stage-hand ${places.hand ? 'is-shown' : ''} ${pressed ? 'is-down' : ''}`}
            style={
              places.hand && {
                transform: `translate(${places.hand.x + places.hand.width / 2}px, ${places.hand.y + places.hand.height * 0.6}px)`,
              }
            }
          >
            <svg viewBox="0 0 24 24" width="30" height="30">
              <path d="M5 3l14 8.2-6.1 1.5L9.6 18z" />
            </svg>
          </span>
        )}
      </div>
    </div>
  );
}
