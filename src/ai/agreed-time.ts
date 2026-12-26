import { followupInstant, quietUntil } from '../calendar.mjs';
import type { Language } from '../outreach-text.ts';
import { isZone } from '../zones.ts';
import type { AgentNotes, Followup } from './agent-chat.ts';
import { wordsFor } from './agent-words.ts';
import type { Dialect } from './greeting.ts';
import type { Line } from './drafts.ts';
import { saysYes } from './hearing.ts';
import {
  agreedIn,
  type Customer,
  isDay,
  isTime,
  meansDay,
  namesDay,
  todayIn,
  whereSaid,
  writesHour,
} from './notes.ts';
import { plainDigits, plainWords } from './text.ts';

type Noted = NonNullable<AgentNotes['followup']>;
/** What the model read about a time to write again. Nothing in it counts unless the customer wrote it. */
export type TimeRead = {
  agreed: boolean;
  said: string;
  date: string;
  time: string;
  place: string;
  zone: string;
};
type Clock = Pick<Customer, 'zone' | 'zoneKnown' | 'quiet'>;
const year = 366 * 86_400_000;

export const timeIn = (at: string, zone: string, language: Language) =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    ...{ weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' },
    ...{ timeZone: zone, timeZoneName: 'longGeneric' },
  }).format(new Date(at));

/** The moment itself, or what has to be asked because no message can go then. */
function momentOf(
  day: string,
  time: string,
  zone: string,
  { quiet }: Pick<Clock, 'quiet'>,
  words: ReturnType<typeof wordsFor>,
) {
  let at: string;
  try {
    at = followupInstant(`${day}T${time}`, zone);
  } catch (error) {
    // An hour that the clocks skip or repeat on that day, or a day that does not exist.
    if (!(error instanceof RangeError)) throw error;
    return { asks: words.noSuchTime };
  }
  const ahead = Date.parse(at) - Date.now();
  if (ahead <= 0) return { asks: words.passed };
  if (ahead > year) return { asks: words.when };
  if (quietUntil(at, zone, quiet.from, quiet.to))
    return { asks: words.quiet.replace('{from}', quiet.to).replace('{to}', quiet.from) };
  return { at };
}

const different =
  /(?<![\p{L}\p{N}])(?:but|instead|other|another|only|بس|لكن|لكنه|غير|تاني|ثاني|bas)(?![\p{L}\p{N}])/u;
/** A plain yes to a time. One that adds a day, an hour or a "but" says something else. */
const confirms = (text: string) =>
  saysYes(text) &&
  !/\d/.test(plainDigits(text)) &&
  !different.test(plainWords(text)) &&
  !namesDay(text, '2000-01-01', '2000-01-01');

export type Timed = {
  followup: Noted;
  /** What the customer reads about it. */
  says: string;
  /** The time to record now, because the customer has said yes to it. */
  record?: { at: string; zone: string };
};

/** The customer's yes to the day, time and zone that the last answer repeated, or null when this is anything else. */
export function confirmed(
  before: AgentNotes['followup'],
  asked: { id: string; said: string },
  clock: Pick<Clock, 'quiet'>,
  language: Language,
  dialect: Dialect = 'standard',
): Timed | null {
  if (before?.open !== 'yes' || !before.day || !before.time || !before.zone || !confirms(asked.said))
    return null;
  const { said, day, time, zone, task } = before;
  const ours = wordsFor(language, dialect);
  const moment = momentOf(day, time, zone, clock, ours);
  if (!moment.at)
    return { followup: { said, at: null, message: asked.id, task, open: 'when', zone }, says: moment.asks! };
  return {
    followup: { said, at: moment.at, message: asked.id, task, zone },
    says: ours.agreed.replace('{time}', timeIn(moment.at, zone, language)),
    record: { at: moment.at, zone },
  };
}

/** A recorded time that the customer now wants to move, so that naming only the hour keeps its day. */
function standing(before: AgentNotes['followup']): Followup | null {
  if (!before?.outreach || !before.at || !before.zone) return null;
  const { said, zone } = before;
  const [day, time] = new Intl.DateTimeFormat('sv-SE', {
    ...{ timeZone: zone, dateStyle: 'short', timeStyle: 'short' },
  })
    .format(new Date(before.at))
    .split(' ');
  return { said, at: null, day, time, zone };
}

/**
 * Takes in what the customer said about a time, and asks for what is still missing: the day and the hour, where they
 * live, and in the end a yes to all of it. Null when this message says nothing about a time.
 */
export function settleTime(
  read: TimeRead,
  lines: Line[],
  before: AgentNotes['followup'],
  clock: Clock,
  language: Language,
  dialect: Dialect = 'standard',
): Timed | null {
  const pending = before?.open ? before : read.agreed ? standing(before) : null;
  const yes = agreedIn(read, lines);
  if (!yes && !pending) return null;
  // A colleague settled the time, so the agent does not open it again.
  if (before?.edited && before.at) return null;
  const since = lines.slice(lines.findLastIndex(({ from }) => from === 'business') + 1);
  const words = yes ? `${yes.text}\n${yes.question}` : since.map(({ text }) => text).join('\n');

  const place = whereSaid(since, read.place) >= 0 && isZone(read.zone) ? read.zone : undefined;
  const zone = place ?? pending?.zone ?? (clock.zoneKnown ? clock.zone : undefined);
  const today = todayIn(zone ?? clock.zone);
  const hour = isTime(read.time) && writesHour(words, read.time) ? read.time : undefined;
  const fits = isDay(read.date) && meansDay(words, read.date, today);
  const named = fits && namesDay(words, read.date, today);
  const day = named ? read.date : (pending?.day ?? (fits && hour ? read.date : undefined));
  const time = hour ?? pending?.time;
  // The question about it never arrived, so it is asked again. Otherwise an answer about something else lets it go.
  const unasked = pending?.open === 'when' && !!pending.day && !!pending.time;
  if (!yes && !place && !hour && !named && !unasked) return null;

  const message = yes?.id ?? since.findLast(({ id }) => id)?.id ?? before?.message;
  const known = { said: yes?.said ?? before!.said, at: null, message, task: before?.task };
  const ours = wordsFor(language, dialect);
  if (!day || !time) return { followup: { ...known, open: 'when', day, time, zone }, says: ours.when };
  if (!zone) return { followup: { ...known, open: 'zone', day, time }, says: ours.where };
  const moment = momentOf(day, time, zone, clock, ours);
  if (!moment.at) return { followup: { ...known, open: 'when', zone }, says: moment.asks! };
  // The same time once more changes nothing.
  if (before?.at && before.outreach && Date.parse(before.at) === Date.parse(moment.at)) return null;
  return {
    followup: { ...known, open: 'yes', day, time, zone },
    says: ours.propose.replace('{time}', timeIn(moment.at, zone, language)),
  };
}
