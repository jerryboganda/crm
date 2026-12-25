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
  en: '(?:english|انجليزي|انجليزيه|الانجليزي|الانجليزيه|بالانجليزي|بالانجليزيه|بالانجليزى|انكليزي|بالانكليزي|ingle?ezy|ingli[sz]i|bel ?english|bel ?engli[sz][iy])',
  ar: '(?:arabic|عربي|العربي|العربيه|بالعربي|بالعربيه|3arab[iy]|bel ?3arab[iy]|bil ?3arab[iy])',
};
const talks =
  "(?:speak|write|reply|answer|talk|chat|continue|switch|respond|text me|explain|let'?s use|use|prefer|اكتب|اكتبي|اكتبلي|رد|ردي|رد عليا|رد علي|كلمني|كلميني|اتكلم|تكلم|نتكلم|نكمل|خلينا|جاوبني|تتكلم|بتتكلم|اشرحلي|rod|roddo?|kall?[ei]mni|ektebli?)";
const notThis =
  "(?:(?:don'?t|do not|can'?t|cannot|can not) (?:really )?(?:speak|read|understand|know|write)|(?:مش|لا|ما) (?:بفهم|افهم|فاهم|بعرف|اعرف|اجيد|بتكلم|اتكلم|بقرا|اقرا)|مبفهمش|مبعرفش|معرفش)";
const asksFor = (language: 'en' | 'ar') => [
  words(`${talks}(?: \\S+){0,4} ${tongue[language]}`, `${tongue[language]} only`, `only ${tongue[language]}`),
  // On its own it can only be about how to go on. In a longer message it may be about a book.
  new RegExp(
    `^(?:in |to |لو سمحت |من فضلك |ممكن |ممكن نكمل |please |pls )*${tongue[language]}(?: please| pls| لو سمحت| من فضلك| law sama7t)*[\\s!.,?؟،]*$`,
    'iu',
  ),
  words(`${notThis}(?: \\S+){0,2} ${tongue[language === 'en' ? 'ar' : 'en']}`),
];
const languages = { en: asksFor('en'), ar: asksFor('ar') };
/** The language a customer asks the agent to write in, or null when they do not. */
export function asksLanguage(text: string): 'en' | 'ar' | null {
  const said = plainWords(text);
  // Whoever does not read one language wants the other, although the words name the first.
  for (const language of ['en', 'ar'] as const) if (languages[language][2].test(said)) return language;
  const wanted = (['en', 'ar'] as const).filter((one) => languages[one].some((asks) => asks.test(said)));
  return wanted.length === 1 ? wanted[0] : null;
}

const paid = words(
  "(?:i|we)(?:'ve|’ve| have)?(?: just| already| now| have)* (?:paid|transferred|settled it|settled the)",
  "(?:i|we)(?:'ve|’ve| have)?(?: just| already)* (?:made|completed|sent|did|done|finished) (?:the |my |a )?(?:payment|transfer|money|deposit)",
  '(?:payment|transfer)(?: is| was| has been)?(?: now)? (?:done|made|sent|complete|completed)',
  '^(?:just |already )?(?:paid|transferred)',
  '(?:انا |احنا )?(?:دفعت|دفعنا|سددت|سددنا|حولت|حولنا)(?:ها|ه|لكم|لك|لكو)?',
  '(?:بعت|بعتلكم|ارسلت) (?:الفلوس|المبلغ|التحويل)',
  'تم (?:الدفع|التحويل|السداد)',
  '(?:ana |e7na )?(?:dafa3t|dafa3na|7awwe?lt|7awelt|saddedt)',
);
/** Words that turn "I paid" into something that has not happened, or that nobody claims. */
const notPaid = words(
  "is the|was the|has the|did|هل|not|never|haven[’']?t|hasn[’']?t|didn[’']?t|once|after|when|if|before|until|will|لو|لما|اذا|قبل|بعد|عندما|لم|لسه|ما|مش|lw|lamma|lessa",
);
/** A customer who says that they paid. Only a person can find out whether the money arrived. */
export const saysPaid = (text: string) =>
  plainWords(text)
    .split(/[.!?؟,،;\n]| but | and then | بس /u)
    .some((part) => {
      const found = paid.exec(part.trim());
      return !!found && !notPaid.test(part.trim().slice(0, found.index + found[0].length));
    });

const unhappy = words(
  'complain|complaint|scam|scammed|fraud|cheated|ripped off|terrible|awful|unacceptable|disgusting|furious|very (?:angry|disappointed|unhappy|upset)|(?:so|really) (?:angry|disappointed|unhappy|upset)|worst',
  '(?:want|need|give me|get) (?:\\S+ ){0,2}(?:refund|money back)',
  'شكوي|اشتكي|بشتكي|هشتكي|نصب|نصابين|نصاب|احتيال|زفت|سيء جدا|سيئه جدا|اسوا|زعلان جدا|مستاء|غير مقبول',
  '(?:عايز|عاوز|اريد|رجعوا|رجعولي|رجعلي|ابي|ابغي) (?:\\S+ )?(?:فلوسي|استرداد|استرجاع)',
);
/** A customer who is unhappy or wants their money back, whatever else the message says. */
export const complains = (text: string) => unhappy.test(plainWords(text));

const contact =
  '(?:message|text|remind|contact|call|write(?: to)?|ping|email|whatsapp) (?:me|us)|(?:get|come) back to (?:me|us)|follow up(?: with (?:me|us))?|(?:check|speak|talk) (?:back )?(?:again |later )';
const contactAr =
  'كلمني|كلموني|كلميني|ذكرني|ذكروني|فكرني|فكروني|راسلني|راسلوني|ابعتلي|ابعتولي|تابع معي|تابع معايا|تابعوني|ارجعلي|ارجعولي|تواصل معي|تواصلوا معي|kall?[ei]mni|fakkarni|fa[k]+arni|eb3atli';
const asksBack = words(contact, contactAr);
const offersBack = words(
  '(?:message|text|remind|contact|write to|follow up with|check in with|get back to) you|remind|reminder|follow up|check back',
  'اذكرك|نذكرك|افكرك|نفكرك|اراسلك|نراسلك|اتابع معك|نتابع معك|اتابع معاك|نتابع معاك|ارجعلك|نرجعلك|اكتب لك|نكتب لك|ابعتلك|نبعتلك|اكلمك|نكلمك|اتواصل معك|نتواصل معك|تذكير',
);
const leavesAlone = words(
  "(?:don'?t|do not|never|stop|no need to|please no)(?: \\S+){0,2} (?:message|messaging|text|texting|remind|contact|call|calling|write|ping|email|follow)",
  '(?:لا|ما|بلاش|مش عايز|مش عاوز)(?: \\S+){0,2} (?:تكلمني|تكلموني|تبعتلي|تبعتولي|ترسل|تذكرني|تراسلني|تتواصل|تفكرني|رسايل|رسائل)|متكلمنيش|متبعتليش|متفكرنيش',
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
