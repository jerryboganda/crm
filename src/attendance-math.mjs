/**
 * What the log of one shift adds up to. It runs on the server and in the browser and knows no time zone: every time is
 * an instant, so midnight and a clock change need no rule of their own.
 */

/** @typedef {{ from: string, until: string }} Span */
/** @typedef {{ startedAt: string, endedAt: string | null, breaks: Span[], onBreakSince: string | null }} ShiftTimes */
/** @typedef {[from: number, until: number]} Stretch in milliseconds */

const written = (/** @type {number} */ at) => new Date(at).toISOString();
const seconds = (/** @type {Stretch[]} */ stretches) =>
  Math.round(stretches.reduce((total, [from, until]) => total + until - from, 0) / 1000);

/** In order, with overlaps and pauses of up to `pause` joined. @param {Stretch[]} stretches @returns {Stretch[]} */
function merged(stretches, pause = 0) {
  /** @type {Stretch[]} */
  const whole = [];
  for (const [from, until] of stretches.toSorted((a, b) => a[0] - b[0])) {
    const last = whole.at(-1);
    if (last && from - last[1] <= pause) last[1] = Math.max(last[1], until);
    else whole.push([from, until]);
  }
  return whole;
}

/** What is left of each stretch inside `[from, until]`. @param {Stretch[]} stretches @returns {Stretch[]} */
const within = (stretches, from, until) =>
  stretches
    .map(([start, end]) => /** @type {Stretch} */ ([Math.max(start, from), Math.min(end, until)]))
    .filter(([start, end]) => end > start);

/** What is left of each stretch outside the holes, which are in order. @param {Stretch[]} stretches @param {Stretch[]} holes */
const without = (stretches, holes) =>
  holes.reduce(
    (/** @type {Stretch[]} */ rest, [from, until]) => [
      ...within(rest, -Infinity, from),
      ...within(rest, until, Infinity),
    ],
    stretches,
  );

/**
 * The stretches between one kind of event and another. One that never closed runs to `end`.
 * @param {{ kind: string, at: number }[]} events in order
 * @returns {Stretch[]}
 */
function between(events, opens, closes, end) {
  /** @type {Stretch[]} */
  const found = [];
  let since = null;
  for (const { kind, at } of events)
    if (kind === opens) since ??= at;
    else if (kind === closes && since !== null) {
      found.push([since, at]);
      since = null;
    }
  if (since !== null) found.push([since, end]);
  return found;
}

/**
 * Breaks come off the shift. Time without a connection is listed and stays in. Active time is an estimate from use of
 * the app, and nothing else is worked out from it.
 * @param {{ kind: string, at: string }[]} log in any order
 * @param {Span[]} use when somebody used the app, from every device
 * @param {{ idleMinutes: number, now?: string }} options `now` ends what still runs
 */
export function summarize(log, use, { idleMinutes, now = new Date().toISOString() }) {
  const events = log.map(({ kind, at }) => ({ kind, at: Date.parse(at) })).toSorted((a, b) => a.at - b.at);
  const first = (kind) => events.find((event) => event.kind === kind)?.at;
  const from = first('shift_started');
  if (from === undefined) throw new RangeError('A shift needs a start');
  const ended = events.findLast(({ kind }) => kind === 'shift_ended')?.at;
  const until = Math.max(from, ended ?? Date.parse(now));
  const shift = events.filter(({ at }) => at <= until);
  const breaks = merged(within(between(shift, 'break_started', 'break_ended', until), from, until));
  const disconnected = without(
    within(between(shift, 'disconnected', 'connected', until), from, until),
    breaks,
  );
  const used = use.map(({ from, until }) => /** @type {Stretch} */ ([Date.parse(from), Date.parse(until)]));
  const active = without(within(merged(used, idleMinutes * 60_000), from, until), breaks);
  const signedIn = first('signed_in');
  const listed = (/** @type {Stretch[]} */ stretches) =>
    stretches.map(([start, end]) => ({ from: written(start), until: written(end) }));
  const grossSeconds = seconds([[from, until]]);
  const breakSeconds = seconds(breaks);
  return {
    signedIn: signedIn === undefined ? null : written(signedIn),
    startedAt: written(from),
    endedAt: ended === undefined ? null : written(ended),
    breaks: listed(breaks),
    onBreak:
      ended === undefined &&
      events.findLast(({ kind }) => kind === 'break_started' || kind === 'break_ended')?.kind ===
        'break_started',
    grossSeconds,
    breakSeconds,
    netSeconds: grossSeconds - breakSeconds,
    disconnected: listed(disconnected),
    disconnectedSeconds: seconds(disconnected),
    active: listed(active),
    activeSeconds: seconds(active),
  };
}

/** The times of a shift as the log would hold them, which is how corrected times are read. @param {ShiftTimes} times */
export const asEvents = ({ startedAt, endedAt, breaks, onBreakSince }) => [
  { kind: 'shift_started', at: startedAt },
  ...breaks.flatMap(({ from, until }) => [
    { kind: 'break_started', at: from },
    { kind: 'break_ended', at: until },
  ]),
  ...(onBreakSince ? [{ kind: 'break_started', at: onBreakSince }] : []),
  ...(endedAt ? [{ kind: 'shift_ended', at: endedAt }] : []),
];
