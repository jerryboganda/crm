const digitsOf = new Map<string, number>();
/** Kept, because a large file asks about the same currency on every line. */
export function currencyDigits(currency: string) {
  let digits = digitsOf.get(currency);
  if (digits === undefined) {
    digits =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ??
      2;
    digitsOf.set(currency, digits);
  }
  return digits;
}

const latin = (text: string) =>
  text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace('٫', '.');

/** Reads a price as people write it, in Latin or Arabic digits, and returns the smallest currency unit. */
export function minorUnits(text: string, digits: number, most = 1_000_000_000) {
  const plain = latin(text);
  const match = plain.match(/^(\d{1,13})(?:\.(\d+))?$/);
  if (!match || (match[2]?.length ?? 0) > digits) return;
  const amount = Number(match[1] + (match[2] ?? '').padEnd(digits, '0'));
  return amount > 0 && amount <= most ? amount : undefined;
}

/** Reads a percentage as people write it and returns hundredths of a percent, from none to all of it. */
export function basisPoints(text: string) {
  const plain = latin(text).replace(/[%٪]$/, '').trim();
  const match = plain.match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  const points = match ? Number(match[1] + (match[2] ?? '').padEnd(2, '0')) : NaN;
  return points <= 10_000 ? points : undefined;
}
