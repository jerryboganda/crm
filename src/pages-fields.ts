/** What only the company that runs the service can say about itself. The pages cannot be shown without it. */
export type Both = { en: string; ar: string };
export type PagesDetails = {
  company: Both;
  address: Both;
  email: string;
  /** The person or office that answers for data protection, where the law asks for one. */
  officer: string;
  law: Both;
  hosting: Both;
  suppliers: Both;
  backupDays: number | null;
  privacyExtra: Both;
  termsExtra: Both;
};

const none: Both = { en: '', ar: '' };
export const blankPages: PagesDetails = {
  company: none,
  address: none,
  email: '',
  officer: '',
  law: none,
  hosting: none,
  suppliers: none,
  backupDays: null,
  privacyExtra: none,
  termsExtra: none,
};

const inBoth = ['company', 'address', 'law', 'hosting', 'suppliers'] as const;
export type Missing = `${(typeof inBoth)[number]}.${'en' | 'ar'}` | 'email' | 'backupDays';

export function missingFrom(details: PagesDetails): Missing[] {
  const pair = (name: (typeof inBoth)[number]) =>
    (['en', 'ar'] as const)
      .filter((language) => !details[name][language].trim())
      .map((language) => `${name}.${language}` as const);
  return [
    ...pair('company'),
    ...pair('address'),
    ...(details.email ? [] : (['email'] as const)),
    ...pair('law'),
    ...pair('hosting'),
    ...pair('suppliers'),
    // Zero is how the server says that this installation keeps no backups.
    ...(details.backupDays || details.backupDays === 0 ? [] : (['backupDays'] as const)),
  ];
}
