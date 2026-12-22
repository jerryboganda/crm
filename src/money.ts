export const currencyDigits = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** Reads a price as people write it, in Latin or Arabic digits, and returns the smallest currency unit. */
export function minorUnits(text: string, digits: number) {
  const plain = text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace('٫', '.');
  const match = plain.match(/^(\d{1,10})(?:\.(\d+))?$/);
  if (!match || (match[2]?.length ?? 0) > digits) return;
  const amount = Number(match[1] + (match[2] ?? '').padEnd(digits, '0'));
  return amount > 0 && amount <= 1_000_000_000 ? amount : undefined;
}
