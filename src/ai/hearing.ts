import { asksWho } from './greeting.ts';
import { plainWords } from './text.ts';

const words = (...patterns: string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'iu');

const person =
  '(?:human|person|human being|agent|someone|somebody|representative|manager|supervisor|colleague|staff|advisor|operator|employee|team member)';
const personAr =
  '(?:حد|احد|شخص|انسان|بني ادم|بشر|موظف|موظفه|الموظف|مسؤول|المسؤول|مسئول|مدير|المدير|مشرف|المشرف|زميل|زميلك|خدمه العملاء|الدعم)';
const talkAr =
  '(?:اكلم|نكلم|اتكلم مع|احكي مع|اتحدث مع|اتحدث الي|اتواصل مع|كلمني|يكلمني|يرد علي|يرد عليا|حولني|حولوني|وصلني|وصلوني)';
const asksForOne = words(
  `(?:speak|talk|chat|connect(?: me)?|transfer(?: me)?|put me through|pass me|write|get me)(?: \\S+){0,2} (?:to|with|through to)?(?: \\S+){0,3} ?${person}`,
  `(?:want|need|prefer|get me|give me|like)(?: \\S+){0,3} (?:real |actual |live |human )?${person}`,
  `(?:real|live|actual|human) ${person}(?: please)?`,
  `(?:human|agent|representative|operator|person) please`,
  'not (?:a|the) (?:bot|robot|machine)',
  `${talkAr}(?: \\S+){0,3} ${personAr}`,
  `(?:عايز|عايزه|عاوز|عاوزه|اريد|ابغي|ابي|بدي|محتاج|محتاجه)(?: \\S+){0,2} ${personAr}`,
  `(?:حولني|حولوني|وصلني|وصلوني)(?: \\S+){0,2} (?:ل|لل)\\S+`,
  `${personAr} (?:حقيقي|حقيقيه|لو سمحت|من فضلك)`,
  // The same in Latin letters.
  '(?:a?kall?[ei]m|atkall?[ei]m ma3a?|ka?ll?[ei]mni|7awwe?ln[iy]|wassa?ln[iy])(?: \\S+){0,3} (?:7ad|had|sha5s|shakhs|mowaz{1,2}af|muwaz{1,2}af|modir|mas2ool|bany ?2?adam|5edmet|khedmet)(?: \\S+)?',
);
const wish = words(
  'want|need|prefer|like|please|let me|(?:can|could|may) (?:i|you)|connect|transfer',
  'عايز|عايزه|عاوز|عاوزه|اريد|ابغي|ابي|بدي|محتاج|محتاجه|ممكن|لو سمحت|من فضلك|حولني|وصلني|ينفع|خليني',
  '3aye?za?|ayez|ayza|3awe?za?|awez|m[uo]mkin|m[uo]mken|law sama7t|me7tag|yenfa3',
);
/** A customer who wants a person. Someone who only asks who is writing gets the honest answer to that. */
export function wantsPerson(text: string) {
  const said = plainWords(text);
  return asksForOne.test(said) && (!asksWho(text) || wish.test(said));
}

const sum = '(?:total|price|amount|cost|figure|sum|checkout|page|link)';
const sumAr = '(?:المبلغ|السعر|الاجمالي|المجموع|الرقم|الحساب|الصفحه|اللينك|الرابط)';
const differs = words(
  `${sum}(?: \\S+){0,6} (?:different|differs?|does ?n[o'’]?t match|not the same|higher|more than|wrong|another (?:price|amount))`,
  `(?:different|another|wrong|higher|not the same) ${sum}`,
  `${sumAr}(?: \\S+){0,5} (?:مختلف|مختلفه|غير|اعلي|اكتر|اكثر|اكبر|غلط|زياده|مش نفس)`,
  `(?:مبلغ|سعر|رقم) (?:تاني|ثاني|مختلف|غير|اعلي|اكبر|غلط)`,
);
/** Someone who was sent a price and sees another one where they pay. */
export const seesAnotherTotal = (text: string) => differs.test(plainWords(text));

const agrees =
  /^(?:yes|yeah|yep|yup|sure|ok|okay|please|of course|go ahead|why not|send it|send|نعم|ايوه|ايوا|اه|اها|اكيد|تمام|ياريت|يا ريت|طبعا|اوك|اوكي|اوكيه|ماشي|ابعت|ابعتها|ابعته|ابعتيها|ارسل|ارسلها|تفضل|لو سمحت|aywa|aywah|aiwa|ah|tamam|tmam|mashi|akeed|akid|yareet|na3am|eb3at|eb3atha|ok[ae]y)(?![\p{L}\p{N}])/u;
const refuses = words("no|not|don'?t|later|لا|مش|بلاش|بعدين|la2|la2a|mesh|msh|balash|ba3deen");
const denies = words("no|not|don'?t|never|لا|مش|بلاش|غير|la2|la2a|mesh|msh|balash", "\\p{L}+n['’]t");
export const saysNo = (text: string) => denies.test(plainWords(text));
/** A short yes to what was just asked. Anything longer says something of its own. */
export function saysYes(text: string) {
  const said = plainWords(text);
  return agrees.test(said) && !refuses.test(said) && !/[?؟]/.test(said) && said.split(' ').length <= 6;
}

const greeting =
  /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|السلام عليكم|سلام|مرحبا|اهلا|هاي|الو|صباح الخير|مساء الخير)(?: there| all)?[\s!.,?؟،]*$/u;
/** A hello with a question mark still asks about nothing. */
export const onlyGreets = (text: string) => greeting.test(plainWords(text));

const tongue = {
  en: {
    name: '(?:english|انجليزي|انجليزيه|انكليزي|ingle?ezy|ingli[sz]i|engli[sz]y)',
    by: '(?:in english|بالانجليزي|بالانجليزيه|بالانكليزي|b(?:el)? ?(?:engli[sz]h|engli[sz][iy]|ingle?ezy|ingli[sz]i))',
  },
  ar: {
    name: '(?:arabic|عربي|3arab[iy])',
    by: '(?:in arabic|بالعربي|بالعربيه|b(?:[ei]l)? ?3arab[iy])',
  },
};
const polite = '(?:please|pls|instead|now|لو سمحت|من فضلك|law sama7t)';
const talks =
  "(?:speak|write|reply|answer|talk|chat|continue|switch|respond|text me|explain|let'?s use|use|prefer|اكتب|اكتبي|اكتبلي|تكتب|تكتبلي|رد|ردي|ترد|تردي|كلمني|كلميني|تكلمني|اتكلم|تكلم|نتكلم|نكمل|خلينا|جاوبني|تتكلم|بتتكلم|يبقي|يكون|اشرح|اشرحلي|rod|roddo?|kall?[ei]mni|ektebli?)";
const notThis =
  "(?:(?:don'?t|do not|can'?t|cannot|can not) (?:really )?(?:speak|read|understand|know|write)|(?:مش|لا|ما) (?:بفهم|افهم|فاهم|بعرف|اعرف|اجيد|بتكلم|اتكلم|بقرا|اقرا)|مبفهمش|مبعرفش|معرفش)";
const ends = `(?= ${polite}| ?[!.,?؟،]|$)`;
const asksFor = (language: 'en' | 'ar') => {
  const { name, by } = tongue[language];
  return {
    // Whoever does not read one language wants the other, although the words name the first.
    lacks: words(
      `${notThis} ${tongue[language === 'en' ? 'ar' : 'en'].name}(?! (?:well|very|good|enough|better|كويس|جيدا|اوي|قوي|كفايه))`,
    ),
    wants: [
      words(
        `${talks}(?: \\S+){0,4} ${by}`,
        `${talks}(?: to| with me| ب)? ${name}${ends}`,
        `${name} only`,
        `only ${name}`,
      ),
      // On its own it can only be about how to go on. In a longer message it may be about a book.
      new RegExp(
        `^(?:to |please |pls |لو سمحت |من فضلك |ممكن |ممكن نكمل )*(?:${name}|${by})(?: ${polite})*[\\s!.,?؟،]*$`,
        'iu',
      ),
    ],
  };
};
const languages = { en: asksFor('en'), ar: asksFor('ar') };
const names = { en: words(tongue.en.name, tongue.en.by), ar: words(tongue.ar.name, tongue.ar.by) };
/** Whoever learns or teaches a language names it as well, and wants nothing changed. */
const learns = words(
  'learn|learning|study|studying|teach|teaching|improve|practi[cs]e|اتعلم|تعلم|نتعلم|يتعلم|ادرس|اذاكر|احسن|اتمرن|at3all?em',
);
/** The language a customer asks the agent to write in, or null when they do not. */
export function asksLanguage(text: string): 'en' | 'ar' | null {
  const said = plainWords(text);
  if (learns.test(said)) return null;
  for (const language of ['en', 'ar'] as const) if (languages[language].lacks.test(said)) return language;
  // "In Arabic or English?" leaves the choice to us.
  if (names.en.test(said) && names.ar.test(said)) return null;
  return (['en', 'ar'] as const).find((one) => languages[one].wants.some((asks) => asks.test(said))) ?? null;
}

const paid = words(
  "(?:i|we)(?:'ve|’ve| have)?(?: just| already| now| have)* (?:paid(?! attention)|transferred|settled it|settled the)",
  "(?:i|we)(?:'ve|’ve| have)?(?: just| already)* (?:made|completed|sent|did|done|finished) (?:the |my |a )?(?:payment|transfer|money|deposit)",
  '(?:payment|transfer)(?: is| was| has been)?(?: now)? (?:done|made|sent|complete|completed)',
  '(?:payment|transfer) (?:went|has gone) through',
  '^(?:just |already )?(?:paid|transferred)',
  '(?:انا |احنا )?(?:دفعت|دفعنا|سددت|سددنا|حولت|حولنا)(?:ها|ه|لكم|لك|لكو)?',
  '(?:بعت|بعتلكم|ارسلت) (?:الفلوس|المبلغ|التحويل)',
  'تم (?:الدفع|التحويل|السداد)',
  '(?:ana |e7na )?(?:dafa3t|dafa3na|7awwe?lt|7awelt|saddedt)',
);
/** Words that turn "I paid" into something that has not happened, or that nobody claims. */
const notPaid = words(
  "have i|had i|how much|what|is the|was the|has the|did|هل|not|never|haven[’']?t|hasn[’']?t|didn[’']?t|once|after|when|if|before|until|will|لو|لما|اذا|قبل|بعد|عندما|لم|لسه|ما|مش|lw|lamma|lessa",
);
/** A customer who says that they paid. Only a person can find out whether the money arrived. */
export const saysPaid = (text: string) =>
  plainWords(text)
    .split(/[.!?؟,،;\n]| but | and then | بس /u)
    .some((part) => {
      const found = paid.exec(part.trim());
      return !!found && !notPaid.test(part.trim().slice(0, found.index + found[0].length));
    });

const wantsBack = words(
  '(?:want|need|give me|get|like) (?:\\S+ ){0,2}(?:refund|money back)|refund (?:me|please)',
  '(?:عايز|عاوز|اريد|رجعوا|رجعولي|رجعلي|ابي|ابغي) (?:\\S+ )?(?:فلوسي|استرداد|استرجاع)',
);
const bad = '(?:terrible|awful|horrible|worst)';
const unhappy = words(
  'complain|complaint|scam|scammed|fraud|cheated|cheating me|ripped off|unacceptable|disgusting|furious',
  '(?:very|so|really) (?:angry|disappointed|unhappy|upset)|not happy',
  // Whoever dislikes the thing they have now may well want to buy another.
  `${bad} (?:service|experience|support|company|shop|staff)|(?:service|experience|support|company)(?: \\S+){0,2} ${bad}`,
  'شكوي|اشتكي|بشتكي|هشتكي|نصابين|نصاب|احتيال|زعلان جدا|مستاء|غير مقبول',
  '(?:خدمه|الخدمه|خدمتكم|تعامل|التعامل|تعاملكم)(?: \\S+){0,2} (?:زفت|سيء|سيئه|وحشه|وحش|اسوا)|اسوا (?:خدمه|تعامل|شركه|تجربه)',
);
/** What an unhappy customer needs a person for, whatever else the message says, or null. */
export function complains(text: string) {
  const said = plainWords(text);
  return wantsBack.test(said) ? 'refund' : unhappy.test(said) ? 'complaint' : null;
}

const contact =
  '(?:message|text|contact|call|write(?: to)?|ping|email|whatsapp) (?:me|us)|(?:check|speak|talk)(?: back)?|كلمني|كلموني|كلميني|اتصل|راسلني|راسلوني|تواصل معي|تواصلوا معي|(?:اكتب|اكتبوا|اكتبي) لي|اكتبلي|اكتبولي|(?:ابعتلي|ابعتولي|ابعت لي) (?:رساله|مسج|message)|kall?[ei]mni';
const again =
  '(?:later|again|another (?:day|time)|tomorrow|tonight|morning|afternoon|evening|(?:next|in|on|after|at) \\S*(?:week|weeks|month|months|days?|hours?|\\d+)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|بكره|بكرا|غدا|بعدين|لاحقا|بعد|يوم|الاحد|الحد|الاثنين|الاتنين|الثلاثاء|التلات|الاربعاء|الاربع|الخميس|الجمعه|السبت|الاسبوع|الشهر|الساعه|bokra|bukra|ba3d)';
/** Asking for something now, such as a price, is no permission to write again. A reminder or a later time is. */
const asksBack = words(
  'remind (?:me|us)|(?:get|come) back to (?:me|us)|follow up|send (?:me|us) an? (?:reminder|message)',
  'ذكرني|ذكروني|فكرني|فكروني|تابع معي|تابع معايا|تابعوني|ارجعلي|ارجعولي|fakkarni|fa[k]+arni',
  `(?:${contact})(?: \\S+){0,6} ${again}`,
  `${again}(?: \\S+){0,4} (?:${contact})`,
);
const offersBack = words(
  '(?:message|text|remind|contact|write to|follow up with|check in with|get back to) you|remind|reminder|follow up|check back',
  'اذكرك|نذكرك|افكرك|نفكرك|اراسلك|نراسلك|اتابع معك|نتابع معك|اتابع معاك|نتابع معاك|ارجعلك|نرجعلك|اكتب لك|نكتب لك|ابعتلك|نبعتلك|اكلمك|نكلمك|اتواصل معك|نتواصل معك|تذكير',
);
const leavesAlone = words(
  "(?:don'?t|do not|never|stop|no need to|please no)(?: \\S+){0,4} (?:message|messaging|text|texting|remind|contact|call|calling|write|ping|email|follow)",
  '(?:لا|ما|بلاش|مش عايز|مش عاوز|مش عايزه|لا اريد)(?: \\S+){0,2} (?:يكلمني|يراسلني|يبعتلي|يتصل|تتصل|تكلمني|تكلموني|تبعتلي|تبعتولي|ترسل|تذكرني|تراسلني|تتواصل|تفكرني|رسايل|رسائل)|متكلمنيش|متبعتليش|متفكرنيش',
);
/**
 * Whether these words of a customer agree to hear from the business again: they ask for it themselves, or say yes to
 * the question that stands right before.
 */
export function agreesToContact(text: string, before = '') {
  const said = plainWords(text);
  const asked = plainWords(before);
  if (leavesAlone.test(said)) return false;
  if (asksBack.test(said)) return true;
  return /[?؟]/.test(asked) && offersBack.test(asked) && agrees.test(said) && !saysNo(text);
}
