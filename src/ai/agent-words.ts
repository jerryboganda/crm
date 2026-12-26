import type { Language } from '../outreach-text.ts';

/** What the app itself writes to customers around the agent's words. The model never writes any of this. */
export const agentWords: Record<
  Language,
  Record<'person' | 'queue' | 'closed' | 'checkTotal' | 'compare' | 'helper' | 'paid' | 'again', string>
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
  },
};
