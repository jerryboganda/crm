import type { Language } from '../outreach-text.ts';

/** What the app itself writes to customers around the agent's words. The model never writes any of this. */
export const agentWords: Record<
  Language,
  Record<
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
    | 'keepsAbout',
    string
  >
> = {
  en: {
    person: 'I am passing you to a colleague, who will answer you here.',
    queue: 'I am passing you to my colleagues. The first one who is free will answer you here.',
    closed:
      'I am passing you to my colleagues. We are closed now, so they will answer you here once we open.',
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
  },
  ar: {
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
  },
};
