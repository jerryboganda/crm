import { fieldsIn, type Language, properName, render } from '../outreach-text.ts';
import { plainWords } from './text.ts';

export const dialects = ['standard', 'egyptian', 'gulf', 'levantine', 'maghrebi'] as const;
export type Dialect = (typeof dialects)[number];

/** Everything a business writes about its agent, in both languages. */
export type AgentWords = {
  nameEn: string;
  nameAr: string;
  roleEn: string;
  roleAr: string;
  brandEn: string;
  brandAr: string;
  greetingEn: string;
  greetingAr: string;
  /** What it says when a customer asks who is writing. */
  identityEn: string;
  identityAr: string;
  /** Used when a customer has shown no language of their own. Null follows the business. */
  language: Language | null;
  dialect: Dialect;
  tone: string;
};
/** The same in the one language of a reply. */
export type Voice = {
  name: string;
  names: string[];
  role: string;
  brand: string;
  greeting: string;
  identity: string;
  dialect: Dialect;
  tone: string;
};

/** Whoever asks hears that nobody is typing and that somebody can, also where the business wrote less than that. */
const honestly: Record<Dialect, { machine: string; person: string }> = {
  standard: { machine: 'أنا مساعد آلي', person: 'ويمكن لأحد الزملاء أن يتابع معك متى أردت.' },
  egyptian: { machine: 'أنا مساعد آلي', person: 'وأي حد من الزملاء يقدر يكمّل معاك وقت ما تحب.' },
  gulf: { machine: 'أنا مساعد آلي', person: 'وأي واحد من الزملاء يقدر يكمّل معك متى ما حبيت.' },
  levantine: { machine: 'أنا مساعد آلي', person: 'وأي حدا من الزملاء بيقدر يكمّل معك وقت ما بدك.' },
  maghrebi: { machine: 'أنا مساعد آلي', person: 'ويمكن لأحد الزملاء أن يتابع معك متى أردت.' },
};

/** What stands in for a greeting or an answer that the business left empty. */
const identityIn = (dialect: Dialect) =>
  `${honestly[dialect].machine} في {brand}، ${honestly[dialect].person}`;
export const usualWords: Record<Language, { greeting: string; identity: string }> = {
  en: {
    greeting: "Hi {customer}, I'm {name}, {role} at {brand}.",
    identity: 'I am an automated assistant for {brand}. A colleague can take over whenever you like.',
  },
  ar: {
    greeting: 'أهلًا {customer}، أنا {name}، {role} في {brand}.',
    identity: identityIn('standard'),
  },
};

export const voiceIn = (words: AgentWords, language: Language): Voice => {
  const ar = language === 'ar';
  return {
    name: ar ? words.nameAr : words.nameEn,
    names: [words.nameEn, words.nameAr].filter(Boolean),
    role: ar ? words.roleAr : words.roleEn,
    brand: ar ? words.brandAr : words.brandEn,
    greeting: (ar ? words.greetingAr : words.greetingEn) || usualWords[language].greeting,
    identity:
      (ar ? words.identityAr : words.identityEn) || (ar ? identityIn(words.dialect) : usualWords.en.identity),
    dialect: words.dialect,
    tone: words.tone,
  };
};

const mark = /[[\]{}<>|\\_]/;
const label = /(?<![\p{L}\p{N}])(?:undefined|null|llm|gpt(?:-?\d\w*)?)(?![\p{L}\p{N}])/iu;
/** Something a program wrote for itself, which no customer should ever read. */
const technical = (text: string) => mark.test(text) || label.test(text);

/** A customer whose saved name is a number or a leftover of some program is greeted without one. */
const calledBy = (customer: string) => {
  const name = properName(customer);
  return technical(name) ? '' : name;
};

/** Built here and never by the model, so it is always the wording that was published. */
export const greet = ({ greeting, name, role, brand }: Voice, customer: string) =>
  render(greeting, { name, role, brand, customer: calledBy(customer) })
    // Without a name, the comma before it has nothing left to stand by.
    .replace(/^[\s,،]+/, '')
    .replace(/[,،]\s*(?=[.!?؟،,])/g, '');
const either = (...patterns: string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
const machine = '(?:robot|bot|chat ?bot|ai|machine|computer|automated)';
const human = '(?:human|person|human being)';
const denial = either(
  `not (?:an? )?(?:real )?${machine}`,
  `(?:i am|i'm|i’m|this is|you are (?:talking|speaking|chatting|writing) (?:to|with)) (?:(?!not )\\S+, )?(?:an? )?(?:real |actual |live )*${human}`,
  '(?:لست|لسنا|ليس|مش|مو|ماني) (?:\\S+ )?(?:روبوت|بوت|اله|الي|ذكاء|برنامج)',
  'انا (?:(?!لست|ليس|مش|مو)\\S+، )?(?:انسان|شخص|بني ادم|بشر)',
);

const honest = {
  machine: 'I am an automated assistant.',
  person: 'A colleague can take over whenever you like.',
};
const saysMachine = either(
  `(?:automated|automatic|digital|virtual|computer|${machine})(?: \\S+){0,2}`,
  '(?:مساعد|مساعده|المساعد|رد|ردود) (?:\\S+ )?(?:الي|اليه|الالي|الاليه|رقمي|رقميه|الرقمي|افتراضي|افتراضيه|ذكي|ذكيه)|روبوت|بوت|الذكاء الاصطناعي|ذكاء اصطناعي|اليا',
);
const helps = '(?:colleagues?|teammates?|someone|somebody|staff|team|person|human)';
const helpsAr = '(?:زميل|زميلي|زملاء|الزملاء|زملائي|زمايلي|الزمايل|موظف|الموظفين|شخص|حد|احد|الفريق|فريقنا)';
const saysPerson = either(
  `${helps}(?: \\S+){0,3} (?:can|could|will|may|takes?|helps?|answers?)`,
  `(?:speak|talk|pass|connect|transfer|ask|prefer)(?: \\S+){0,5} ${helps}`,
  `(?:يمكن|ممكن|تقدر|يقدر|اطلب|احولك|اكلم|تكلم|تتكلم|كلم)(?: \\S+){0,4} (?:ل|ب|لل|مع )?${helpsAr}`,
  `${helpsAr}(?: \\S+){0,3} (?:يساعدك|يتابع|يرد|يكلمك|يتواصل|يكمل)`,
);
export function identify({ identity, name, role, brand, dialect }: Voice) {
  const said = render(identity, { name, role, brand });
  const known = plainWords(said);
  const ours = honestly[dialect] ?? honestly.standard;
  const { machine: automated, person } = /\p{Script=Arabic}/u.test(identity)
    ? { machine: `${ours.machine}.`, person: ours.person }
    : honest;
  return [said, !saysMachine.test(known) && automated, !saysPerson.test(known) && person]
    .filter(Boolean)
    .join(' ');
}

type Fault = { field: keyof AgentWords; code: 'agentLabels' | 'agentNameless' | 'agentDenies' };
/** The first thing in a profile that no customer should read, or null. */
export function faultIn(words: AgentWords): Fault | null {
  for (const end of ['En', 'Ar'] as const) {
    for (const field of ['name', 'role', 'brand', 'greeting', 'identity'] as const) {
      const key = `${field}${end}` as const;
      const text = words[key];
      const known =
        field === 'greeting'
          ? ['customer', 'name', 'role', 'brand']
          : field === 'identity'
            ? ['name', 'role', 'brand']
            : [];
      const bare = known.reduce(
        (rest, chip) => rest.replace(new RegExp(`(?<!\\{)\\{${chip}\\}(?!\\})`, 'g'), ''),
        text,
      );
      if (technical(bare)) return { field: key, code: 'agentLabels' };
      const name = words[`name${end}`];
      if (field === 'greeting' && text && !fieldsIn(text).includes('name') && !(name && text.includes(name)))
        return { field: key, code: 'agentNameless' };
      if (denial.test(plainWords(text))) return { field: key, code: 'agentDenies' };
    }
  }
  return null;
}
export const finished = (words: AgentWords) =>
  [words.nameEn, words.nameAr, words.roleEn, words.roleAr, words.brandEn, words.brandAr].every(Boolean);

const question = either(
  `(?:are|r) (?:you|u) (?:really |actually )?(?:an? )?(?:real )?(?:${machine}|${human}|real)`,
  `(?:talking|speaking|chatting|writing) (?:to|with) (?:an? )?(?:real )?(?:${machine}|${human})`,
  'is (?:this|it) (?:an? )?(?:robot|bot|chat ?bot|ai|automated|real person|human)',
  'who am i (?:talking|speaking|chatting|writing)',
  // "Who is this bike for?" asks about something else.
  "(?:who (?:are you|is this|r u)|who's this)(?=\\s*(?:[?؟.!,]|$))",
  '(?:انت|انتي|انتم|حضرتك) (?:\\S+ )?(?:روبوت|بوت|انسان|بني ادم|شخص|ذكاء|اله|كمبيوتر|حقيقي)',
  '(?:بكلم|اكلم|اتكلم مع|بتكلم مع|اتحدث مع|اتحدث الي) (?:مين|من|روبوت|بوت|انسان|شخص|بني ادم)',
  '(?:مين|من) (?:معايا|معاي|معي|بيكلمني|يكلمني)',
  'مين (?:حضرتك|انت|انتي)',
  // The same in Latin letters.
  '(?:enta|enty|enti|ento|7adretak|hadretak|7adretik) (?:\\S+ )?(?:robot|bot|bany ?2?adam|ensan|insan|sha5s|shakhs|7a2i2i|ai)',
  '(?:bakall?[ei]m|akall?[ei]m|batkall?[ei]m ma3a) (?:meen|min|robot|bot|ensan|insan)',
  '(?:meen|min) (?:ma3aya|ma3ay|bykall?[ei]mni|7adretak|enta)',
  // In the middle of a sentence the same letters mean "from you".
  '(?<=(?:^|[.!?؟،,]) ?)من (?:حضرتك|انت|انتي)(?=\\s*(?:[?؟.!،,]|$))',
);
/** Whether a customer wants to know who is writing, or whether a person is. */
export const asksWho = (text: string) => question.test(plainWords(text));

const oneOf = (names: string[]) =>
  `(?:${names.map((name) => plainWords(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
export const mentions = (text: string, name: string) => either(oneOf([name])).test(plainWords(text));
/** Whether a reply says who it is again, after the greeting already did. */
export const introducesItself = (text: string, names: string[]) =>
  either(
    `(?:i am|i'm|i’m|this is|my name is|it's|it’s|it is|انا|اسمي|معك|معاك|معاكي|معكم|معاكم) ${oneOf(names)}`,
  ).test(plainWords(text));
