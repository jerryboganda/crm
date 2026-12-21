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
