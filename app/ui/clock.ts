const wall = (at: number, timeZone: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'medium' }).format(at);
const ahead = (at: number, timeZone: string) =>
  Date.parse(`${wall(at, timeZone).replace(' ', 'T')}Z`) - Math.floor(at / 1000) * 1000;

/** What a date field typed in the business's time zone means, whatever zone this device is set to. */
export function instantOf(local: string, timeZone: string) {
  const typed = Date.parse(`${local}Z`);
  // The first guess can land on the other side of a clock change, so its own offset is read again.
  const guess = typed - ahead(typed, timeZone);
  return new Date(typed - ahead(guess, timeZone)).toISOString();
}

/** The day so many days after this one, or before it. Both are days of the calendar, in no time zone. */
export const dayPlus = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The same moment in the form a date field shows. */
export const localOf = (at: string | number, timeZone: string) =>
  wall(new Date(at).getTime(), timeZone).replace(' ', 'T').slice(0, 16);

/** The weekday and time somewhere else, or null in a browser too old to know that zone. */
export function timeIn(timeZone: string, locale: string, at: string | number = Date.now()) {
  try {
    return new Intl.DateTimeFormat(locale, {
      ...{ timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit' },
    }).format(new Date(at));
  } catch {
    return null;
  }
}

/** A day with its weekday and time on the clock of somebody else, and the name of that clock. */
export function whenIn(timeZone: string, locale: string, at: string | number) {
  try {
    const time = new Intl.DateTimeFormat(locale, {
      ...{ timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
      ...{ hour: 'numeric', minute: '2-digit' },
    }).format(new Date(at));
    return `${time} (${zoneName(timeZone, locale)})`;
  } catch {
    return `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  }
}

/** As short as it stays clear: the time for today, the day and month for this year, with the year for any other. */
export function shortDate(at: string | number, timeZone: string, locale: string) {
  const date = new Date(at);
  const day = (one: Date) => wall(one.getTime(), timeZone).slice(0, 10);
  const now = day(new Date());
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    ...(day(date) === now
      ? { hour: 'numeric', minute: '2-digit' }
      : {
          day: 'numeric',
          month: 'short',
          ...(day(date).slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' }),
        }),
  }).format(date);
}

/** What people call a zone, such as Egypt Time, instead of the name of its file. */
export function zoneName(timeZone: string, locale: string) {
  const called = (timeZoneName: 'shortGeneric' | 'longGeneric') =>
    new Intl.DateTimeFormat(locale, { timeZone, timeZoneName })
      .formatToParts()
      .find(({ type }) => type === 'timeZoneName')?.value ?? timeZone;
  try {
    const short = called('shortGeneric');
    return /^[A-Z]{1,5}$/.test(short) ? called('longGeneric') : short;
  } catch {
    return timeZone;
  }
}
