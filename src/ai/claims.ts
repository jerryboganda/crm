import { plainWords } from './text.ts';

const words = (...patterns: string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`, 'giu');

/** Nobody can promise these, unless the business wrote the same itself. */
const promises = words(
  'guarantee[ds]?|guaranteeing|promise[ds]?|assured?',
  "you(?:'ll|’ll| will) (?:definitely|certainly|surely|absolutely|always)",
  "you(?:'ll|’ll| will|'re going to|’re going to| are going to)(?: \\S+){0,2} (?:pass|succeed|win|achieve|get the (?:job|score|grade|result))",
  'certain to|sure to|no risk|risk free|never fails?',
  '(?:و|ب)?(?:ضمان|الضمان|مضمون|مضمونه|نضمن|اضمن|بنضمن|بضمن|هنضمن)(?:لك|لكم)?',
  '(?:اوعدك|نوعدك|بوعدك|وعد مني)',
  '(?:هت|ست|راح ت|بت)(?:نجح|فوز|حقق|وصل للنتيجه)\\S*',
  '(?:اكيد|بالتاكيد) (?:هت|ست)\\S+',
);
const money = '(?:payment|transfer|money|deposit|invoice|order)';
const moneyAr = '(?:الدفع|الدفعه|دفعتك|دفعك|المبلغ|التحويل|تحويلك|الفلوس|فلوسك|الحواله)';
/** Only the business's own records say what was paid, and the agent does not read them. */
const settled = words(
  `(?:your|the|this) ${money}(?: \\S+){0,4} (?:received|confirmed|arrived|complete|completed|successful|paid|verified|approved|cleared)`,
  `${money}(?: (?:is|was|has been))?(?: now)? (?:received|confirmed|verified|approved|cleared|successful)`,
  `${money} (?:went|has gone|came) through`,
  `(?:received|confirmed|got|verified|see)(?: \\S+){0,1} (?:your|the) ${money}`,
  "you(?:'ve|’ve| have) (?:already )?paid",
  "we(?:'ve| have)? (?:got|been) paid",
  '(?:activated|opened|unlocked|enabled) (?:your|the) (?:account|access|subscription|membership)',
  '(?:account|access|subscription|membership) (?:is|has been)(?: now)? (?:active|activated|open|opened|ready)',
  `(?:وصل|وصلت|وصلنا|وصلني|وصلتني|وصلتنا|استلمنا|استلمت|تم استلام|تم تاكيد|اتاكد|اتاكدنا|تاكدنا|تاكد)(?: \\S+){0,2} ${moneyAr}`,
  `${moneyAr}(?: \\S+){0,2} (?:وصل|وصلت|وصلنا|وصلني|وصلتني|وصلتنا|تم|تاكد|اتاكد|اتاكدت|مؤكد|ناجح|ناجحه)`,
  `تم ${moneyAr}`,
  '(?:تم (?:تفعيل|فتح)|فعلت|فعلنا|فتحنا) (?:حسابك|اشتراكك|الحساب|الاشتراك)',
  '(?:حسابك|اشتراكك) (?:اتفعل|تفعل|تم تفعيله|شغال|مفعل|جاهز)',
);
/** "We cannot guarantee" is honest. "Do not worry, you will pass" is not, so only what stands right before it counts. */
const denied =
  /(?:^|[^\p{L}])(?:no|not|never|cannot|\p{L}+n['’]t|nobody can)(?: (?:really|ever|able to|a|any))?$|(?:^|[^\p{L}])(?:لا|لن|لم|ما|مش|بدون|من غير)(?: (?:نقدر|اقدر|يمكن|يمكننا|يمكنني|نستطيع|استطيع|احد|حد))?$/iu;
const claims = (text: string, said: string) => {
  for (let at = text.indexOf(said); at >= 0; at = text.indexOf(said, at + 1))
    if (!denied.test(text.slice(0, at).trimEnd())) return true;
  return false;
};
/** Something for less than the catalogue says. The figure itself can only come from there, and the words must as well. */
const favours = words(
  'discount(?:ed|s)?|price cuts?|(?:money|something|a bit|a little) off',
  '(?:special|better|lower|reduced|cheaper) (?:price|rate|deal|offer)s?(?! than)',
  '(?:lower|reduce|drop|cut|waive|beat|match) (?:the |your |this |that )?(?:price|cost|fee|total)s?(?! than)',
  '(?:for|completely|totally) free|free (?:of charge|delivery|shipping|trial|month|gift|extra|upgrade)',
  'خصم|الخصم|خصومات|تخفيض|تخفيضات|مخفض|مخفضه|مجانا|(?:ال)?مجاني(?:ه)?|ببلاش|هديه',
  '(?:سعر|عرض) (?:خاص|احسن|اقل|ارخص)',
);
const declines = words(
  "no|not|never|cannot|without|unable|\\p{L}+n['’]t",
  'لا|لن|لم|ما|مش|مفيش|مافيش|ليس|ليست|لايوجد|بدون|من غير|غير متاح|غير متوفر',
);
/** "No worries" refuses nothing. */
const soothes = words(
  "no (?:worries|problem)|(?:don'?t|do not) worry|لا تقلق|متقلقش|ما تقلق|لا مشكله|مش مشكله|مفيش مشكله",
);
const refusedAfter =
  /^(?: \S+){0,2} (?:(?:is|are) not|(?:is|are)n['’]t|not available|مش متاح|غير متاح|غير متوفر|مش متوفر|مش موجود)/u;
const lowered = /^(?:discount|reduced|lower|special|الخصم|خصم|خصومات|تخفيض|مخفض)/u;
/** The words that offer a discount. A condition or a question offers one as well, and only a refusal does not. */
const favoursIn = (text: string) =>
  sentences(plainWords(text).replace(soothes, ' '))
    .flatMap((sentence) => sentence.split(/ (?:and|but|بس|لكن|ولكن) /u))
    .flatMap((part) =>
      [...part.matchAll(favours)].flatMap(({ 0: found, index }) => {
        declines.lastIndex = 0;
        return declines.test(part.slice(0, index)) || refusedAfter.test(part.slice(index + found.length))
          ? []
          : [found];
      }),
    );

/** "Once the payment is confirmed" says when something happens, not that it did. */
const condition = words(
  'once|after|when|as soon as|if|until|before|whether',
  'بعد|بمجرد|لما|عند|اول ما|حين|اذا|لو|قبل|حتي',
);
const sentences = (text: string) => plainWords(text).split(/(?<=[.!?؟;،,])\s|\n/u);

/** Capital letters that name nothing: the word for oneself, days, months and languages. */
const ordinary = new Set(
  `I OK Okay Hi Hello WhatsApp PDF Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April
   May June July August September October November December English Arabic British Egyptian Please Thank Thanks Yes No`.split(
    /\s+/,
  ),
);
const bare = (word: string) => word.replace(/['’]\p{L}+$/u, '');

/**
 * Names in a reply that nobody gave the agent, such as another company or its product. English gives a name away with a
 * capital inside a sentence or within the word, and in Arabic any word in Latin letters is one.
 */
export function strangeNames(text: string, given: string) {
  const known = new Set((given.match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => plainWords(word)));
  const arabic = /\p{Script=Arabic}/u.test(text);
  const found = new Set<string>();
  for (const match of text.matchAll(/[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}'’]*/gu)) {
    const word = bare(match[0]);
    if (!/^\p{Script=Latin}{2,}/u.test(word) || ordinary.has(word) || known.has(plainWords(word))) continue;
    const before = text.slice(0, match.index).trimEnd();
    const opens = !before || /[.!?:؟\n•*-]$/u.test(before) || /\n\s*$/.test(text.slice(0, match.index));
    if (arabic ? word.length > 2 : /^\p{Lu}/u.test(word) && (!opens || /\p{Ll}\p{Lu}/u.test(word)))
      found.add(word);
  }
  return [...found];
}

/**
 * Why a reply that nobody reads first may not go out, whatever the model was told, or nothing. `named` holds words that
 * may be repeated and prove nothing.
 */
export function claimsTooMuch(text: string, given: string, named = '') {
  const written = plainWords(given);
  const plain = plainWords(text);
  const promised = [...plain.matchAll(promises)].some(
    ({ 0: said, index }) => !denied.test(plain.slice(0, index).trimEnd()) && !claims(written, said),
  );
  if (promised) return 'It promised something that is not in the sources.';
  for (const sentence of sentences(text)) {
    settled.lastIndex = 0;
    const said = settled.exec(sentence);
    if (!said) continue;
    condition.lastIndex = 0;
    if (!condition.test(sentence.slice(0, said.index + said[0].length)))
      return 'It said that something was paid or is active, which only a person can confirm.';
  }
  const allowed = new Set(favoursIn(given).map(plainWords));
  // An offer with a usual price above its own is cheaper now, and the sources say by how much.
  const reduced = /"usual_price":"/.test(given);
  if (favoursIn(text).some((word) => !allowed.has(word) && !(reduced && lowered.test(plainWords(word)))))
    return 'It offered a discount or something for free that is not in the sources.';
  const names = strangeNames(text, `${given}\n${named}`);
  return names.length ? `It named something that is not in the sources: ${names.join(', ')}.` : null;
}
