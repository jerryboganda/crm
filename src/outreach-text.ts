import { currencyDigits } from './money.ts';

export const workflowKinds = [
  'unanswered',
  'interested',
  'offer-sent',
  'awaiting-payment',
  'abandoned-checkout',
  'survey',
] as const;
export type WorkflowKind = (typeof workflowKinds)[number];
/** Everything that can put an automatic message in a chat. */
export const outreachKinds = [...workflowKinds, 'manual', 'broadcast'] as const;
export type OutreachKind = (typeof outreachKinds)[number];
export type Language = 'en' | 'ar';

export const fieldNames = ['name', 'business', 'offer', 'amount', 'link'] as const;
export type Field = (typeof fieldNames)[number];
const person: Field[] = ['name', 'business'];
const offer: Field[] = [...person, 'offer', 'amount'];
/** What each message can speak about. A link exists only once a checkout link was sent. */
export const fieldsFor: Record<OutreachKind, readonly Field[]> = {
  unanswered: person,
  interested: person,
  'offer-sent': offer,
  'awaiting-payment': [...offer, 'link'],
  'abandoned-checkout': [...offer, 'link'],
  survey: person,
  manual: [...offer, 'link'],
  broadcast: person,
};

export const usual: Record<WorkflowKind, { delay: number; en: string; ar: string }> = {
  unanswered: {
    delay: 1440,
    en: 'Hi {name}, just checking you saw our reply. Is there anything else you would like to know?',
    ar: 'أهلًا {name}، حابين نتأكد إن ردنا وصلك. محتاج تعرف أي حاجة تانية؟',
  },
  interested: {
    delay: 1440,
    en: 'Hi {name}, would you like us to prepare an offer for you? Tell us what suits you and we will send the details.',
    ar: 'أهلًا {name}، تحب نجهز لك عرض؟ قولنا إيه المناسب ليك ونبعت لك التفاصيل.',
  },
  'offer-sent': {
    delay: 1440,
    en: 'Hi {name}, our offer for {offer} at {amount} is still open. Do you have any questions about it?',
    ar: 'أهلًا {name}، عرض {offer} بسعر {amount} لسه متاح. عندك أي سؤال عنه؟',
  },
  'awaiting-payment': {
    delay: 720,
    en: 'Hi {name}, your order for {offer} is ready. You can pay {amount} here: {link}',
    ar: 'أهلًا {name}، طلبك {offer} جاهز. تقدر تدفع {amount} من هنا: {link}',
  },
  'abandoned-checkout': {
    delay: 120,
    en: 'Hi {name}, did something go wrong while paying for {offer}? The link still works: {link} If you need help, reply here.',
    ar: 'أهلًا {name}، حصلت مشكلة وإنت بتدفع {offer}؟ الرابط لسه شغال: {link} ولو محتاج مساعدة رد علينا هنا.',
  },
  survey: {
    delay: 5,
    en: 'Thank you for contacting {business}. How did we do? Reply with a number from 1 (poor) to 5 (great).',
    ar: 'شكرًا لتواصلك مع {business}. إيه رأيك في خدمتنا؟ رد برقم من 1 (ضعيفة) إلى 5 (ممتازة).',
  },
};

/** Goes under every broadcast in our own words. An approved template carries its own way out. */
export const stopLine: Record<Language, string> = {
  en: 'Reply STOP to get no more of these messages.',
  ar: 'للتوقف عن استقبال هذه الرسائل اكتب: وقف',
};

/** Goes under every automatic email, where writing back is more work than one press. */
export const leaveLine: Record<Language, string> = {
  en: 'To stop these emails, open: {page}',
  ar: 'لإيقاف هذه الرسائل افتح: {page}',
};

/** The preview has no customer yet, so it has no link of theirs either. */
export const sampleLeaveLine = (language: Language) => leaveLine[language].replace('{page}', 'https://…');

export type Values = Partial<Record<Field, string>>;
export const fieldsIn = (text: string) => [...text.matchAll(/\{([a-z]+)\}/g)].map((match) => match[1]);

/** A contact saved as a phone number has no name to greet, so the greeting closes up around the gap. */
export const properName = (name: string) => (/\p{L}{2}/u.test(name) ? name.trim().split(/\s+/)[0] : '');

export function render(text: string, values: Record<string, string | undefined>) {
  return text
    .replace(/\s?\{([a-z]+)\}/g, (whole, field: string) => {
      const value = values[field];
      return value ? whole.replace(`{${field}}`, () => value) : '';
    })
    .trim();
}

/** Latin digits in both languages, as everywhere else a customer sees a price here. */
export const priced = (amount: number, currency: string, language: Language) =>
  new Intl.NumberFormat(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    style: 'currency',
    currency,
    ...(amount % 10 ** currencyDigits(currency) === 0 && {
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
    }),
  }).format(amount / 10 ** currencyDigits(currency));

/** Written into a task for staff when a message could not go out by itself. */
export const taskNotes: Record<Language, Record<string, string>> = {
  en: {
    byHand: 'Follow up with this customer.',
    channelOff: 'Follow up another way. The channel this chat came from is not connected.',
    windowClosed:
      'Follow up another way. This channel does not allow a message 24 hours after the customer last wrote.',
    noTemplate:
      'Follow up by hand. WhatsApp needs an approved template 24 hours after the customer last wrote, and none is ready for this message.',
    wrongTemplate:
      'Follow up by hand. The template for this message is not a marketing template in WhatsApp, so it cannot carry a sales message.',
    paidOff: 'Follow up by hand. Follow-ups that cost money are switched off in this business.',
  },
  ar: {
    byHand: 'تابع مع العميل.',
    channelOff: 'تابع مع العميل بطريقة أخرى. القناة التي جاءت منها المحادثة غير متصلة.',
    windowClosed: 'تابع مع العميل بطريقة أخرى. هذه القناة لا تسمح برسالة بعد 24 ساعة من آخر رسالة من العميل.',
    noTemplate:
      'تابع مع العميل بنفسك. واتساب يطلب قالبًا معتمدًا بعد 24 ساعة من آخر رسالة من العميل، ولا يوجد قالب جاهز لهذه الرسالة.',
    wrongTemplate:
      'تابع مع العميل بنفسك. قالب هذه الرسالة ليس قالبًا تسويقيًا في واتساب، لذلك لا يصلح لرسالة بيع.',
    paidOff: 'تابع مع العميل بنفسك. المتابعات المدفوعة متوقفة في هذا النشاط.',
  },
};
