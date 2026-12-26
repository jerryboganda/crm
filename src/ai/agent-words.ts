import type { Language } from '../outreach-text.ts';
import type { Dialect } from './greeting.ts';

type Key =
  | 'person'
  | 'queue'
  | 'closed'
  | 'checkTotal'
  | 'compare'
  | 'helper'
  | 'paid'
  | 'again'
  | 'when'
  | 'where'
  | 'noSuchTime'
  | 'passed'
  | 'quiet'
  | 'propose'
  | 'agreed'
  | 'keeps'
  | 'keepsAbout';
type Words = Record<Key, string>;

const english: Words = {
  person: 'I am passing you to a colleague, who will answer you here.',
  queue: 'I am passing you to my colleagues. The first one who is free will answer you here.',
  closed: 'I am passing you to my colleagues. We are closed now, so they will answer you here once we open.',
  checkTotal:
    'Please check the total on that page before you pay. If it is not the same, tell me here and do not pay yet.',
  compare: 'Would you like a picture that compares them?',
  helper: '{helper} can help you with this.',
  paid: 'Thank you for telling me. I cannot see payments myself, so a colleague will check it.',
  again: 'A colleague will write to you here on {time}.',
  when: 'Which day and which time suit you?',
  where: 'Which city or country are you in? Then I have the right time for you.',
  noSuchTime: 'The clocks change that day, so I cannot be sure of that hour. Which other time suits you?',
  passed: 'That time has already passed. Which day and which time suit you?',
  quiet: 'We write between {from} and {to} your time. Which time suits you then?',
  propose: 'We will write to you here on {time}. Is that right?',
  agreed: 'Agreed. We will write to you here on {time}.',
  keeps: 'Hello {name}, we are writing at the time you agreed with us. Shall we go on here?',
  keepsAbout:
    'Hello {name}, we are writing about {about} at the time you agreed with us. Shall we go on here?',
};

const standard: Words = {
  person: 'سأحوّلك الآن إلى أحد الزملاء، وسيرد عليك هنا.',
  queue: 'سأحوّلك الآن إلى الزملاء، وسيرد عليك هنا أول من يتفرغ منهم.',
  closed: 'سأحوّلك الآن إلى الزملاء. نحن خارج مواعيد العمل، وسيردون عليك هنا عندما نفتح.',
  checkTotal: 'راجع المبلغ الإجمالي في الصفحة قبل الدفع من فضلك. إذا كان مختلفًا فأخبرني هنا ولا تدفع الآن.',
  compare: 'هل تحب أن أرسل لك صورة تقارن بينها؟',
  helper: 'يساعدك في هذا {helper}.',
  paid: 'شكرًا لإخباري. لا يمكنني رؤية المدفوعات بنفسي، لذلك سيتحقق منها أحد الزملاء.',
  again: 'سيكتب إليك أحد الزملاء هنا {time}.',
  when: 'ما اليوم والوقت المناسبان لك؟',
  where: 'في أي مدينة أو دولة أنت؟ حتى أحدد الوقت الصحيح عندك.',
  noSuchTime: 'تتغير الساعة في ذلك اليوم، لذلك لا يمكنني تأكيد هذا الوقت. ما الوقت الآخر المناسب لك؟',
  passed: 'مر هذا الوقت بالفعل. ما اليوم والوقت المناسبان لك؟',
  quiet: 'نكتب بين الساعة {from} والساعة {to} بتوقيتك. ما الوقت المناسب لك بينهما؟',
  propose: 'سنكتب إليك هنا {time}. هل هذا صحيح؟',
  agreed: 'اتفقنا. سنكتب إليك هنا {time}.',
  keeps: 'أهلًا {name}، نكتب إليك في الوقت الذي اتفقنا عليه. هل نكمل هنا؟',
  keepsAbout: 'أهلًا {name}، نكتب إليك بخصوص {about} في الوقت الذي اتفقنا عليه. هل نكمل هنا؟',
};

const egyptian: Words = {
  person: 'هحوّلك دلوقتي لحد من زمايلي، وهيرد عليك هنا.',
  queue: 'هحوّلك دلوقتي لزمايلي، وأول حد يفضى منهم هيرد عليك هنا.',
  closed: 'هحوّلك لزمايلي. إحنا برّه مواعيد العمل دلوقتي، وهيردوا عليك هنا أول ما نفتح.',
  checkTotal: 'من فضلك راجع الإجمالي في الصفحة قبل ما تدفع. لو لقيته مختلف، قوللي هنا وما تدفعش دلوقتي.',
  compare: 'تحب أبعتلك صورة تقارن بينهم؟',
  helper: '{helper} هيساعدك في الموضوع ده.',
  paid: 'شكرًا إنك بلّغتني. ما أقدرش أشوف المدفوعات بنفسي، فحد من زمايلي هيتأكد منها.',
  again: 'حد من زمايلي هيكتبلك هنا {time}.',
  when: 'إيه اليوم والوقت المناسبين ليك؟',
  where: 'حضرتك في أنهي مدينة أو بلد؟ عشان أحدد الوقت الصح عندك.',
  noSuchTime: 'الساعة بتتغير في اليوم ده، فمش هقدر أأكد الوقت ده. إيه وقت تاني يناسبك؟',
  passed: 'الوقت ده عدّى خلاص. إيه اليوم والوقت المناسبين ليك؟',
  quiet: 'بنكتب من الساعة {from} لحد الساعة {to} بتوقيتك. إيه الوقت اللي يناسبك بينهم؟',
  propose: 'هنكتبلك هنا {time}. كده مظبوط؟',
  agreed: 'اتفقنا. هنكتبلك هنا {time}.',
  keeps: 'أهلًا {name}، بنكتبلك في الوقت اللي اتفقنا عليه. نكمّل هنا؟',
  keepsAbout: 'أهلًا {name}، بنكتبلك بخصوص {about} في الوقت اللي اتفقنا عليه. نكمّل هنا؟',
};

const gulf: Words = {
  person: 'بحوّلك الحين لأحد الزملاء، وبيرد عليك هنا.',
  queue: 'بحوّلك الحين للزملاء، وأول واحد يفضى منهم بيرد عليك هنا.',
  closed: 'بحوّلك للزملاء. إحنا خارج أوقات الدوام الحين، وبيردون عليك هنا أول ما نفتح.',
  checkTotal: 'لو سمحت راجع الإجمالي في الصفحة قبل ما تدفع. إذا كان مختلف، خبّرني هنا ولا تدفع الحين.',
  compare: 'تبي أرسل لك صورة تقارن بينهم؟',
  helper: '{helper} بيساعدك في هالموضوع.',
  paid: 'مشكور إنك خبّرتني. ما أقدر أشوف المدفوعات بنفسي، فواحد من الزملاء بيتأكد منها.',
  again: 'واحد من الزملاء بيكتب لك هنا {time}.',
  when: 'أي يوم وأي وقت يناسبك؟',
  where: 'في أي مدينة أو دولة إنت؟ عشان أحدد الوقت الصحيح عندك.',
  noSuchTime: 'الساعة تتغير في هاليوم، فما أقدر أأكد هالوقت. أي وقت ثاني يناسبك؟',
  passed: 'هالوقت فات. أي يوم وأي وقت يناسبك؟',
  quiet: 'نكتب لك من الساعة {from} إلى الساعة {to} بتوقيتك. أي وقت بينهم يناسبك؟',
  propose: 'بنكتب لك هنا {time}. صحيح كذا؟',
  agreed: 'اتفقنا. بنكتب لك هنا {time}.',
  keeps: 'هلا {name}، نكتب لك في الوقت اللي اتفقنا عليه. نكمّل هنا؟',
  keepsAbout: 'هلا {name}، نكتب لك بخصوص {about} في الوقت اللي اتفقنا عليه. نكمّل هنا؟',
};

const levantine: Words = {
  person: 'رح حوّلك هلأ لحدا من الزملاء، ورح يرد عليك هون.',
  queue: 'رح حوّلك هلأ للزملاء، وأول واحد بيفضى منهم رح يرد عليك هون.',
  closed: 'رح حوّلك للزملاء. نحنا برّا أوقات الدوام هلأ، ورح يردوا عليك هون أول ما نفتح.',
  checkTotal: 'إذا بتريد راجع المجموع بالصفحة قبل ما تدفع. إذا كان مختلف، خبّرني هون وما تدفع هلأ.',
  compare: 'بتحب ابعتلك صورة بتقارن بيناتهم؟',
  helper: '{helper} رح يساعدك بهالموضوع.',
  paid: 'شكرًا إنك خبّرتني. ما فيني شوف المدفوعات بنفسي، فحدا من الزملاء رح يتأكد منها.',
  again: 'حدا من الزملاء رح يكتبلك هون {time}.',
  when: 'أي يوم وأي وقت بيناسبك؟',
  where: 'بأي مدينة أو بلد إنت؟ لحتى حدد الوقت الصح عندك.',
  noSuchTime: 'الساعة بتتغير بهاليوم، فما فيني أكّد هالوقت. أي وقت تاني بيناسبك؟',
  passed: 'هالوقت مرق. أي يوم وأي وقت بيناسبك؟',
  quiet: 'منكتبلك من الساعة {from} للساعة {to} بتوقيتك. أي وقت بيناتهم بيناسبك؟',
  propose: 'رح نكتبلك هون {time}. هيك صح؟',
  agreed: 'اتفقنا. رح نكتبلك هون {time}.',
  keeps: 'أهلا {name}، عم نكتبلك بالوقت يلي اتفقنا عليه. منكمّل هون؟',
  keepsAbout: 'أهلا {name}، عم نكتبلك بخصوص {about} بالوقت يلي اتفقنا عليه. منكمّل هون؟',
};

// Everyday Arabic differs from country to country in the Maghreb, so the agent keeps to what all of them read.
const arabic: Record<Dialect, Words> = { standard, egyptian, gulf, levantine, maghrebi: standard };

/** What the app itself writes to customers around the agent's words, as the profile speaks. The model never writes any of it. */
export const wordsFor = (language: Language, dialect: Dialect) =>
  language === 'ar' ? arabic[dialect] : english;
