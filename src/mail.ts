import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTransport, type Transporter } from 'nodemailer';
import { isProduction, mailUrl, sendsMail } from './config.ts';
import { PermanentFailure } from './jobs.ts';
import type { Trouble as BusinessTrouble } from './operators.ts';
import { neutralLook, neutralNames, type PlatformLook } from './platform-names.ts';
import type { LeaveLinks } from './unsubscribe.ts';
import type { Trouble } from './watch.ts';

type Copy = { subject: string; en: string; ar: string };
const copy = {
  'verify-email': () => ({
    subject: 'Confirm your email · تأكيد البريد الإلكتروني',
    en: 'Open this link to confirm your email address and finish creating your account:',
    ar: 'افتح هذا الرابط لتأكيد بريدك الإلكتروني وإكمال إنشاء حسابك:',
  }),
  'reset-password': () => ({
    subject: 'Choose a new password · اختيار كلمة مرور جديدة',
    en: 'Open this link to choose a new password. If you did not ask for it, ignore this email:',
    ar: 'افتح هذا الرابط لاختيار كلمة مرور جديدة. إذا لم تطلب ذلك فتجاهل هذه الرسالة:',
  }),
  invitation: (business: string) => ({
    subject: `Join ${business} · الانضمام إلى ${business}`,
    en: `${business} invited you to their customer inbox. The link works for 48 hours. Open it and sign in with this email address:`,
    ar: `دعاك فريق ${business} إلى صندوق رسائل العملاء. الرابط صالح لمدة 48 ساعة. افتحه وسجّل الدخول بهذا البريد الإلكتروني:`,
  }),
  'business-ready': (business: string) => ({
    subject: `${business} is ready for you · ${business} جاهز لك`,
    en: `The space for ${business} is ready and you are its admin. The link works for 14 days. Open it and create an account, or sign in, with this email address:`,
    ar: `أصبحت مساحة ${business} جاهزة وأنت مديرها. الرابط صالح لمدة 14 يومًا. افتحه وأنشئ حسابًا أو سجّل الدخول بهذا البريد الإلكتروني:`,
  }),
  'business-suspended': (business: string) => ({
    subject: `${business} is on hold · تم إيقاف ${business} مؤقتًا`,
    en: `We put ${business} on hold. New messages from customers are still stored, and nothing is sent until it is open again. No record was deleted. Read the reason here:`,
    ar: `أوقفنا ${business} مؤقتًا. ما زلنا نحفظ الرسائل الجديدة من العملاء، ولا يُرسل شيء حتى يعود العمل. لم يُحذف أي سجل. اقرأ السبب من هنا:`,
  }),
  'business-restored': (business: string) => ({
    subject: `${business} is open again · عاد ${business} إلى العمل`,
    en: `${business} works again. Read what customers wrote meanwhile. Replies that were still waiting to leave were not sent, and each one says so in its chat:`,
    ar: `عاد ${business} إلى العمل. اقرأ ما كتبه العملاء خلال التوقف. الردود التي كانت تنتظر الخروج لم تُرسل، ويظهر ذلك عند كل رد في محادثته:`,
  }),
  'plan-ending': (business: string) => ({
    subject: `The plan of ${business} ends soon · تنتهي خطة ${business} قريبًا`,
    en: `The agreed plan of ${business} ends soon. After that, automatic follow-ups and AI stop. Your messages and records stay, and your team can still reply. See the date here, and write to us to renew:`,
    ar: `تنتهي الخطة المتفق عليها لـ ${business} قريبًا. بعدها تتوقف المتابعة التلقائية والذكاء الاصطناعي. تبقى الرسائل والسجلات، ويستطيع فريقك الرد. اطّلع على التاريخ من هنا، وراسلنا للتجديد:`,
  }),
  'plan-over': (business: string) => ({
    subject: `The plan of ${business} has ended · انتهت خطة ${business}`,
    en: `The agreed plan of ${business} has ended. Everything keeps working for 7 more days. After that, automatic follow-ups and AI stop until the plan is renewed. See the details here, and write to us to renew:`,
    ar: `انتهت الخطة المتفق عليها لـ ${business}. تستمر كل الخدمات 7 أيام أخرى. بعدها تتوقف المتابعة التلقائية والذكاء الاصطناعي حتى تتجدد الخطة. اطّلع على التفاصيل من هنا، وراسلنا للتجديد:`,
  }),
  'client-plan': (business: string) => ({
    subject: `The plan of ${business} needs a renewal · خطة ${business} تحتاج إلى تجديد`,
    en: `The plan that you agreed with ${business} is ending or has ended. See the date, and renew or end it here:`,
    ar: `الخطة التي اتفقت عليها مع ${business} قاربت على الانتهاء أو انتهت. اطّلع على التاريخ، ثم جدّدها أو أنهِها من هنا:`,
  }),
  'authenticator-removed': () => ({
    subject: 'Your authenticator was removed · تمت إزالة تطبيق المصادقة',
    en: 'The authenticator on your account was removed and your other sessions were signed out. Sign in to set up a new one. If you did not expect this, choose a new password now:',
    ar: 'أزيل تطبيق المصادقة من حسابك وانتهت جلساتك الأخرى. سجّل الدخول لإعداد تطبيق جديد. إذا لم تكن تتوقع ذلك فاختر كلمة مرور جديدة الآن:',
  }),
  'authenticator-reset': () => ({
    subject: 'Did you lose your authenticator? · هل فقدت تطبيق المصادقة؟',
    en: 'Someone told us you lost your authenticator. We will remove it from your account in 24 hours. If you still have it, open this link and keep it:',
    ar: 'أبلغنا شخص بأنك فقدت تطبيق المصادقة. سنزيله من حسابك بعد 24 ساعة. إذا كان لا يزال معك فافتح هذا الرابط للاحتفاظ به:',
  }),
  'support-request': (business: string) => ({
    subject: `Support asks to look at ${business} · طلب دعم للاطلاع على ${business}`,
    en: `Our support team asks for permission to look at ${business}. Nobody gets in until you approve. See the reason and decide here:`,
    ar: `يطلب فريق الدعم الإذن بالاطلاع على ${business}. لن يدخل أحد قبل موافقتك. اطلع على السبب وقرر من هنا:`,
  }),
  'payment-late': (business: string) => ({
    subject: `A payment for ${business} failed · تعذّر سداد اشتراك ${business}`,
    en: `The last payment for ${business} did not go through. Everything keeps working for 7 days while we try again. Update the card here:`,
    ar: `لم تنجح آخر دفعة لاشتراك ${business}. تستمر كل الخدمات 7 أيام ونعيد المحاولة خلالها. حدّث البطاقة من هنا:`,
  }),
  'trial-ending': (business: string) => ({
    subject: `The trial for ${business} ends soon · تنتهي تجربة ${business} قريبًا`,
    en: `The trial for ${business} ends within 3 days. After that, automatic follow-ups and AI stop until you choose a plan. Your messages and records stay, and your team can still reply. Choose a plan here:`,
    ar: `تنتهي الفترة التجريبية لـ ${business} خلال 3 أيام. بعدها تتوقف المتابعة التلقائية والذكاء الاصطناعي حتى تختار خطة. تبقى الرسائل والسجلات، ويستطيع فريقك الرد. اختر خطة من هنا:`,
  }),
  'messages-near': (business: string) => ({
    subject: `${business} has used 80% of its messages · استهلك ${business} 80% من الرسائل`,
    en: `${business} has sent 80% of the messages in this period's plan. At 100%, automatic messages pause and your team can still reply. See what is left here:`,
    ar: `أرسل ${business} 80% من رسائل الخطة لهذه الفترة. عند 100% تتوقف الرسائل التلقائية ويستطيع فريقك الرد. اطّلع على المتبقي من هنا:`,
  }),
  'messages-full': (business: string) => ({
    subject: `${business} has used all its messages · استهلك ${business} كل الرسائل`,
    en: `${business} has sent every message in this period's plan. Unless you agreed to pay for more, automatic messages are paused. Your team can still reply. See your choices here:`,
    ar: `أرسل ${business} كل رسائل الخطة لهذه الفترة. ما لم توافق على رسائل إضافية مدفوعة، توقفت الرسائل التلقائية. يستطيع فريقك الرد. اطّلع على الخيارات من هنا:`,
  }),
  'ai-near': (business: string) => ({
    subject: `${business} has used 80% of its AI requests · استهلك ${business} 80% من طلبات الذكاء الاصطناعي`,
    en: `${business} has used 80% of the AI requests in this period's plan. At 100%, drafts, transcripts and reply checks pause. See what is left here:`,
    ar: `استهلك ${business} 80% من طلبات الذكاء الاصطناعي لهذه الفترة. عند 100% تتوقف المسودات والتفريغ الصوتي وفحص الردود. اطّلع على المتبقي من هنا:`,
  }),
  'ai-full': (business: string) => ({
    subject: `${business} has used all its AI requests · استهلك ${business} كل طلبات الذكاء الاصطناعي`,
    en: `${business} has used every AI request in this period's plan. Unless you agreed to pay for more, drafts, transcripts and reply checks are paused. See your choices here:`,
    ar: `استهلك ${business} كل طلبات الذكاء الاصطناعي لهذه الفترة. ما لم توافق على طلبات إضافية مدفوعة، توقفت المسودات والتفريغ الصوتي وفحص الردود. اطّلع على الخيارات من هنا:`,
  }),
  'spending-near': (business: string) => ({
    subject: `${business} is close to its WhatsApp limit · اقترب ${business} من حد إنفاق واتساب`,
    en: `This month's WhatsApp messages for ${business} have passed the share of your limit that you asked to hear about. At the limit, paid follow-ups wait and replies to customers go on. See the costs here:`,
    ar: `تجاوزت تكلفة رسائل واتساب هذا الشهر لـ ${business} النسبة التي طلبت تنبيهك عندها. عند بلوغ الحد تنتظر رسائل المتابعة المدفوعة ويستمر الرد على العملاء. اطّلع على التكاليف من هنا:`,
  }),
  'spending-full': (business: string) => ({
    subject: `${business} has reached its WhatsApp limit · بلغ ${business} حد إنفاق واتساب`,
    en: `${business} has no room left under this month's WhatsApp limit. Paid follow-ups wait until you raise the limit or a new month starts, and each one becomes a task after three days of waiting. Broadcasts and surveys are dropped. Replies to customers go on. Decide here:`,
    ar: `لم يعد هناك متسع ضمن حد إنفاق واتساب هذا الشهر لـ ${business}. تنتظر رسائل المتابعة المدفوعة حتى ترفع الحد أو يبدأ شهر جديد، وتصبح كل رسالة مهمة لفريقك بعد ثلاثة أيام من الانتظار. أما الرسائل الجماعية والاستبيانات فتُلغى. يستمر الرد على العملاء. اتخذ قرارك من هنا:`,
  }),
  'invoice-compare': (business: string) => ({
    subject: `Compare last month's WhatsApp invoice for ${business} · قارن فاتورة واتساب للشهر الماضي لـ ${business}`,
    en: `Last month is over for ${business}. Enter or upload the invoice from your WhatsApp provider, and compare it line by line with the messages counted here:`,
    ar: `انتهى الشهر الماضي لـ ${business}. أدخل فاتورة مزود واتساب أو ارفعها، ثم قارنها بندًا بندًا بالرسائل المحسوبة هنا:`,
  }),
  'channel-removed': (business: string) => ({
    subject: `Meta ended a connection for ${business} · أنهت ميتا اتصالًا لدى ${business}`,
    en: `Meta told us that we may no longer use one of the channels of ${business}. We disconnected it, so new messages no longer arrive here. Your earlier messages and customers stay. See which channel it was and connect it again here:`,
    ar: `أبلغتنا ميتا بأنه لم يعد يحق لنا استخدام إحدى قنوات ${business}. فصلنا القناة، ولن تصل رسائلها الجديدة إلى هنا. تبقى رسائلك السابقة وعملاؤك. اعرف القناة وأعد ربطها من هنا:`,
  }),
  'webhook-stopped': (business: string) => ({
    subject: `Updates from ${business} to your program stopped · توقفت التحديثات من ${business} إلى برنامجك`,
    en: `One of the addresses that receives updates from ${business} did not answer 10 times in a row, so we stopped sending to it. Check your program, then turn the address on again here:`,
    ar: `أحد العناوين التي تستقبل تحديثات ${business} لم يستجب 10 مرات متتالية، فأوقفنا الإرسال إليه. افحص برنامجك ثم شغّل العنوان من جديد من هنا:`,
  }),
  'platform-alert': () => ({
    subject: 'Connected programs need a look · البرامج المتصلة تحتاج إلى نظرة',
    en: 'Something unusual happened with a connected program or with the work it started. The service console says what, and can stop all changes by programs at once:',
    ar: 'حدث أمر غير معتاد مع برنامج متصل أو مع العمل الذي بدأه. تعرض لوحة الخدمة التفاصيل، ومنها يمكن إيقاف كل تغييرات البرامج فورًا:',
  }),
  'owner-approved': () => ({
    subject: 'You can create your business · يمكنك إنشاء نشاطك',
    en: 'Your request to start a business was approved. Within 14 days, create an account with this email address here:',
    ar: 'تمت الموافقة على طلبك لبدء نشاط تجاري. أنشئ حسابًا بهذا البريد الإلكتروني خلال 14 يومًا من هنا:',
  }),
} satisfies Record<string, (business: string) => Copy>;
export type MailPurpose = keyof typeof copy;

let transport: Transporter | undefined;
function smtp() {
  const url = mailUrl(process.env.CRM_SMTP_URL ?? '');
  return (transport ??= createTransport({
    url: url.href,
    requireTLS: url.protocol === 'smtp:' && url.hostname !== '127.0.0.1',
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  }));
}

const oneLine = (text: string) => text.replace(/[\p{C}\s]+/gu, ' ').trim();

/** Only the display name changes, because the mail domain is authorised for one address. */
function senderOf(configured: string, name: string) {
  const [, own = '', address = configured] = configured.match(/^(.*?)\s*<([^>]+)>$/) ?? [];
  return { name: name || own.replaceAll('"', '') || neutralNames.en, address };
}

export type DigestLine = {
  name: 'waiting' | 'overdue' | 'today' | 'reviews' | 'payments' | 'sales';
  count: number;
  amount?: string;
};
const digestLines: Record<DigestLine['name'], [en: string, ar: string]> = {
  waiting: ['Customers waiting for a reply', 'عملاء ينتظرون ردًا'],
  overdue: ['Follow-ups past their time', 'متابعات فات موعدها'],
  today: ['Follow-ups due today', 'متابعات اليوم'],
  reviews: ['Replies to check', 'ردود بانتظار المراجعة'],
  payments: ['Payments to confirm', 'دفعات بانتظار التأكيد'],
  sales: ['Paid yesterday', 'المدفوع أمس'],
};

/** Loaded on use, because the keeper sends its own mail and has no way into the database. */
const lookNow = async () => (await import('./platform-look.ts')).platformLook();

export async function sendDigest(
  to: string,
  url: string,
  business: string,
  lines: DigestLine[],
  leave: LeaveLinks,
) {
  const list = (language: 0 | 1) =>
    lines
      .map(
        ({ name, count, amount }) =>
          `${digestLines[name][language]}: ${count}${amount ? ` (${amount})` : ''}`,
      )
      .join('\n');
  const name = oneLine(business);
  return deliver(
    'digest',
    to,
    url,
    {
      subject: `${name} today · ${name} اليوم`,
      en: `${list(0)}\n\nOpen today’s work:`,
      ar: `${list(1)}\n\nافتح عمل اليوم:`,
    },
    '',
    await lookNow(),
    leave,
  );
}

/** What each one means, then what to do first. */
export const troubleWords: Record<Trouble, { en: [string, string]; ar: [string, string] }> = {
  app: {
    en: ['The app does not answer.', 'See which container stopped, then read the log of the app.'],
    ar: ['التطبيق لا يستجيب.', 'اعرف أي حاوية توقفت، ثم اقرأ سجل التطبيق.'],
  },
  worker: {
    en: [
      'The worker stopped. Replies and reminders wait until it runs again.',
      'Read the log of the worker and start it again. Nothing is lost.',
    ],
    ar: [
      'توقف منفّذ المهام. تنتظر الردود والتذكيرات حتى يعمل من جديد.',
      'اقرأ سجل منفّذ المهام ثم شغّله من جديد. لم يضع شيء.',
    ],
  },
  queue: {
    en: [
      'Work has waited more than 15 minutes.',
      'Look at the stopped and late jobs in the service console.',
    ],
    ar: ['تأخرت بعض المهام أكثر من 15 دقيقة.', 'راجع المهام المتوقفة والمتأخرة في لوحة الخدمة.'],
  },
  backup: {
    en: ['The last good backup is more than 26 hours old.', 'Read the log of the keeper.'],
    ar: ['مضى على آخر نسخة احتياطية سليمة أكثر من 26 ساعة.', 'اقرأ سجل خدمة النسخ.'],
  },
  'backup-failed': {
    en: [
      'The last backup failed. The keeper tries again every hour.',
      'Read the log of the keeper, which says why.',
    ],
    ar: ['فشلت آخر نسخة احتياطية. تتكرر المحاولة كل ساعة.', 'اقرأ سجل خدمة النسخ، ففيه السبب.'],
  },
  'backup-local': {
    en: [
      'Backups stay on this server only. Losing the server would lose them too.',
      'Set an outside place for them in CRM_BACKUP_REMOTE.',
    ],
    ar: [
      'النسخ الاحتياطية على هذا الخادم فقط، وفقدانه يعني فقدانها.',
      'حدد مكانًا خارجيًا لها في CRM_BACKUP_REMOTE.',
    ],
  },
  'backup-missing': {
    en: [
      'The newest copy is not whole in the place where it was put.',
      'Check the storage account, then make a new backup.',
    ],
    ar: ['أحدث نسخة ليست كاملة في المكان الذي حُفظت فيه.', 'راجع حساب التخزين ثم أنشئ نسخة جديدة.'],
  },
  'restore-failed': {
    en: [
      'The weekly test restore failed, or brought back other numbers than the backup listed.',
      'Do not rely on the newest backup. Read the log of the keeper and make a new one.',
    ],
    ar: [
      'فشلت تجربة الاستعادة الأسبوعية، أو أعادت أعدادًا تخالف قائمة النسخة.',
      'لا تعتمد على أحدث نسخة. اقرأ سجل خدمة النسخ وأنشئ نسخة جديدة.',
    ],
  },
  'recovery-log': {
    en: [
      'Point-in-time recovery has stopped: the change log or its base copy is not being written.',
      'Read the logs of db, chat-db, pitr and chat-pitr, and check the free disk space.',
    ],
    ar: [
      'توقف الاسترجاع إلى لحظة محددة: لا يُكتب سجل التغييرات أو نسخته الأساسية.',
      'اقرأ سجلات db وchat-db وpitr وchat-pitr، وتحقق من المساحة الخالية.',
    ],
  },
  chat: {
    en: [
      'The message server does not answer.',
      'Read the logs of chat and chat-jobs. Replies wait and go out later.',
    ],
    ar: ['خادم الرسائل لا يستجيب.', 'اقرأ سجلي chat وchat-jobs. تنتظر الردود وتخرج لاحقًا.'],
  },
  disk: {
    en: ['The disk is almost full.', 'Remove old images of the app first.'],
    ar: ['مساحة القرص أوشكت على النفاد.', 'احذف صور التطبيق القديمة أولًا.'],
  },
  public: {
    en: [
      'The public address does not open, although the app may be running.',
      'Check the proxy, the certificate and DNS, in that order.',
    ],
    ar: ['العنوان العام لا يفتح، وقد يكون التطبيق نفسه يعمل.', 'راجع الوكيل العكسي ثم الشهادة ثم DNS.'],
  },
};

const troubleNames: Record<Trouble, [en: string, ar: string]> = {
  app: ['the app', 'التطبيق'],
  worker: ['the worker', 'منفّذ المهام'],
  queue: ['waiting work', 'المهام المتأخرة'],
  backup: ['the age of the backup', 'عمر النسخة الاحتياطية'],
  'backup-failed': ['the nightly backup', 'النسخ الاحتياطي الليلي'],
  'backup-local': ['the outside place for backups', 'المكان الخارجي للنسخ'],
  'backup-missing': ['the newest copy', 'أحدث نسخة'],
  'restore-failed': ['the weekly test restore', 'تجربة الاستعادة الأسبوعية'],
  'recovery-log': ['point-in-time recovery', 'الاسترجاع إلى لحظة محددة'],
  chat: ['the message server', 'خادم الرسائل'],
  disk: ['disk space', 'مساحة القرص'],
  public: ['the public address', 'العنوان العام'],
};

/** For the person who runs the service. It is sent by the keeper, which still runs when the worker does not. */
export function sendTrouble(
  to: string,
  url: string,
  { problems, ended, who = to }: { problems: Trouble[]; ended: Trouble[]; who?: string },
) {
  const letter = (language: 'en' | 'ar', well: string, first: string, holds: string, open: string) => {
    const comma = language === 'en' ? ', ' : '، ';
    const over = ended.map((one) => troubleNames[one][language === 'en' ? 0 : 1]).join(comma);
    return [
      problems
        .map((one) => `• ${troubleWords[one][language][0]} ${first} ${troubleWords[one][language][1]}`)
        .join('\n'),
      over && `${well} ${over}.`,
      problems.length > 0 && `${holds} ${oneLine(who)}.`,
      open,
    ]
      .filter(Boolean)
      .join('\n\n');
  };
  return deliver(
    'service-trouble',
    to,
    url,
    {
      subject: problems.length
        ? 'The service needs you · الخدمة تحتاج إليك'
        : 'The service is well again · عادت الخدمة إلى عملها',
      en: letter('en', 'Working again:', 'First:', 'This is with', 'Open the service console:'),
      ar: letter('ar', 'عاد إلى العمل:', 'ابدأ هنا:', 'المسؤول عن ذلك:', 'افتح لوحة الخدمة:'),
    },
    '',
    neutralLook,
  );
}

/** The same for one business, in words for its own people. */
const businessTrouble: Record<BusinessTrouble, { en: [string, string]; ar: [string, string] }> = {
  channel: {
    en: ['A channel lost its connection', 'New messages may not arrive until it is connected again.'],
    ar: ['انقطع اتصال إحدى القنوات', 'قد لا تصل الرسائل الجديدة حتى تعيد توصيلها.'],
  },
  website: {
    en: ['The website has not answered for a day', 'Orders and prices here may be out of date.'],
    ar: ['لم يستجب الموقع منذ يوم', 'قد تكون الطلبات والأسعار هنا قديمة.'],
  },
  updates: {
    en: ['Updates to your own program stopped', 'Check that program, then turn its address on again.'],
    ar: ['توقفت التحديثات إلى برنامجك', 'افحص البرنامج ثم شغّل عنوانه من جديد.'],
  },
  sending: {
    en: [
      'Several replies did not send in the last hour',
      'Look for messages marked as not sent and send them again.',
    ],
    ar: ['لم تُرسل عدة ردود خلال الساعة الأخيرة', 'ابحث عن الرسائل التي لم تُرسل وأرسلها من جديد.'],
  },
  ai: {
    en: ['The AI service keeps failing', 'Check its key and its balance.'],
    ar: ['خدمة الذكاء الاصطناعي تخفق باستمرار', 'راجع مفتاحها ورصيدها.'],
  },
  late: {
    en: [
      'Many follow-ups are more than a day late',
      'Share them out, or change the ones that no longer matter.',
    ],
    ar: ['متابعات كثيرة تأخرت أكثر من يوم', 'وزّعها على الفريق، أو عدّل ما لم يعد مهمًا منها.'],
  },
  work: {
    en: ['Background work is late', 'Replies and reminders may leave late. We are looking into it.'],
    ar: ['الأعمال الخلفية متأخرة', 'قد تتأخر الردود والتذكيرات. نعمل على حل ذلك.'],
  },
  notices: {
    en: [
      'Messages arrive late',
      'They are fetched about once a minute, so none is lost. We are looking into it.',
    ],
    ar: ['الرسائل تصل متأخرة', 'نجلبها كل دقيقة تقريبًا، فلا يضيع شيء منها. نعمل على حل ذلك.'],
  },
};

/** To the person in the business who takes its alerts. */
export async function sendBusinessTrouble(
  to: string,
  url: string,
  { business, code, over }: { business: string; code: BusinessTrouble; over: boolean },
) {
  const name = oneLine(business);
  const { en, ar } = businessTrouble[code];
  const [left, leftAr] =
    code === 'sending'
      ? [
          'Replies marked as not sent still wait for you to send them again.',
          'الردود التي لم تُرسل ما زالت تنتظر أن تعيد إرسالها.',
        ]
      : ['You do not need to do anything.', 'لا تحتاج إلى فعل شيء.'];
  // These two are for whoever runs the service to repair.
  const ours = code === 'work' || code === 'notices';
  const [yours, yoursAr] = ours
    ? ['You do not need to do anything.', 'لا تحتاج إلى فعل شيء.']
    : [
        `This is with you, because you take the alerts for ${name}.`,
        `هذا التنبيه عندك لأنك تستلم تنبيهات ${name}.`,
      ];
  return deliver(
    over ? 'attention-over' : 'needs-attention',
    to,
    url,
    over
      ? {
          subject: `Over at ${name}: ${en[0]} · انتهت المشكلة في ${name}: ${ar[0]}`,
          en: `This is over at ${name}: ${en[0]}.\n\n${left} Open Today:`,
          ar: `انتهت هذه المشكلة في ${name}: ${ar[0]}.\n\n${leftAr} افتح صفحة اليوم:`,
        }
      : {
          subject: `${name}: ${en[0]} · ${name}: ${ar[0]}`,
          en: `${en[0]}. ${en[1]}\n\n${yours} We write once more when it is over. Open Today:`,
          ar: `${ar[0]}. ${ar[1]}\n\n${yoursAr} سنكتب إليك مرة أخرى عندما تنتهي المشكلة. افتح صفحة اليوم:`,
        },
    '',
    await lookNow(),
  );
}

/** To whoever runs the service. One fault that reached many businesses makes one letter that names them. */
export async function sendClientTrouble(
  to: string,
  url: string,
  { businesses, code, over }: { businesses: string[]; code: BusinessTrouble; over: boolean },
) {
  const names = businesses.map(oneLine);
  const [first] = names;
  const more = names.length - 1;
  const { en, ar } = businessTrouble[code];
  const list = more ? `\n\n${names.map((name) => `• ${name}`).join('\n')}` : '';
  const [enWho, arWho] = more ? [`${first} and ${more} more`, `${first} و${more} غيره`] : [first, first];
  return deliver(
    over ? 'client-trouble-over' : 'client-trouble',
    to,
    url,
    over
      ? {
          subject: `${enWho} back to normal: ${en[0]} · ${arWho}: انتهت المشكلة`,
          en: `This is over at ${enWho}: ${en[0]}.${list}\n\nOpen the service console:`,
          ar: `انتهت هذه المشكلة لدى ${arWho}: ${ar[0]}.${list}\n\nافتح لوحة الخدمة:`,
        }
      : {
          subject: `${enWho} ${more ? 'need' : 'needs'} a look: ${en[0]} · ${arWho}: ${ar[0]}`,
          en: `${en[0]} at ${enWho}. The service console says what to do.${list}\n\nWe write once more when it is over. Open the console:`,
          ar: `${ar[0]} لدى ${arWho}. تجد ما عليك فعله في لوحة الخدمة.${list}\n\nسنكتب إليك مرة أخرى عندما تنتهي المشكلة. افتح اللوحة:`,
        },
    '',
    await lookNow(),
  );
}

/** Answers whether the message left this app. Without a mail account nothing leaves. */
export const sendMail = async (
  purpose: MailPurpose,
  to: string,
  url: string,
  business = '',
  sender = business,
) => sendsMail() && deliver(purpose, to, url, copy[purpose](oneLine(business)), sender, await lookNow());

async function deliver(
  purpose: string,
  to: string,
  url: string,
  { subject, en, ar }: Copy,
  sender: string,
  look: PlatformLook,
  leave?: LeaveLinks,
) {
  if (!sendsMail()) return false;
  const { names, named, support } = look;
  // Whoever gets the mail of a business they know can also see which service sent it, and whom to ask.
  const signed = [
    named && `${names.en} · ${names.ar}`,
    support && `Questions: ${support} · للاستفسار: ${support}`,
  ].filter(Boolean);
  const foot = signed.length ? `\n\n${signed.join('\n')}` : '';
  const last = `${foot}${leave ? `\n\nStop this email · إيقاف هذه الرسالة\n${leave.page}` : ''}\n`;
  // Gmail and others show their own unsubscribe button for these two (RFC 8058).
  const headers = leave && {
    'List-Unsubscribe': `<${leave.click}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
  const from = senderOf(process.env.CRM_MAIL_FROM ?? '', oneLine(sender) || (named ? names.en : ''));
  if (isProduction()) {
    try {
      await smtp().sendMail({
        from,
        to,
        replyTo: support ?? undefined,
        subject,
        headers,
        text: `${en}\n${url}\n\n${ar}\n${url}${last}`,
      });
    } catch (error) {
      const { responseCode } = error as { responseCode?: number };
      if (responseCode && responseCode >= 550 && responseCode < 554)
        throw new PermanentFailure('The mail server refused this address');
      throw new Error('The mail server did not accept the message', {
        cause: error,
      });
    }
    return true;
  }
  const directory = process.env.CRM_LOCAL_AUTH_MAIL_DIR!;
  if (!to.toLowerCase().endsWith('.test')) return false;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(
    join(directory, `${crypto.randomUUID()}.json`),
    JSON.stringify({
      ...{ purpose, to, url, subject, sender: from.name, replyTo: support ?? undefined, headers },
      text: `${en}${last}`.trimEnd(),
    }),
    { flag: 'wx', mode: 0o600 },
  );
  return true;
}
