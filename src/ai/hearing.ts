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
);
const wish = words(
  'want|need|prefer|like|please|let me|(?:can|could|may) (?:i|you)|connect|transfer',
  'عايز|عايزه|عاوز|عاوزه|اريد|ابغي|ابي|بدي|محتاج|محتاجه|ممكن|لو سمحت|من فضلك|حولني|وصلني|ينفع|خليني',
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
  /^(?:yes|yeah|yep|yup|sure|ok|okay|please|of course|go ahead|why not|send it|send|نعم|ايوه|ايوا|اه|اها|اكيد|تمام|ياريت|يا ريت|طبعا|اوك|اوكي|اوكيه|ماشي|ابعت|ابعتها|ابعته|ابعتيها|ارسل|ارسلها|تفضل|لو سمحت)(?![\p{L}\p{N}])/u;
const refuses = words("no|not|don'?t|later|لا|مش|بلاش|بعدين");
/** A short yes to what was just asked. Anything longer says something of its own. */
export function saysYes(text: string) {
  const said = plainWords(text);
  return agrees.test(said) && !refuses.test(said) && !/[?؟]/.test(said) && said.split(' ').length <= 6;
}

const greeting =
  /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|السلام عليكم|سلام|مرحبا|اهلا|هاي|الو|صباح الخير|مساء الخير)(?: there| all)?[\s!.,?؟،]*$/u;
/** A hello with a question mark still asks about nothing. */
export const onlyGreets = (text: string) => greeting.test(plainWords(text));
