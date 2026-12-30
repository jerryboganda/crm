import type { Both, PagesDetails } from '../src/pages-fields';
import { neutralNames } from '../src/platform-names';

export type LegalKind = 'privacy' | 'terms' | 'deletion';
/** A paragraph, a list, or a line that opens another page. */
export type LegalBody = string | string[] | { to: string; text: string };
export type LegalPart = { title: string; body: LegalBody[] };

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
/** What a lawyer added comes last, one paragraph for each line it was written in. */
const added = (title: string, text: string): LegalPart[] => (text ? [{ title, body: lines(text) }] : []);

type Facts = Omit<PagesDetails, 'backupDays'> & { backupDays: string; service: Both };

const en = {
  privacy: (f: Facts): LegalPart[] => [
    {
      title: 'Who is responsible',
      body: [
        `${f.company.en} runs ${f.service.en}, a service that businesses use to answer their customers and sell in chats.`,
        `Address: ${f.address.en}. Privacy questions: ${f.email}`,
        ...(f.officer ? [`Data protection contact: ${f.officer}`] : []),
        'Each business decides what it does with the data of its own customers. We process that data for the business. We decide ourselves about the accounts of its staff, and about its plan and invoices.',
        `The law of ${f.law.en} applies.`,
      ],
    },
    {
      title: 'What we hold, and why',
      body: [
        [
          'Customers of a business: name, phone number, email address, country, language, interests, labels, delivery address and other details the business adds. Also messages, files, voice notes, notes staff write about the customer, the advert or link that brought them, offers, orders, payments, refunds and the choice to receive offers or not. The business needs these to answer, sell and deliver.',
          'Staff of a business: name, email address, a scrambled form of the password, the sign-in code secret, open sessions with their IP address and browser, a record of who did what, and sales targets and commission where the business uses them. They are needed to sign in safely, to answer for changes and to run the sales team.',
          'People who connect an account at Meta: the number of that account, the number Meta uses for the person in our app, and the access key Meta gives us. We need them to receive and send the messages of the business.',
          'The business itself: its name, plan, invoices and what its WhatsApp messages cost.',
        ],
        'Card numbers never reach this service.',
      ],
    },
    {
      title: 'Data we get from Meta',
      body: [
        'When a business connects WhatsApp, Instagram or Messenger, Meta sends us the names, numbers, messages and files of the people who write to that business, and the advert, link or story they answered. We use them so that the business can read and answer those chats and handle the orders in them.',
        'When a business connects a Facebook Page, Meta also sends us the comments under its posts and adverts and those of the linked Instagram account, with the name of the person who wrote them. We use them so that the business can answer, hide or delete them. The business can erase what one person wrote.',
        'We do not sell this data, and we do not use it for our own advertising.',
      ],
    },
    {
      title: 'Who receives data',
      body: [
        [
          `${f.backupDays ? 'Our server and its encrypted backups. They are' : 'Our server. It is'} in: ${f.hosting.en}.`,
          'Meta, Telegram or the mail server of the business. Each gets the messages and files of its own channel, once the business connects it.',
          'Meta, when a business chooses to report its sales there. It gets the time and the amount of a paid order with the click on the advert, the customer’s number at Meta or the browser that paid, and hashed email addresses and phone numbers only if the business allows it. It gets no messages, files or names. A customer who tells the business no is left out.',
          'The AI provider the business chooses. It gets recent messages, with email addresses, phone numbers and names taken out where the service recognises them, and voice notes as recorded. This happens only after the business connects one.',
          'The website of the business, if it connects one. It gets the offer and a reference without a name.',
        ],
        'These companies also work for us:',
        lines(f.suppliers.en),
        'The pages of the service have no advertising or analytics trackers.',
      ],
    },
    {
      title: 'Cookies',
      body: [
        'Cookies keep you signed in and remember your language and colours. Your browser also keeps replies you have not sent, until you send them or sign out.',
        'The pages where an owner connects WhatsApp or a Facebook Page load a sign-in script from Meta. No other page does.',
      ],
    },
    {
      title: 'How long data stays',
      body: [
        [
          'Customer data stays until the business removes it, or until the rule the business set for quiet customers removes it.',
          'When a business closes its account, it has 30 days to change its mind. Then we erase the business, its files and its messages.',
          'After that we keep the date, an anonymous number and what was paid to us.',
          'When one customer is removed, sales totals and the count of delivered messages stay, without a name, a number or words.',
          ...(f.backupDays ? [`Removed data leaves our backups within ${f.backupDays}.`] : []),
        ],
      ],
    },
    {
      title: 'Your rights',
      body: [
        'You can ask for a copy of your data, a correction or deletion.',
        `If you wrote to a business, ask that business first. If it does not answer, write to ${f.email} and we will pass your request on. If you have an account here, write to ${f.email} from the address of your account.`,
        { to: '/data-deletion', text: 'How to have your data deleted' },
        'You can also complain to the data protection authority where you live.',
      ],
    },
    {
      title: 'How data is protected',
      body: [
        'Connections to the service are encrypted, and so are the stored access keys. A business can read only its own data.',
        'On our own servers, the parts of the service exchange data over a private network that is closed to the outside. That traffic is not encrypted again.',
        'Our support staff can open a business only after an owner agrees to a stated reason and an end time. Each page they open is recorded for that owner.',
      ],
    },
    ...added('More information', f.privacyExtra.en),
  ],
  terms: (f: Facts): LegalPart[] => [
    {
      title: 'The service',
      body: [
        `${f.company.en}, ${f.address.en}, provides ${f.service.en}. Businesses use it to answer customers, make offers and follow orders in their chats.`,
        'These terms are between us and the business. Whoever opens a business here confirms that they may act for it.',
      ],
    },
    {
      title: 'Accounts',
      body: [
        'Give correct details, use your own account and keep your password and sign-in codes to yourself.',
        'The owner decides who gets access to the business, and answers for what those people do in it.',
      ],
    },
    {
      title: 'Your customers and their data',
      body: [
        'You decide which customer data you keep here, and you need a lawful reason for it. We process it only to provide the service.',
        { to: '/privacy', text: 'Read the privacy notice' },
      ],
    },
    {
      title: 'Messages',
      body: [
        'Follow the rules of each channel you connect, such as WhatsApp, Instagram, Messenger and Telegram. Send automatic messages and offers only to people who agreed to them, and stop when they ask.',
        'Do not use the service for fraud, threats, spam or anything the law forbids.',
        'We can pause sending for a business that breaks these rules. Its staff see the reason.',
      ],
    },
    {
      title: 'AI',
      body: [
        'AI drafts can be wrong. Read them before you send them. What a business sends is its own responsibility.',
      ],
    },
    {
      title: 'Plans and payment',
      body: [
        'You see the price and the limits of a plan before you choose it. A plan renews until you cancel it, and a cancelled plan runs to the end of the period you paid for.',
        'A plan that you agreed with us directly runs for the agreed period and does not renew by itself. We remind the owners before it ends.',
        'If a payment is late, we tell the owners first. If it stays unpaid, we limit the service until it is paid.',
        'We can suspend a business and tell its staff why. Its records stay, and messages that arrive are stored.',
      ],
    },
    {
      title: 'When something does not work',
      body: [
        'We work to keep the service running, but we cannot promise that it never stops. It also depends on Meta, Telegram and other companies, whose services can fail or change.',
      ],
    },
    {
      title: 'Leaving',
      body: [
        'An owner can take a full copy of the records and close the business at any time under Settings, Your data. The business is erased 30 days later, and until then an owner can keep it.',
      ],
    },
    {
      title: 'Law and contact',
      body: [`The law of ${f.law.en} applies to these terms.`, `Questions: ${f.email}`],
    },
    ...added('More terms', f.termsExtra.en),
  ],
  deletion: (f: Facts): LegalPart[] => [
    {
      title: 'If you wrote to a business',
      body: [
        'Ask the business you wrote to. It can delete your profile, messages and files here in one step.',
        `If it does not answer, write to ${f.email}. Give the name of the business and the number or account you wrote from. We will pass your request on.`,
      ],
    },
    {
      title: 'If you have an account here',
      body: [
        'An owner can close the business under Settings, Your data. After 30 days we erase it with its files and messages.',
        `To have your own sign-in deleted, write to ${f.email} from the address of your account.`,
      ],
    },
    {
      title: 'If you connected Facebook, Instagram or WhatsApp',
      body: [
        'On Facebook, open Settings, then Apps and websites. Choose this app and remove it. For a business account, open Business settings, then Integrations, then Connected apps.',
        'Meta tells us, or our daily check notices it. We then disconnect the account and delete the access key and your number at Meta. If you also ask Meta to have your data deleted, you get a code to follow the request.',
        'Chats with customers stay with the business, because they are its own records of orders and requests. The business can delete them at any time.',
      ],
    },
    ...(f.backupDays
      ? [
          {
            title: 'What stays for a while',
            body: [`Deleted data leaves our encrypted backups within ${f.backupDays}.`],
          },
        ]
      : []),
  ],
};

const ar: typeof en = {
  privacy: (f) => [
    {
      title: 'من المسؤول',
      body: [
        `تدير ${f.company.ar} خدمة ${f.service.ar}، وهي خدمة ترد بها الأنشطة التجارية على عملائها وتبيع داخل المحادثات.`,
        `العنوان: ${f.address.ar}. لأسئلة الخصوصية: ${f.email}`,
        ...(f.officer ? [`المسؤول عن حماية البيانات: ${f.officer}`] : []),
        'يقرر كل نشاط ما يفعله ببيانات عملائه، ونحن نعالجها لحسابه. أما حسابات موظفيه وخطته وفواتيره فالقرار فيها لنا.',
        `القانون الساري هو قانون ${f.law.ar}.`,
      ],
    },
    {
      title: 'ما نحتفظ به، ولماذا',
      body: [
        [
          'عملاء النشاط: الاسم ورقم الهاتف والبريد الإلكتروني والبلد واللغة والاهتمامات والتصنيفات وعنوان التوصيل وتفاصيل أخرى يضيفها النشاط. ومعها الرسائل والملفات والرسائل الصوتية وما يكتبه الموظفون عن العميل من ملاحظات والإعلان أو الرابط الذي جاء منه والعروض والطلبات والمدفوعات والمبالغ المستردة، وقبول العميل للعروض أو رفضه لها. يحتاج النشاط إليها ليرد ويبيع ويسلّم.',
          'موظفو النشاط: الاسم والبريد الإلكتروني وصيغة مشفّرة من كلمة المرور وسر رمز الدخول والجلسات المفتوحة مع عنوان IP والمتصفح لكل منها وسجل بمن فعل ماذا، وأهداف البيع والعمولة إن استخدمها النشاط. نحتاج إليها ليكون الدخول آمنًا ويُعرف من أجرى كل تغيير وليدير النشاط فريق مبيعاته.',
          'من يربط حسابًا لدى ميتا: رقم ذلك الحساب، والرقم الذي تعرّف به ميتا الشخص في تطبيقنا، ومفتاح الوصول الذي تعطينا إياه. نحتاج إليها لاستقبال رسائل النشاط وإرسالها.',
          'النشاط نفسه: اسمه وخطته وفواتيره وتكلفة رسائله على واتساب.',
        ],
        'لا تصل أرقام البطاقات إلى هذه الخدمة أبدًا.',
      ],
    },
    {
      title: 'البيانات التي تصلنا من ميتا',
      body: [
        'عندما يربط نشاط واتساب أو إنستغرام أو ماسنجر، ترسل إلينا ميتا أسماء من يراسلونه وأرقامهم ورسائلهم وملفاتهم، والإعلان أو الرابط أو القصة التي ردوا عليها. نستخدمها ليقرأ النشاط هذه المحادثات ويرد عليها ويتابع ما فيها من طلبات.',
        'وعندما يربط النشاط صفحة فيسبوك، ترسل إلينا ميتا أيضًا التعليقات على منشوراتها وإعلاناتها وعلى حساب إنستغرام المرتبط بها، مع اسم كاتبها. نستخدمها ليرد عليها النشاط أو يخفيها أو يحذفها. ويستطيع النشاط محو ما كتبه شخص معين.',
        'لا نبيع هذه البيانات، ولا نستخدمها في إعلاناتنا.',
      ],
    },
    {
      title: 'من تصل إليه البيانات',
      body: [
        [
          `${f.backupDays ? 'خادمنا ونسخه الاحتياطية المشفّرة. مكانها' : 'خادمنا. مكانه'}: ${f.hosting.ar}.`,
          'ميتا أو تيليجرام أو خادم بريد النشاط. تصل إلى كل منها رسائل قناتها وملفاتها فقط، وبعد أن يربطها النشاط.',
          'ميتا، عندما يختار النشاط إبلاغها بمبيعاته. يصل إليها وقت الطلب المدفوع ومبلغه مع النقرة على الإعلان أو رقم العميل لدى ميتا أو المتصفح الذي دفع، والبريد ورقم الهاتف مشفرين في اتجاه واحد وفقط إذا سمح النشاط بذلك. لا تصل إليها رسائل ولا ملفات ولا أسماء. ومن يرفض ذلك لدى النشاط لا يُبلَّغ عن مشترياته.',
          'مزود الذكاء الاصطناعي الذي يختاره النشاط. تصل إليه الرسائل الأخيرة بعد حذف ما تتعرف عليه الخدمة من أسماء وأرقام هواتف وعناوين بريد، والرسائل الصوتية كما سُجلت. لا يحدث ذلك إلا بعد أن يربطه النشاط.',
          'موقع النشاط إن ربطه. يصل إليه العرض ومرجع بلا اسم.',
        ],
        'تعمل معنا أيضًا هذه الشركات:',
        lines(f.suppliers.ar),
        'لا توجد في صفحات الخدمة أدوات تتبع للإعلانات أو للتحليلات.',
      ],
    },
    {
      title: 'ملفات تعريف الارتباط',
      body: [
        'تُبقيك هذه الملفات داخل حسابك وتحفظ لغتك وألوانك. ويحتفظ متصفحك أيضًا بالردود التي لم ترسلها إلى أن ترسلها أو تسجّل الخروج.',
        'الصفحتان اللتان يربط فيهما المالك واتساب أو صفحة فيسبوك تحمّلان برنامج دخول من ميتا، ولا تفعل ذلك أي صفحة أخرى.',
      ],
    },
    {
      title: 'مدة بقاء البيانات',
      body: [
        [
          'تبقى بيانات العملاء إلى أن يحذفها النشاط، أو تحذفها القاعدة التي وضعها للعملاء الذين انقطعوا.',
          'إذا أغلق النشاط حسابه فأمامه 30 يومًا للرجوع عن قراره. بعدها نمحو النشاط وملفاته ورسائله.',
          'بعد ذلك نحتفظ بالتاريخ ورقم مجهول الهوية وما دُفع لنا.',
          'عند حذف عميل واحد تبقى إجماليات المبيعات وعدد الرسائل التي وصلت، بلا اسم ولا رقم ولا كلمات.',
          ...(f.backupDays ? [`تختفي البيانات المحذوفة من نسخنا الاحتياطية خلال ${f.backupDays}.`] : []),
        ],
      ],
    },
    {
      title: 'حقوقك',
      body: [
        'يمكنك طلب نسخة من بياناتك أو تصحيحها أو حذفها.',
        `إذا كنت قد راسلت نشاطًا فاطلب منه أولًا. وإذا لم يرد فاكتب إلى ${f.email} وسننقل طلبك إليه. وإذا كان لك حساب هنا فاكتب إلى ${f.email} من بريد حسابك.`,
        { to: '/data-deletion', text: 'كيف تُحذف بياناتك' },
        'ويمكنك أيضًا تقديم شكوى إلى الجهة المسؤولة عن حماية البيانات حيث تقيم.',
      ],
    },
    {
      title: 'كيف نحمي البيانات',
      body: [
        'الاتصال بالخدمة مشفّر، ومفاتيح الوصول المحفوظة مشفّرة كذلك. ولا يقرأ النشاط إلا بياناته.',
        'وتتبادل أجزاء الخدمة البيانات داخل خوادمنا عبر شبكة خاصة مغلقة أمام الخارج، ولا تُشفَّر هذه الحركة مرة أخرى.',
        'لا يفتح فريق الدعم لدينا نشاطًا إلا بعد موافقة أحد مالكيه على سبب مكتوب ووقت انتهاء. وتُسجَّل لهذا المالك كل صفحة يفتحونها.',
      ],
    },
    ...added('معلومات إضافية', f.privacyExtra.ar),
  ],
  terms: (f) => [
    {
      title: 'الخدمة',
      body: [
        `تقدم ${f.company.ar}، ${f.address.ar}، خدمة ${f.service.ar}. تستخدمها الأنشطة التجارية للرد على العملاء وتقديم العروض ومتابعة الطلبات في محادثاتها.`,
        'هذه الشروط بيننا وبين النشاط. ومن يفتح نشاطًا هنا يؤكد أن له حق التصرف باسمه.',
      ],
    },
    {
      title: 'الحسابات',
      body: [
        'أدخل بيانات صحيحة، واستخدم حسابك أنت، ولا تعطِ أحدًا كلمة المرور أو رموز الدخول.',
        'يقرر المالك من يدخل إلى النشاط، وهو مسؤول عما يفعلونه فيه.',
      ],
    },
    {
      title: 'عملاؤك وبياناتهم',
      body: [
        'أنت تقرر أي بيانات للعملاء تحفظها هنا، ويلزمك لذلك سبب يقبله القانون. ونحن نعالجها لتقديم الخدمة فقط.',
        { to: '/privacy', text: 'اقرأ إشعار الخصوصية' },
      ],
    },
    {
      title: 'الرسائل',
      body: [
        'التزم بقواعد كل قناة تربطها، مثل واتساب وإنستغرام وماسنجر وتيليجرام. لا ترسل الرسائل التلقائية والعروض إلا إلى من وافق عليها، وتوقف عندما يُطلب منك ذلك.',
        'لا تستخدم الخدمة في الاحتيال أو التهديد أو الرسائل المزعجة أو أي شيء يمنعه القانون.',
        'يمكننا إيقاف الإرسال مؤقتًا لدى نشاط يخالف هذه القواعد، ويرى موظفوه السبب.',
      ],
    },
    {
      title: 'الذكاء الاصطناعي',
      body: ['قد تخطئ مسودات الذكاء الاصطناعي، فاقرأها قبل إرسالها. والنشاط مسؤول عما يرسله.'],
    },
    {
      title: 'الخطط والدفع',
      body: [
        'ترى سعر الخطة وحدودها قبل أن تختارها. تتجدد الخطة إلى أن تلغيها، والخطة الملغاة تستمر حتى نهاية المدة التي دفعت ثمنها.',
        'الخطة التي اتفقت معنا عليها مباشرة تسري للمدة المتفق عليها ولا تتجدد وحدها. نذكّر المالكين قبل نهايتها.',
        'إذا تأخرت دفعة أخبرنا المالكين أولًا. وإذا لم تُدفع حددنا الخدمة إلى أن تُدفع.',
        'يمكننا إيقاف نشاط مع إخبار موظفيه بالسبب. تبقى سجلاته، وتُحفظ الرسائل التي تصل.',
      ],
    },
    {
      title: 'عندما يتعطل شيء',
      body: [
        'نعمل على أن تبقى الخدمة تعمل، لكننا لا نستطيع أن نعد بأنها لن تتوقف أبدًا. وهي تعتمد أيضًا على ميتا وتيليجرام وشركات أخرى قد تتعطل خدماتها أو تتغير.',
      ],
    },
    {
      title: 'المغادرة',
      body: [
        'يستطيع المالك أن يأخذ نسخة كاملة من السجلات وأن يغلق النشاط متى شاء من الإعدادات، ثم بياناتك. يُمحى النشاط بعد 30 يومًا، ويستطيع المالك الإبقاء عليه حتى ذلك الوقت.',
      ],
    },
    {
      title: 'القانون والتواصل',
      body: [`يسري على هذه الشروط قانون ${f.law.ar}.`, `للأسئلة: ${f.email}`],
    },
    ...added('شروط إضافية', f.termsExtra.ar),
  ],
  deletion: (f) => [
    {
      title: 'إذا كنت قد راسلت نشاطًا',
      body: [
        'اطلب ذلك من النشاط الذي راسلته. يستطيع حذف ملفك ورسائلك وملفاتك هنا بخطوة واحدة.',
        `إذا لم يرد فاكتب إلى ${f.email}. اذكر اسم النشاط والرقم أو الحساب الذي راسلته منه، وسننقل طلبك إليه.`,
      ],
    },
    {
      title: 'إذا كان لك حساب هنا',
      body: [
        'يستطيع المالك إغلاق النشاط من الإعدادات، ثم بياناتك. وبعد 30 يومًا نمحوه مع ملفاته ورسائله.',
        `لحذف حساب دخولك أنت، اكتب إلى ${f.email} من بريد حسابك.`,
      ],
    },
    {
      title: 'إذا كنت قد ربطت فيسبوك أو إنستغرام أو واتساب',
      body: [
        'في فيسبوك افتح الإعدادات، ثم التطبيقات ومواقع الويب. اختر هذا التطبيق وأزله. ولحساب تجاري افتح إعدادات النشاط التجاري، ثم عمليات الدمج، ثم التطبيقات المتصلة.',
        'تبلغنا ميتا، أو يلاحظ ذلك فحصنا اليومي. عندها نفصل الحساب ونحذف مفتاح الوصول ورقمك لدى ميتا. وإذا طلبت من ميتا حذف بياناتك أيضًا فستحصل على رمز تتابع به الطلب.',
        'تبقى المحادثات مع العملاء لدى النشاط، لأنها سجلاته الخاصة بالطلبات. ويستطيع النشاط حذفها متى شاء.',
      ],
    },
    ...(f.backupDays
      ? [
          {
            title: 'ما يبقى لفترة',
            body: [`تختفي البيانات المحذوفة من نسخنا الاحتياطية المشفّرة خلال ${f.backupDays}.`],
          },
        ]
      : []),
  ],
};

/** Only the preview in the console can have one. The public pages wait until nothing is missing. */
const gap = '[…]';
const told = ({ en, ar }: Both): Both => ({ en: en || gap, ar: ar || gap });

export const legalText = (
  kind: LegalKind,
  language: 'en' | 'ar',
  details: PagesDetails,
  service: Both = neutralNames,
) =>
  ({ en, ar })[language][kind]({
    ...details,
    service,
    company: told(details.company),
    address: told(details.address),
    email: details.email || gap,
    law: told(details.law),
    hosting: told(details.hosting),
    suppliers: told(details.suppliers),
    // Arabic has a different word for one day, a few days and many.
    backupDays:
      details.backupDays === 0
        ? ''
        : details.backupDays
          ? new Intl.NumberFormat(language, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(
              details.backupDays,
            )
          : gap,
  });
