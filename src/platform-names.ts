/** What the service is called until the people who run it give it a name. */
export const neutralNames = { en: 'Sales workspace', ar: 'مساحة المبيعات' };
export const standardAccent = '#6d28d9';

/** What anyone may see of the service itself. The screens and the mail get it from here. */
export type PlatformLook = {
  names: { en: string; ar: string };
  /** False while nobody has given the service a name. */
  named: boolean;
  accent: string | null;
  support: string | null;
  logo: string | null;
  icon: string | null;
};
export const neutralLook: PlatformLook = {
  names: neutralNames,
  named: false,
  accent: null,
  support: null,
  logo: null,
  icon: null,
};
