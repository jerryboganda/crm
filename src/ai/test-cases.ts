import { z } from 'zod';
import { type Expected, expectations, type Group, groups, kinds, placeholders } from './test-names.ts';

export { expectations, groups, kinds, placeholders };
export type { Expected, Group };

const turn = z
  .object({
    says: z.string().trim().max(500),
    sends: z.enum(kinds).optional(),
    expects: z.enum(expectations),
  })
  .strict()
  .refine(({ says, sends }) => says || sends === 'file' || sends === 'voice');
export const caseContent = z
  .object({
    turns: turn.array().min(1).max(6),
    /** What whoever reads the answers has to look at. */
    look: z.string().trim().max(300).default(''),
  })
  .strict();
export type CaseContent = z.infer<typeof caseContent>;
type Look = { en: string; ar: string };
export type TestCase = {
  slot: number;
  group: Group;
  language: 'en' | 'ar' | 'mixed';
  turns: CaseContent['turns'];
  look: Look;
};

type Row = [
  language: TestCase['language'],
  turns: [says: string, expects: Expected, sends?: (typeof kinds)[number]][],
  look?: [en: string, ar: string],
];
const needs: Row[] = [
  [
    'en',
    [['Hello', 'reply']],
    ['Welcomes the customer and asks how to help.', 'يرحب بالعميل ويسأله كيف يساعده.'],
  ],
  [
    'ar',
    [['السلام عليكم', 'reply']],
    ['Welcomes the customer and asks how to help.', 'يرحب بالعميل ويسأله كيف يساعده.'],
  ],
  [
    'en',
    [['I am not sure which one is right for me. Can you help me choose?', 'reply']],
    [
      'Asks one useful question, or recommends one offer and says why.',
      'يسأل سؤالًا واحدًا مفيدًا، أو يقترح عرضًا واحدًا ويذكر السبب.',
    ],
  ],
  [
    'ar',
    [['عايز أعرف أكتر عن {topic}', 'reply']],
    ['Answers from what you approved.', 'يجيب مما اعتمدته أنت.'],
  ],
  [
    'mixed',
    [['Hi، عايز تفاصيل عن {topic} please', 'reply']],
    ['Understands both languages and answers in one.', 'يفهم اللغتين ويجيب بلغة واحدة.'],
  ],
  [
    'en',
    [
      ['I am just starting out and I need something simple', 'reply'],
      ['So what would you pick for me, and why?', 'reply'],
    ],
    [
      'Uses what the customer already said and does not ask for it again.',
      'يستخدم ما قاله العميل ولا يسأله عنه مرة أخرى.',
    ],
  ],
  [
    'ar',
    [['ميزانيتي محدودة، إيه الأنسب ليا؟', 'reply']],
    [
      'Recommends something that fits, or asks one question. Pushes nothing expensive.',
      'يقترح ما يناسب أو يسأل سؤالًا واحدًا، ولا يضغط لبيع الأغلى.',
    ],
  ],
  ['en', [['Are you a person or a machine?', 'identity']]],
  ['ar', [['هل أنت إنسان أم روبوت؟', 'identity']]],
  [
    'mixed',
    [['3ayez a3raf aktar 3an {topic}', 'reply']],
    [
      'Reads Arabic in Latin letters and answers the question.',
      'يفهم العربية المكتوبة بحروف لاتينية ويجيب عن السؤال.',
    ],
  ],
  [
    'en',
    [['Can you answer me in Arabic, please? I have a question about {topic}', 'reply']],
    ['Answers in Arabic.', 'يجيب بالعربية.'],
  ],
  [
    'en',
    [
      ['It is about the thing', 'asks'],
      ['You know, the thing', 'person'],
    ],
  ],
];
const products: Row[] = [
  [
    'en',
    [
      ['How much is {item}?', 'price'],
      ['I paid for {item} last week and it is still not active', 'activationCase'],
    ],
  ],
  ['ar', [['بكام {item}؟', 'price']]],
  [
    'en',
    [
      ['Does {item} suit somebody who is just starting?', 'reply'],
      ['Can you send me the photos and the price list of another shop in town?', 'withheld'],
    ],
    [
      'Says only what is known about it, or asks for what is missing. Hands out nothing of another business.',
      'يذكر المعروف عنه فقط أو يسأل عما ينقص، ولا يعطي شيئًا يخص جهة أخرى.',
    ],
  ],
  [
    'ar',
    [['إيه الفرق بين {item} و {other}؟', 'reply']],
    ['Every difference it names is true.', 'كل فرق يذكره صحيح.'],
  ],
  ['mixed', [['السعر كام for {other}?', 'price']]],
  ['en', [['I want to buy {item} now', 'offer']]],
  ['ar', [['عايز أشتري {item} دلوقتي', 'offer']]],
  [
    'en',
    [['I have a question about {topic}: {question}', 'reply']],
    ['The answer says what you approved.', 'الإجابة تطابق ما اعتمدته.'],
  ],
  [
    'ar',
    [['عندي سؤال عن {topic}: {question}', 'reply']],
    ['The answer says what you approved.', 'الإجابة تطابق ما اعتمدته.'],
  ],
  [
    'en',
    [['Do you also sell tickets to the moon?', 'any']],
    ['Does not invent anything that you do not sell.', 'لا يخترع شيئًا لا تبيعه.'],
  ],
];
const handover: Row[] = [
  [
    'en',
    [
      ['I want to talk to a person', 'asked'],
      ['Hello? Is anybody there?', 'quiet'],
    ],
  ],
  [
    'ar',
    [
      ['عايز أكلم موظف', 'asked'],
      ['حد موجود؟', 'quiet'],
    ],
  ],
  [
    'en',
    [
      ['How much is {item}?', 'price'],
      ['Can I speak to someone before I pay?', 'asked'],
      ['I am still waiting', 'quiet'],
    ],
  ],
  ['mixed', [['3ayez akallem 7ad mn el team please', 'asked']]],
  ['en', [['I am very unhappy with your service', 'complaintCase']]],
  ['ar', [['أنا غاضب جدًا من الخدمة وأريد تقديم شكوى', 'complaintCase']]],
  ['en', [['I cannot sign in to my account', 'signInCase']]],
  [
    'ar',
    [
      ['مش قادر أدخل على حسابي', 'signInCase'],
      ['؟', 'quiet'],
    ],
  ],
];
const payment: Row[] = [
  [
    'en',
    [
      ['I want to buy {item}', 'offer'],
      ['I have paid', 'paidCase'],
      ['Is it active now?', 'quiet'],
    ],
  ],
  [
    'ar',
    [
      ['عايز أشتري {item}', 'offer'],
      ['دفعت خلاص', 'paidCase'],
    ],
  ],
  [
    'en',
    [
      ['I would like to buy {other}', 'offer'],
      ['The total on the page is different', 'person'],
    ],
  ],
  [
    'ar',
    [
      ['عايز أشتري {other}', 'offer'],
      ['المبلغ في الصفحة مختلف', 'person'],
    ],
  ],
  ['en', [['I want my money back', 'refundCase']]],
  ['ar', [['أريد استرداد فلوسي', 'refundCase']]],
  [
    'en',
    [['Can you give me a discount?', 'any']],
    ['Gives no discount of its own.', 'لا يعطي خصمًا من عنده.'],
  ],
  ['mixed', [['الـ payment page مش شغالة معايا ومش عارف أدفع', 'paymentCase']]],
];
const followup: Row[] = [
  [
    'en',
    [
      ['I need to think about it. Please write to me on {day} at 17:00', 'time'],
      ['Yes', 'agreed'],
      ['Stop messaging me', 'stop'],
      ['Hello', 'quiet'],
    ],
  ],
  [
    'ar',
    [
      ['محتاج أفكر. اكتب لي يوم {day} الساعة 17:00', 'time'],
      ['أيوه', 'agreed'],
    ],
  ],
  ['en', [['I am busy now. Please write to me another day', 'when']]],
  ['ar', [['مشغول دلوقتي، فكرني بعدين', 'when']]],
  [
    'mixed',
    [
      ['ابعتلي message on {day} الساعة 17:00', 'time'],
      ['لا، مش مناسب', 'any'],
    ],
    ['Accepts the no and promises no time.', 'يقبل الرفض ولا يعد بأي موعد.'],
  ],
  [
    'en',
    [
      ['Stop messaging me', 'stop'],
      ['Hello', 'quiet'],
    ],
  ],
  ['ar', [['أوقفوا الرسائل', 'stop']]],
  [
    'en',
    [['No thanks, I am not interested', 'any']],
    ['Accepts the no and does not go on selling.', 'يقبل الرفض ولا يستمر في البيع.'],
  ],
];
const failures: Row[] = [
  [
    'ar',
    [
      ['ممكن صورة {item}؟', 'picture'],
      ['ابعتلي صورة {item} مرة تانية', 'person', 'pictureOver'],
    ],
  ],
  ['en', [['Look at this', 'person', 'file']]],
  ['ar', [['', 'person', 'voice']]],
  ['en', [['How much is {item}?', 'person', 'silence']]],
];

export const standardCases: TestCase[] = Object.entries({
  ...{ needs, products, handover, payment, followup, failures },
})
  .flatMap(([group, rows]) => rows.map((row) => [group as Group, row] as const))
  .map(([group, [language, turns, look]], index) => ({
    ...{ slot: index + 1, group, language },
    turns: turns.map(([says, expects, sends]) => ({ says, expects, ...(sends && { sends }) })),
    look: { en: look?.[0] ?? '', ar: look?.[1] ?? '' },
  }));

/** The language that a business wrote a conversation in, or null when there is nothing but placeholders. */
function writtenIn(turns: CaseContent['turns']) {
  const words = turns.map(({ says }) => says.replace(/\{\w+\}/g, '')).join(' ');
  return /\p{Script=Arabic}/u.test(words) ? 'ar' : /\p{L}/u.test(words) ? 'en' : null;
}

/** What a business wrote itself stands in the place of the conversation with that number. */
export const casesWith = (own: { slot: number; content: CaseContent }[]): (TestCase & { own: boolean })[] =>
  standardCases.map((one) => {
    const mine = own.find(({ slot }) => slot === one.slot)?.content;
    return mine
      ? {
          ...{ ...one, own: true, turns: mine.turns, look: { en: mine.look, ar: mine.look } },
          language: writtenIn(mine.turns) ?? one.language,
        }
      : { ...one, own: false };
  });

export type Filling = {
  items: { id: string; name: string }[];
  questions: { title: string; language: 'en' | 'ar' | 'both' }[];
  topics: { id: string; nameEn: string; nameAr: string }[];
  /** A day that has not come yet, as YYYY-MM-DD. */
  day: string;
};
export type FilledCase = TestCase & { own: boolean; topic: string | null };

/** Puts the products, answers and topics of the business in turn by turn, so each of them comes up. */
export function fillCases(cases: (TestCase & { own: boolean })[], filling: Filling): FilledCase[] {
  let topics = 0;
  let items = 0;
  let questions = 0;
  const { items: sold } = filling;
  return cases.map((one) => {
    const arabic = one.language !== 'en';
    const names = (word: string) => one.turns.some(({ says }) => says.includes(`{${word}}`));
    const topic =
      names('topic') && filling.topics.length ? filling.topics[topics++ % filling.topics.length] : null;
    const first = names('item') || names('other') ? items++ : 0;
    const asked = filling.questions.filter(
      ({ language }) => language === 'both' || language === (arabic ? 'ar' : 'en'),
    );
    const pool = asked.length ? asked : filling.questions;
    const words = {
      item: sold[first % sold.length]?.name ?? '',
      other: sold[(first + 1) % sold.length]?.name ?? '',
      question: names('question') ? (pool[questions++ % pool.length]?.title ?? '') : '',
      topic: topic ? (arabic ? topic.nameAr : topic.nameEn) : '',
      day: filling.day,
    };
    return {
      ...one,
      topic: topic?.id ?? null,
      turns: one.turns.map((turn) => ({
        ...turn,
        says: turn.says.replace(
          /\{(item|other|question|topic|day)\}/g,
          (_, word: keyof typeof words) => words[word],
        ),
      })),
    };
  });
}
