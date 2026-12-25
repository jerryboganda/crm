import { type KnownLink, linksNow, type LinkPurpose } from '../approved-links.ts';
import type { Transaction } from '../db.ts';
import { listed } from '../knowledge.ts';
import { imagesEnded, imagesNow, type KnownImage, pictureFor } from '../library.ts';
import type { Offer } from '../offers.ts';
import type { Language } from '../outreach-text.ts';
import { answersAt, type KnownAnswer } from './answers.ts';
import { figuresIn, plainWords, sameMoney, speaksOfPrice } from './text.ts';

type Item = Pick<Offer, 'product' | 'name'>;
type Ended = { title: string; keywords: string[]; purpose: LinkPurpose | null };
/** What one business says about itself now, and what it said until a date that has passed. */
export type Knowledge = {
  answers: KnownAnswer[];
  links: KnownLink[];
  images: KnownImage[];
  ended: Ended[];
  endedImages: Pick<KnownImage, 'caption' | 'products'>[];
  /** What is for sale, by name, for when nobody can say what it costs. */
  sold: Item[];
};

/** Reads only the workspace that the transaction belongs to, like every other query. */
export async function lookUp(tx: Transaction, language: Language): Promise<Knowledge> {
  const { rows: ended } = await tx.query<Ended>(
    `select a.title,a.keywords,null purpose from approved_answers a where ${listed('a')} and a.valid_until<=now()
     union all select l.title,'{}',l.purpose from approved_links l
       where ${listed('l')} and l.valid_until<=now() and l.language in ($1,'both')`,
    [language],
  );
  return {
    answers: await answersAt(tx, new Date().toISOString()),
    links: await linksNow(tx, language),
    images: await imagesNow(tx, language),
    ended,
    endedImages: await imagesEnded(tx, language),
    sold: (await tx.query<Item>('select id product,name from products where active order by id')).rows,
  };
}

/** Words that say nothing about what a question is about. Arabic ones stand without their article. */
const common = new Set(
  `the and for you your our with what which when how much many does did have has had can could would will are was were
   this that there these from about any some get want need like please hello hey hi help thanks thank know tell send show
   give me my is it do to of in on at an or if be by we us so not no yes now still price cost picture photo image
   كام بكام كم هل ما ماذا هو هي في من علي عن الي ده دي ايه ازاي عايز عاوز عايزه اريد ممكن لو سمحت انا انت انتم عندكم
   عندي فيه مش او مع كل هذا هذه اللي يا سعر سعره ثمن تمن صوره صور شكرا مرحبا اهلا السلام عليكم ابعت ابعتلي`.split(
    /\s+/,
  ),
);
export const meaning = (text: string) =>
  new Set(
    (plainWords(text).match(/[\p{L}\p{N}]{2,}/gu) ?? [])
      .map((word) => word.replace(/^(?:[وفبك]?ال|لل)(?=.{3})/, '').replace(/(?<=[a-z]{3})(?<!s)s$/, ''))
      .filter((word) => !common.has(word)),
  );
const within = (part: Set<string>, whole: Set<string>) =>
  part.size > 0 && [...part].every((word) => whole.has(word));

/** Everything a customer may call a product: its name, and what the answers about it say people call it. */
export const callsIt = (product: string, name: string, answers: KnownAnswer[]) => [
  name,
  ...answers
    .filter(({ product_id }) => product_id === product)
    .flatMap(({ title, keywords = [] }) => [title, ...keywords]),
];
const namedIn = (text: string, items: Item[], answers: KnownAnswer[]) => {
  const said = meaning(text);
  return items.filter(({ product, name }) =>
    callsIt(product, name, answers).some((call) => within(meaning(call), said)),
  );
};

const priceIsOne = (offer: Offer) => (figure: ReturnType<typeof figuresIn>[number]) =>
  sameMoney(figure, offer.amount, offer.currency) ||
  (offer.regular_amount !== null && sameMoney(figure, offer.regular_amount, offer.currency));
const moneyIn = (text: string) => figuresIn(text).filter(({ kind }) => kind === 'money');

/** Answers that contradict each other, or that give another price than the catalogue. */
export function disputedAnswers(answers: KnownAnswer[], offers: Offer[]) {
  const disputed = new Set<string>();
  const read = answers.map((answer) => {
    const text = `${answer.title}\n${answer.body}`;
    return { answer, title: plainWords(answer.title), figures: figuresIn(text), priced: speaksOfPrice(text) };
  });
  for (const [index, one] of read.entries()) {
    const offer = one.answer.product_id && offers.find(({ product }) => product === one.answer.product_id);
    const money = one.figures.filter(({ kind }) => kind === 'money');
    if (offer && one.priced && money.length && !money.some(priceIsOne(offer))) disputed.add(one.answer.id);
    for (const other of read.slice(index + 1)) {
      const sameProduct = one.answer.product_id && one.answer.product_id === other.answer.product_id;
      if (one.title !== other.title && !(sameProduct && one.priced && other.priced)) continue;
      const differ = (['money', 'percent'] as const).some((wanted) => {
        const [mine, theirs] = [one, other].map(({ figures }) =>
          figures.filter(({ kind }) => kind === wanted).map(({ value }) => value),
        );
        return mine.length > 0 && theirs.length > 0 && !mine.some((value) => theirs.includes(value));
      });
      if (differ) for (const { answer } of [one, other]) disputed.add(answer.id);
    }
  }
  return disputed;
}

/** The customer has a picture to show, such as a receipt. Words of asking in between start another thought. */
const showsPicture =
  /(?:\b(?:can|could|may|shall|should) (?:i|we) (?:send|share|attach)|(?<!\b(?:can|could|may) )\b(?:i|we)(?:['’](?:ll|ve)| will| can| could| have| just)? (?:send|sent|share|shared|attach|attached|have|got))\b(?:(?!\b(?:(?:can|could|will|would|do) you|any|see|show)\b)[^.?!\n]){0,30}\b(?:pictures?|photos?|images?|pics?)\b|(?:ممكن\s)?(?<!\p{L})[هحس]?[اأ]?(?:بعت|رسل)ت?\s?ل?(?:ك|كم|كو)(?!\p{L})(?:(?!ممكن|عايز|عاوز|[اأ]ريد|وريني|[اأ]شوف)[^.?؟!\n]){0,30}صور\p{L}*|(?<!\p{L})عندي(?:(?!ممكن|عايز|عاوز|[اأ]ريد|وريني|[اأ]شوف)[^.?؟!\n]){0,15}صور\p{L}*/giu;
const wantsPicture =
  /\b(?:send|show|see|share|have|got|want|any|can i|could i|do you)\b.{0,40}\b(?:pictures?|photos?|images?|pics?)\b|(?:ابعت|ارسل|أرسل|وريني|ورينى|اشوف|أشوف|عايز|عاوز|اريد|أريد|ممكن|عندك|فيه).{0,40}(?:صور)/isu;
const wantsComparison =
  /\bcompar(?:e|ison)\b|\bdifferences? between\b|\bversus\b|\bvs\b|مقارن|قارن|الفرق بين/iu;
const wants: Record<'level' | 'account', RegExp> = {
  level:
    /\b(?:level|placement) test\b|\b(?:(?<!(?:^|[.,!?]\s*|\bbut )i )know|sure|find out|check|what(?:'s| is)|test)\b.{0,20}\bmy level\b|\bwhich level\b|\b(?:not sure|unsure|don['’]?t know|no idea)\b.{0,30}\blevels?\b|مستواي|(?:تحديد|اختبار|[أا]ي|[إا]نهي|[إا]يه) (?:ال)?مستو|(?:مش|مو|ما|لا|لست|غير) ?(?:عارف|مت[أا]كد|واثق|[أا]عرف).{0,30}مستو|محتار.{0,30}مستو/iu,
  account:
    /\b(?:open|create|make|set up|register|sign up)\b.{0,20}\baccount\b|(?:افتح|فتح|اعمل|أعمل|انشاء|إنشاء|انشئ|أنشئ|اسجل|أسجل).{0,20}حساب/iu,
};

export type Reason = 'conflict' | 'expired' | 'noPicture' | 'noLink';
export type Fault = { reason: Reason; about: string[] };
/** `offers` is null when the prices cannot be read, or differ between the accounts of one customer. */
type Given = { knowledge: Knowledge; offers: Offer[] | null; question: string; earlier: string[] };

/** A picture cannot be corrected like a sentence, so a price in its caption has to be the price of today. */
function doubtIn({ caption, products }: KnownImage, offers: Offer[] | null) {
  const prices = moneyIn(caption);
  if (!prices.length) return null;
  if (!offers) return 'unknown';
  const shown = offers.filter(({ product }) => products.includes(product));
  const right = (those: Offer[]) => prices.every((price) => those.some((offer) => priceIsOne(offer)(price)));
  if (!right(shown)) return 'wrong';
  return right(shown.filter(({ blocked }) => blocked !== 'priceExpired')) ? null : 'ended';
}

/** The picture and the links that a question calls for. The app chooses them, never the model. */
export function choose({ knowledge, offers, question, earlier }: Given) {
  const { answers, links, images, endedImages, sold } = knowledge;
  const named = [question, ...earlier.toReversed()]
    .map((text) => namedIn(text, offers ?? sold, answers))
    .find((found) => found.length);
  const products = (named ?? []).map(({ product }) => product);
  const compares = wantsComparison.test(question) && products.length > 1;
  const picture = wantsPicture.test(question.replace(showsPicture, ' '));
  const found = picture || compares ? pictureFor(images, products) : undefined;
  const doubt = found ? doubtIn(found, offers) : null;
  const purposes = (['level', 'account'] as const).filter((purpose) => wants[purpose].test(question));
  const linkFor = (fits: (link: KnownLink) => boolean) =>
    links.find((link) => fits(link) && link.product_id !== null && products.includes(link.product_id));
  const chosen = purposes.map((purpose) => ({
    purpose,
    link:
      linkFor((link) => link.purpose === purpose) ??
      links.find((link) => link.purpose === purpose && link.product_id === null),
  }));
  // Without a picture, the page of the product is the next best thing.
  const instead = picture && !found ? linkFor(({ purpose }) => purpose === 'other') : undefined;
  const noPicture = picture && !found && !instead;
  return {
    image: doubt ? undefined : found,
    links: [...chosen.flatMap(({ link }) => link ?? []), ...(instead ? [instead] : [])],
    /** The picture that fits, held back because of the price in its caption. */
    heldBack: doubt && found ? { image: found, doubt } : null,
    noPicture,
    endedPicture: noPicture ? pictureFor(endedImages, products) : undefined,
    noLink: chosen.filter(({ link }) => !link).map(({ purpose }) => purpose),
  };
}
export type Choice = ReturnType<typeof choose>;

/**
 * Why a person has to look first, whatever the model made of it: the sources contradict each other, they covered this
 * until a date that has passed, or the picture or link that was asked for is missing.
 */
export function faultIn(
  { knowledge: { answers, links, ended, sold }, offers: known, question }: Given,
  choice: Choice,
  used: { answers: string[]; products: string[]; disputedPrices: Set<string> },
): Fault | null {
  const offers = known ?? [];
  const { heldBack, endedPicture } = choice;
  const asked = meaning(question);
  const items = namedIn(question, known ?? sold, answers);
  const named = items.map(({ product }) => product);
  const inPlay = offers.filter(({ product }) => named.includes(product) || used.products.includes(product));
  const about = (title: string, keywords: string[] = []) =>
    [title, ...keywords].some((call) => within(meaning(call), asked)) ||
    [...meaning([title, ...keywords].join(' '))].filter((word) => asked.has(word)).length > 1;

  const disputed = disputedAnswers(answers, offers);
  const contradicting = [
    ...answers
      .filter(
        ({ id, title, keywords, product_id }) =>
          disputed.has(id) &&
          (used.answers.includes(id) ||
            about(title, keywords) ||
            (product_id && named.includes(product_id) && speaksOfPrice(question))),
      )
      .map(({ title }) => title),
    ...inPlay.filter(({ product }) => used.disputedPrices.has(product)).map(({ name }) => name),
    ...(heldBack?.doubt === 'wrong' ? [heldBack.image.caption] : []),
  ];
  if (contradicting.length) return { reason: 'conflict', about: [...new Set(contradicting)] };

  const current = [
    ...answers.map(({ title, body, keywords = [] }) => meaning([title, body, ...keywords].join(' '))),
    ...links.map(({ title }) => meaning(title)),
    ...offers.map(({ product, name, inclusions }) =>
      meaning([...callsIt(product, name, answers), ...inclusions].join(' ')),
    ),
  ];
  const past = ended.filter(({ title, keywords, purpose }) => {
    if (purpose && purpose !== 'other' && choice.noLink.includes(purpose)) return true;
    if (!about(title, keywords)) return false;
    const shared = [...meaning([title, ...keywords].join(' '))].filter((word) => asked.has(word));
    return !current.some((words) => shared.every((word) => words.has(word)));
  });
  const over = [
    ...past.map(({ title }) => title),
    ...(endedPicture ? [endedPicture.caption] : []),
    ...offers
      .filter(
        (offer) =>
          offer.blocked === 'priceExpired' &&
          (inPlay.includes(offer) ||
            (heldBack?.doubt === 'ended' && heldBack.image.products.includes(offer.product))),
      )
      .map(({ name }) => name),
  ];
  if (over.length) return { reason: 'expired', about: [...new Set(over)] };
  if (choice.noPicture) return { reason: 'noPicture', about: items.map(({ name }) => name) };
  if (choice.noLink.length && !used.answers.length) return { reason: 'noLink', about: [] };
  return null;
}

/** People often leave out the question mark. */
const asks =
  /[?؟]|\b(?:what|when|where|which|who|how|why|(?:can|could|may) (?:i|we|you)|do you|does|(?:is|are) there|tell me|(?:want|like|need) to know|interested in|details|information|info)\b|(?<!\p{L})(?:متى|[إا]?متى|فين|[أا]ين|كيف|[إا]زاي|ب?كام|هل|[إا]يه|عا[يو]ز\p{L}*|[أا]ريد|محتاج\p{L}*|ممكن|[أا]عرف|تفاصيل|مواعيد|معاد|موعد)(?!\p{L})/iu;
/** Whether a customer's words ask about something, so that a reply without any source deserves a look. */
export function asksAboutSomething(question: string) {
  const rest = question.replace(showsPicture, ' ');
  return asks.test(rest) && meaning(rest).size > 0;
}
