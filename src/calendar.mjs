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
