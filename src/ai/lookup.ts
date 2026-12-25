import { type KnownLink, linksNow, type LinkPurpose } from '../approved-links.ts';
import type { Transaction } from '../db.ts';
import { imagesNow, type KnownImage, pictureFor } from '../library.ts';
import type { Offer } from '../offers.ts';
import type { Language } from '../outreach-text.ts';
import { answersAt, type KnownAnswer } from './answers.ts';
import { figuresIn, plainWords, sameMoney, speaksOfPrice } from './text.ts';

type Ended = { title: string; keywords: string[]; purpose: LinkPurpose | null };
/** What one business says about itself now, and what it said until a date that has passed. */
export type Knowledge = { answers: KnownAnswer[]; links: KnownLink[]; images: KnownImage[]; ended: Ended[] };

/** Reads only the workspace that the transaction belongs to, like every other query. */
export async function lookUp(tx: Transaction, language: Language): Promise<Knowledge> {
  const { rows: ended } = await tx.query<Ended>(
    `select title,keywords,null purpose from approved_answers where retired_at is null and valid_until<=now()
     union all select title,'{}',purpose from approved_links
       where retired_at is null and valid_until<=now() and language in ($1,'both')`,
    [language],
  );
  return {
    answers: await answersAt(tx, new Date().toISOString()),
    links: await linksNow(tx, language),
    images: await imagesNow(tx, language),
    ended,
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
const namedIn = (text: string, offers: Offer[], answers: KnownAnswer[]) => {
  const said = meaning(text);
  return offers.filter(({ product, name }) =>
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

/** Asking for a picture, not telling about one. */
const wantsPicture =
  /\b(?:send|show|see|share|have|got|want|any|can i|could i|do you)\b.{0,40}\b(?:pictures?|photos?|images?|pics?)\b|(?:ابعت|ارسل|أرسل|وريني|ورينى|اشوف|أشوف|عايز|عاوز|اريد|أريد|ممكن|عندك|فيه).{0,40}(?:صور)/isu;
const wantsComparison =
  /\bcompar(?:e|ison)\b|\bdifferences? between\b|\bversus\b|\bvs\b|مقارن|قارن|الفرق بين/iu;
const wants: Record<'level' | 'account', RegExp> = {
  level:
    /\b(?:level|placement) test\b|\b(?:know|sure|find out|check|what(?:'s| is)|test)\b.{0,20}\bmy level\b|\bwhich level (?:am|suits|should|do i)\b|(?:مستواي|مستوايا|تحديد (?:ال)?مستو|اختبار (?:ال)?مستو)/iu,
  account:
    /\b(?:open|create|make|set up|register|sign up)\b.{0,20}\baccount\b|(?:افتح|فتح|اعمل|أعمل|انشاء|إنشاء|انشئ|أنشئ|اسجل|أسجل).{0,20}حساب/iu,
};

export type Reason = 'conflict' | 'expired' | 'noPicture' | 'noLink';
export type Fault = { reason: Reason; about: string[] };
type Given = { knowledge: Knowledge; offers: Offer[]; question: string; earlier: string[] };

/** The picture and the links that a question calls for. The app chooses them, never the model. */
export function choose({ knowledge: { answers, links, images }, offers, question, earlier }: Given) {
  const named = [question, ...earlier.toReversed()]
    .map((text) => namedIn(text, offers, answers))
    .find((found) => found.length);
  const products = (named ?? []).map(({ product }) => product);
  const compares = wantsComparison.test(question) && products.length > 1;
  const picture = wantsPicture.test(question);
  const found = picture || compares ? pictureFor(images, products) : undefined;
  // A picture cannot be corrected like a sentence, so a price in its caption has to be the price of today.
  const stale =
    !!found &&
    moneyIn(found.caption).some(
      (figure) =>
        !offers.some((offer) => found.products.includes(offer.product) && priceIsOne(offer)(figure)),
    );
  const image = stale ? undefined : found;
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
  const instead = picture && !image && !stale ? linkFor(({ purpose }) => purpose === 'other') : undefined;
  return {
    image,
    links: [...chosen.flatMap(({ link }) => link ?? []), ...(instead ? [instead] : [])],
    stale: stale ? found : undefined,
    noPicture: picture && !image && !instead,
    noLink: chosen.filter(({ link }) => !link).map(({ purpose }) => purpose),
  };
}
export type Choice = ReturnType<typeof choose>;

/**
 * Why a person has to look first, whatever the model made of it: the sources contradict each other, they covered this
 * until a date that has passed, or the picture or link that was asked for is missing.
 */
export function faultIn(
  { knowledge: { answers, links, ended }, offers, question }: Given,
  choice: Choice,
  used: { answers: string[]; products: string[]; disputedPrices: Set<string> },
): Fault | null {
  const asked = meaning(question);
  const named = namedIn(question, offers, answers).map(({ product }) => product);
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
    ...(choice.stale ? [choice.stale.caption] : []),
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
    ...inPlay.filter(({ blocked }) => blocked === 'priceExpired').map(({ name }) => name),
  ];
  if (over.length) return { reason: 'expired', about: [...new Set(over)] };
  if (choice.noPicture) return { reason: 'noPicture', about: inPlay.map(({ name }) => name) };
  if (choice.noLink.length && !used.answers.length) return { reason: 'noLink', about: [] };
  return null;
}

/** Whether a customer's words ask about something, so that a reply without any source deserves a look. */
export const asksAboutSomething = (question: string) => /[?؟]/.test(question) && meaning(question).size > 0;
