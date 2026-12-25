/** @param {string} choice @param {string} timeZone @param {string} [reference] @returns {string} */
export function followupInstant(choice, timeZone, reference = new Date().toISOString()) {
  if (choice.endsWith('Z')) return Temporal.Instant.from(choice).toString();
  const local = Temporal.Instant.from(reference).toZonedDateTimeISO(timeZone);
  const tomorrow = local.add({ days: 1 });
  if (choice === 'tomorrow')
    return tomorrow.with({ hour: 9, minute: 0, second: 0, millisecond: 0 }).toInstant().toString();
  if (choice === 'later-today') {
    const later = local.add({ hours: 1 });
    if (later.day !== local.day) return tomorrow.startOfDay().subtract({ minutes: 1 }).toInstant().toString();
    return later.toInstant().toString();
  }
  return Temporal.PlainDateTime.from(choice)
    .toZonedDateTime(timeZone, { disambiguation: 'reject' })
    .toInstant()
    .toString();
}

/**
 * @param {string} reference
 * @param {string} timeZone
 * @param {{day: number, opens: string, closes: string}[]} hours
 * @param {string[]} holidays
 * @param {number} minutes
 */
export function workingMinuteDeadline(reference, timeZone, hours, holidays, minutes) {
  if (!hours.length || !Number.isSafeInteger(minutes) || minutes < 1)
    throw new RangeError('Working hours and positive whole minutes are required');
  const start = Temporal.Instant.from(reference);
  const closed = new Set(holidays);
  let date = start.toZonedDateTimeISO(timeZone).toPlainDate();
  let remaining = minutes * 60_000;
  for (; ; date = date.add({ days: 1 })) {
    const shift = hours.find(({ day }) => day === date.dayOfWeek);
    if (!shift || closed.has(date.toString())) continue;
    const endDate = shift.closes === '00:00' ? date.add({ days: 1 }) : date;
    const opens = date.toPlainDateTime(shift.opens).toZonedDateTime(timeZone).epochMilliseconds;
    const closes = endDate.toPlainDateTime(shift.closes).toZonedDateTime(timeZone).epochMilliseconds;
    const begins = Math.max(start.epochMilliseconds, opens);
    if (closes <= begins) continue;
    const available = closes - begins;
    if (remaining <= available) return Temporal.Instant.fromEpochMilliseconds(begins + remaining).toString();
    remaining -= available;
  }
}

/**
 * The last moment of the working day before `reference`, or null while the business is open.
 * @param {string} reference
 * @param {string} timeZone
 * @param {{day: number, opens: string, closes: string}[]} hours
 * @param {string[]} holidays
 * @returns {string | null}
 */
export function closedSince(reference, timeZone, hours, holidays) {
  const now = Temporal.Instant.from(reference);
  const today = now.toZonedDateTimeISO(timeZone).toPlainDate();
  // Two years covers every holiday list the settings accept.
  for (let back = 0; back < 740; back++) {
    const date = today.subtract({ days: back });
    const shift = hours.find(({ day }) => day === date.dayOfWeek);
    if (!shift || holidays.includes(date.toString())) continue;
    const endDate = shift.closes === '00:00' ? date.add({ days: 1 }) : date;
    const opens = date.toPlainDateTime(shift.opens).toZonedDateTime(timeZone).toInstant();
    const closes = endDate.toPlainDateTime(shift.closes).toZonedDateTime(timeZone).toInstant();
    if (Temporal.Instant.compare(now, opens) < 0) continue;
    return Temporal.Instant.compare(now, closes) < 0 ? null : closes.toString();
  }
  return '1970-01-01T00:00:00Z';
}

/**
 * When the opening time that is running now ends, or null while the business is closed. Days that join at midnight
 * count as one, up to a week ahead.
 * @param {string} reference
 * @param {string} timeZone
 * @param {{day: number, opens: string, closes: string}[]} hours
 * @param {string[]} holidays
 * @returns {string | null}
 */
export function openUntil(reference, timeZone, hours, holidays) {
  const now = Temporal.Instant.from(reference);
  const today = now.toZonedDateTimeISO(timeZone).toPlainDate();
  /** @type {Temporal.Instant | null} */
  let until = null;
  for (let ahead = 0; ahead < 7; ahead++) {
    const date = today.add({ days: ahead });
    const shift = hours.find(({ day }) => day === date.dayOfWeek);
    if (!shift || holidays.includes(date.toString())) break;
    const endDate = shift.closes === '00:00' ? date.add({ days: 1 }) : date;
    const opens = date.toPlainDateTime(shift.opens).toZonedDateTime(timeZone).toInstant();
    const closes = endDate.toPlainDateTime(shift.closes).toZonedDateTime(timeZone).toInstant();
    if (Temporal.Instant.compare(opens, until ?? now) > 0 || Temporal.Instant.compare(closes, now) <= 0)
      break;
    until = closes;
  }
  return until && until.toString();
}

/**
 * When quiet hours end, or null outside them. Equal times mean there are none.
 * @param {string} reference
 * @param {string} timeZone
 * @param {string} from
 * @param {string} to
 * @returns {string | null}
 */
export function quietUntil(reference, timeZone, from, to) {
  if (from === to) return null;
  const now = Temporal.Instant.from(reference).toZonedDateTimeISO(timeZone);
  const time = now.toPlainTime();
  const [starts, ends] = [Temporal.PlainTime.from(from), Temporal.PlainTime.from(to)];
  const after = Temporal.PlainTime.compare(time, starts) >= 0;
  const before = Temporal.PlainTime.compare(time, ends) < 0;
  const overnight = Temporal.PlainTime.compare(starts, ends) > 0;
  if (overnight ? !after && !before : !(after && before)) return null;
  const day = now.toPlainDate().add({ days: overnight && after ? 1 : 0 });
  return day.toZonedDateTime({ timeZone, plainTime: ends }).toInstant().toString();
}

/**
 * Seconds of opening time inside each span. Hours the business was closed do not count.
 * @param {[number, number][]} spans start and end in milliseconds
 * @param {string} timeZone
 * @param {{day: number, opens: string, closes: string}[]} hours
 * @param {string[]} holidays
 * @returns {number[]}
 */
export function openSeconds(spans, timeZone, hours, holidays) {
  if (!spans.length) return [];
  const closed = new Set(holidays);
  const dateOf = (at) =>
    Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(timeZone).toPlainDate();
  const last = dateOf(spans.reduce((latest, [, end]) => Math.max(latest, end), 0));
  /** @type {[number, number, number][]} opening, closing, and the open time before this day */
  const days = [];
  let before = 0;
  // A shift that ends at midnight belongs to the day before, so the list starts one day early.
  let date = dateOf(spans.reduce((earliest, [start]) => Math.min(earliest, start), Infinity)).subtract({
    days: 1,
  });
  for (; Temporal.PlainDate.compare(date, last) <= 0; date = date.add({ days: 1 })) {
    const shift = hours.find(({ day }) => day === date.dayOfWeek);
    if (!shift || closed.has(date.toString())) continue;
    const endDate = shift.closes === '00:00' ? date.add({ days: 1 }) : date;
    const opens = date.toPlainDateTime(shift.opens).toZonedDateTime(timeZone).epochMilliseconds;
    const closes = endDate.toPlainDateTime(shift.closes).toZonedDateTime(timeZone).epochMilliseconds;
    days.push([opens, closes, before]);
    before += closes - opens;
  }
  /** Open time from the first day up to this moment. */
  const upTo = (at) => {
    let [low, high] = [0, days.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (days[middle][0] <= at) low = middle + 1;
      else high = middle;
    }
    if (!low) return 0;
    const [opens, closes, earlier] = days[low - 1];
    return earlier + Math.min(at, closes) - opens;
  };
  return spans.map(([start, end]) => Math.max(0, upTo(end) - upTo(start)) / 1000);
}
