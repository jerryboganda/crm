import { w, type Block, type Lessons } from '../content.ts';

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const garden = w('Noor Garden', 'نور للحدائق');
const home = w('Noor Home', 'نور هوم');

const accountButton: Block = { button: 'accountShort', icon: 'user', at: 'account' };
const businesses: Block = {
  choice: 'workspace',
  chosen: 'business',
  at: 'switcher',
  options: [
    { at: 'home', label: home },
    { at: 'garden', label: garden },
  ],
};
const kinds: Block = {
  card: 'deviceKinds',
  at: 'kinds',
  parts: [
    { toggle: 'pushMessages', on: 'messages', at: 'messages' },
    { toggle: 'pushDue', on: 'due', at: 'due' },
    { toggle: 'pushSales', on: 'money', at: 'money' },
    { toggle: 'quietHours', on: 'quiet', at: 'quiet' },
    {
      line: [
        { field: 'quietStart', value: { time: '22:00' } },
        { field: 'quietEnd', value: { time: '07:00' } },
      ],
      when: 'quiet',
      at: 'hours',
    },
    { button: 'saveChoices', main: true, at: 'save', unless: 'saved' },
    { state: ['good', 'saved'], icon: 'check', when: 'saved', at: 'saved' },
  ],
};
const bar: Block = {
  line: [
    { button: 'inbox', icon: 'inbox', at: 'inbox' },
    { button: 'tasks', icon: 'tasks', at: 'tasks' },
    { button: 'more', icon: 'more', at: 'more' },
  ],
  at: 'bar',
};

export const content = {
  screen: {
    pages: {
      menu: {
        title: 'brand',
        blocks: [
          {
            state: ['wait', w('You are offline', 'أنت غير متصل')],
            icon: 'alert',
            when: 'offline',
            at: 'offline',
          },
          {
            rows: [
              { title: 'today', icon: 'today', end: 3, at: 'today' },
              { title: 'sales', icon: 'sales', at: 'sales' },
              { title: 'learn', icon: 'learn', at: 'learn' },
              { title: 'settings', icon: 'settings', at: 'settings' },
            ],
            at: 'menu',
          },
          accountButton,
          { state: ['good', 'saved'], icon: 'check', when: 'toast' },
          { button: 'undo', icon: 'undo', at: 'undo', when: 'toast' },
        ],
      },
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            card: 'promptsLater',
            at: 'work',
            parts: [
              {
                rows: [
                  { title: w('Three things need you', 'ثلاثة أمور تحتاج إليك'), icon: 'bell', at: 'things' },
                ],
              },
            ],
          },
          accountButton,
        ],
      },
      account: {
        title: 'account',
        blocks: [
          {
            rows: [
              { title: 'thisDevice', icon: 'device', at: 'device' },
              { title: 'theme', icon: 'sun', end: 'themeLight', at: 'theme' },
              { title: 'language', icon: 'language', at: 'language' },
            ],
            at: 'options',
          },
          { button: 'signOut', icon: 'leave', at: 'leave' },
          { text: 'shiftKeepsRunning', quiet: true },
        ],
      },
      out: {
        title: 'signIn',
        blocks: [
          { state: ['good', w('You are signed out', 'سجّلت الخروج')], icon: 'lock' },
          { field: 'email' },
          { field: 'password' },
        ],
      },
    },
    start: { page: 'menu' },
    scenes: [
      {
        say: w(
          'The menu opens every page. It holds only the pages that your role needs.',
          'تفتح القائمة كل الصفحات. ولا تظهر فيها إلا الصفحات التي يحتاج إليها دورك.',
        ),
        look: 'menu',
      },
      {
        say: w(
          'A number beside a page says how much waits there. Press the page to open it.',
          'الرقم بجوار الصفحة يبيّن عدد ما ينتظر فيها. اضغط الصفحة لفتحها.',
        ),
        look: 'today',
        press: 'today',
        then: { page: 'today' },
      },
      {
        say: w(
          '“{accountShort}” stands at the foot of the menu. It holds this device, the theme, the language and “{signOut}”.',
          '«{accountShort}» في أسفل القائمة. تجد فيه هذا الجهاز والمظهر واللغة و«{signOut}».',
        ),
        look: 'account',
        press: 'account',
        then: { page: 'account' },
      },
      {
        say: w(
          'After some actions, “{undo}” waits at the bottom for 20 seconds. Press it if you chose wrong.',
          'بعد بعض الإجراءات يبقى زر «{undo}» في الأسفل 20 ثانية. اضغطه إذا أخطأت الاختيار.',
        ),
        show: { page: 'menu', toast: true },
        look: 'undo',
        press: 'undo',
        then: { toast: false },
      },
      {
        say: w(
          'A line at the top tells you when the connection is lost. New messages show when it is back.',
          'يخبرك سطر في الأعلى عند انقطاع الاتصال. وتظهر الرسائل الجديدة عند عودته.',
        ),
        show: { offline: true },
        look: 'offline',
      },
    ],
    practice: {
      start: { page: 'menu' },
      tasks: [
        {
          ask: w('Open the page where something waits for you.', 'افتح الصفحة التي ينتظرك فيها شيء.'),
          press: 'today',
          hint: w('Look for the number in the menu.', 'ابحث عن الرقم في القائمة.'),
          then: { page: 'today' },
        },
        {
          ask: w(
            'You finish work on a shared computer. Open the place where you sign out.',
            'أنهيت عملك على حاسوب مشترك. افتح المكان الذي تسجّل الخروج منه.',
          ),
          press: 'account',
          hint: w('The button is at the bottom of the page.', 'الزر في أسفل الصفحة.'),
          then: { page: 'account' },
        },
        {
          ask: w('Now sign out.', 'سجّل الخروج الآن.'),
          press: 'leave',
          hint: w('It is the last button on this page.', 'إنه الزر الأخير في هذه الصفحة.'),
          then: { page: 'out' },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: '{railNarrow}',
          say: w(
            'This makes the menu narrow, so your page gets more room. Press it again to bring the names back.',
            'يضيّق هذا الزر القائمة فتتسع الصفحة. اضغطه مرة أخرى لتعود الأسماء.',
          ),
          wait: w(
            'This button is there on a wide screen while the menu shows its names. On a phone, the menu is at the bottom.',
            'يظهر هذا الزر على الشاشة الواسعة عندما تكون أسماء القائمة ظاهرة. أما على الهاتف فالقائمة في الأسفل.',
          ),
        },
        {
          at: '{account}',
          say: w(
            'Your device, theme, language and “{signOut}” are in here.',
            'هنا تجد جهازك والمظهر واللغة و«{signOut}».',
          ),
          wait: w(
            'On a phone, press “{more}” at the bottom. The same choices are there.',
            'على الهاتف اضغط «{more}» في الأسفل. تجد هناك الخيارات نفسها.',
          ),
        },
      ],
    },
  },

  'money-line': {
    pages: {
      sale: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { thread: 'New', at: 'line-new', when: 'asked' },
          { thread: 'Awaiting payment', at: 'line-offer', when: 'offered' },
          { thread: 'Paid', at: 'line-paid', when: 'paid' },
          { thread: 'Fulfilled', at: 'line-done', when: 'delivered' },
          { thread: 'Lost', at: 'line-lost', when: 'lost' },
          {
            message: w('Hello, how much is the oak lamp?', 'مرحبًا، بكم مصباح البلوط؟'),
            from: 'customer',
            meta: { time: '10:12' },
            at: 'question',
            when: 'asked',
          },
          { button: 'prepareOffer', icon: 'tag', main: true, at: 'offer', when: 'asked' },
          {
            card: w('Oak lamp', 'مصباح بلوط'),
            at: 'lamp',
            unless: 'asked',
            parts: [
              { figures: [{ label: 'threadOffer', value: { money: 32000 } }] },
              { state: ['wait', 'awaiting'], when: 'offered' },
              { state: ['good', 'paidStage'], icon: 'check', when: 'paid' },
              { state: ['good', 'fulfilled'], icon: 'check', when: 'delivered' },
              { state: ['bad', 'lost'], when: 'lost' },
              {
                rows: [{ title: w('Reason', 'السبب'), end: 'lossPrice' }],
                when: 'lost',
                at: 'reason',
              },
            ],
          },
          {
            message: w('I paid by bank transfer.', 'دفعت بتحويل بنكي.'),
            from: 'customer',
            meta: { time: '11:40' },
            when: 'offered',
            at: 'says-paid',
          },
          { button: 'recordPayment', icon: 'card', at: 'record', when: 'offered' },
          { button: 'markDelivered', icon: 'box', at: 'deliver', unless: 'early' },
        ],
      },
    },
    start: { page: 'sale', asked: true, early: true },
    scenes: [
      {
        say: w(
          'Every sale follows one line. It starts when a customer writes to you.',
          'تسير كل عملية بيع على خط واحد. يبدأ الخط عندما يكتب إليك العميل.',
        ),
        look: 'line-new',
      },
      {
        say: w(
          'You send an offer with a payment link. The line moves past “{threadOffer}” and waits there for the money.',
          'ترسل عرضًا مع رابط دفع. يتجاوز الخط «{threadOffer}» ثم ينتظر المبلغ.',
        ),
        look: 'offer',
        press: 'offer',
        then: { asked: false, offered: true },
      },
      {
        say: w(
          'The line reaches “{threadPayment}” only when the money is confirmed. A message that says “I paid” does not move it.',
          'لا يصل الخط إلى «{threadPayment}» إلا بعد تأكيد المبلغ. رسالة تقول «دفعت» لا تحرّكه.',
        ),
        show: { offered: false, paid: true, early: false },
        look: 'line-paid',
      },
      {
        say: w(
          'You deliver and record it here. Now the line is full and the sale is complete.',
          'تسلّم الطلب وتسجّل ذلك هنا. يكتمل الخط وتكتمل عملية البيع.',
        ),
        look: 'deliver',
        press: 'deliver',
        then: { paid: false, delivered: true, early: true },
      },
      {
        say: w(
          'Some customers do not buy. The sale is closed as “{lost}” with a reason, so your team can learn from it.',
          'بعض العملاء لا يشترون. تُغلق الفرصة بحالة «{lost}» مع سبب، ليتعلم فريقك منه.',
        ),
        show: { delivered: false, lost: true },
        look: 'reason',
      },
    ],
    practice: {
      start: { page: 'sale', asked: true, early: true },
      tasks: [
        {
          ask: w(
            'Sara asks for the price. Move her sale forward.',
            'تسأل سارة عن السعر. انقل عملية البيع إلى الأمام.',
          ),
          press: 'offer',
          hint: w('The button stands under her message.', 'الزر تحت رسالتها.'),
          then: { asked: false, offered: true, early: false },
        },
        {
          ask: w(
            'Sara says that she paid by bank transfer. Do the next step.',
            'تقول سارة إنها دفعت بتحويل بنكي. نفّذ الخطوة التالية.',
          ),
          press: 'record',
          hint: w(
            'The line has not reached the payment yet. Record the money before you deliver.',
            'لم يصل الخط إلى الدفع بعد. سجّل المبلغ قبل التسليم.',
          ),
          then: { offered: false, paid: true },
        },
        {
          ask: w(
            'Huda has confirmed the payment, and Sara has the lamp. Complete the sale.',
            'أكدت هدى الدفعة، واستلمت سارة المصباح. أكمل عملية البيع.',
          ),
          press: 'deliver',
          hint: w('The last button on the page does this.', 'الزر الأخير في الصفحة يفعل ذلك.'),
          then: { paid: false, delivered: true, early: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'offers',
          say: w(
            'Each opportunity in this panel has its own line. Look how far this customer has come.',
            'لكل فرصة في هذه اللوحة خطها. انظر إلى أين وصل هذا العميل.',
          ),
          wait: w(
            'Open any conversation in the list. On a small screen, then press “{customerAndOffers}” at its top.',
            'افتح أي محادثة من القائمة. وعلى الشاشة الصغيرة اضغط بعدها «{customerAndOffers}» في أعلاها.',
          ),
        },
      ],
    },
  },

  find: {
    pages: {
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          { button: 'jumpOpen', icon: 'search', at: 'search' },
          { text: w('Or press Ctrl and K together.', 'أو اضغط Ctrl وK معًا.'), quiet: true, at: 'keys' },
          { card: 'promptsLater', parts: [{ rows: [{ title: 'openInbox', icon: 'inbox', at: 'inbox' }] }] },
        ],
      },
      jump: {
        title: 'jumpTitle',
        blocks: [
          { field: 'jumpHint', fill: 'typed', at: 'box' },
          {
            card: 'jumpPeople',
            when: 'person',
            at: 'people',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Number ends in 0182', 'رقمها ينتهي بـ 0182'),
                    at: 'sara',
                  },
                ],
              },
            ],
          },
          {
            card: 'jumpPages',
            unless: 'person',
            at: 'pages',
            parts: [
              {
                rows: [
                  { title: 'today', icon: 'today', at: 'today', unless: 'typed' },
                  { title: 'sales', icon: 'sales', at: 'sales', unless: 'typed' },
                  { title: 'thisDevice', icon: 'device', at: 'device', when: 'typed' },
                ],
              },
            ],
          },
          {
            card: 'jumpActions',
            unless: 'typed',
            at: 'actions',
            parts: [{ rows: [{ title: 'jumpDark', icon: 'moon', at: 'dark' }] }],
          },
        ],
      },
      device: {
        title: 'thisDevice',
        nav: 'settings',
        blocks: [
          { state: ['good', w('You are on the page', 'وصلت إلى الصفحة')], icon: 'check', at: 'there' },
          { card: 'deviceNotices', parts: [{ text: 'deviceOff', quiet: true }] },
        ],
      },
      sara: {
        title: sara,
        nav: 'customers',
        blocks: [
          {
            card: 'offers',
            at: 'there',
            parts: [{ rows: [{ title: w('Oak lamp', 'مصباح بلوط'), end: { money: 32000 } }] }],
          },
        ],
      },
    },
    start: { page: 'today' },
    scenes: [
      {
        say: w(
          'Press “{jumpOpen}” in the menu, or Ctrl and K, on any page. On a phone it is under “{more}”.',
          'اضغط «{jumpOpen}» في القائمة، أو Ctrl وK، من أي صفحة. وعلى الهاتف تجده تحت «{more}».',
        ),
        look: 'search',
        press: 'search',
        then: { page: 'jump' },
      },
      {
        say: w(
          'Type a part of a name. Pages, settings and lessons that fit show at once, and Enter opens the first one.',
          'اكتب جزءًا من الاسم. تظهر فورًا الصفحات والإعدادات والدروس المطابقة، ويفتح Enter أولها.',
        ),
        show: { typed: w('devi', 'جهاز') },
        look: 'pages',
        press: 'device',
        then: { page: 'device' },
      },
      {
        say: w(
          'If your role opens customers, type two letters of a name or a part of a phone number.',
          'إذا كان دورك يفتح العملاء، فاكتب حرفين من الاسم أو جزءًا من رقم الهاتف.',
        ),
        show: { page: 'jump', typed: '0182', person: true },
        look: 'people',
        press: 'sara',
        then: { page: 'sara' },
      },
      {
        say: w(
          'The box also changes the theme and the language. Ctrl and K again closes it.',
          'يغيّر المربع أيضًا المظهر واللغة. ويغلقه الضغط على Ctrl وK مرة أخرى.',
        ),
        show: { page: 'jump', typed: undefined, person: false },
        look: 'actions',
      },
    ],
    practice: {
      start: { page: 'today' },
      tasks: [
        {
          ask: w('Open the search.', 'افتح البحث.'),
          press: 'search',
          hint: w('It is the first button on the page.', 'إنه الزر الأول في الصفحة.'),
          then: { page: 'jump', person: true },
        },
        {
          ask: w(
            'Sara calls you. Type a part of her name, then open her.',
            'سارة تتصل بك. اكتب جزءًا من اسمها ثم افتح صفحتها.',
          ),
          press: 'sara',
          into: 'typed',
          writes: w('Write in the search box first.', 'اكتب في مربع البحث أولًا.'),
          hint: w('She stands under “{jumpPeople}”.', 'تجدها تحت «{jumpPeople}».'),
          then: { page: 'sara' },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: '{jumpOpen}',
          say: w(
            'Press it and type two letters. Nothing changes until you open a result.',
            'اضغطه واكتب حرفين. لا يتغير شيء حتى تفتح نتيجة.',
          ),
          wait: w(
            'On a phone, press “{more}” at the bottom first. On a narrow menu, look for the magnifying glass.',
            'على الهاتف اضغط «{more}» في الأسفل أولًا. وفي القائمة الضيقة ابحث عن رمز العدسة.',
          ),
        },
      ],
    },
  },

  comfort: {
    pages: {
      preferences: {
        title: 'preferences',
        nav: 'settings',
        blocks: [
          {
            card: 'displayTitle',
            at: 'display',
            parts: [
              {
                choice: 'displayLanguage',
                chosen: 'language',
                at: 'languages',
                options: [
                  { at: 'own', label: w('English', 'العربية') },
                  { at: 'other', label: 'language' },
                ],
              },
              {
                choice: 'theme',
                chosen: 'theme',
                at: 'themes',
                options: [
                  { at: 'system', label: 'themeSystem' },
                  { at: 'light', label: 'themeLight' },
                  { at: 'dark', label: 'themeDark' },
                ],
              },
            ],
          },
          {
            card: 'myWorkTitle',
            at: 'work',
            parts: [
              { heading: 'myLanguages' },
              { toggle: w('English', 'الإنجليزية'), on: 'replyEnglish', at: 'reply-english' },
              { toggle: w('Arabic', 'العربية'), on: 'replyArabic', at: 'reply-arabic' },
              { toggle: 'digestOn', on: 'digest', note: 'digestHelp', at: 'digest' },
            ],
          },
        ],
      },
    },
    start: { page: 'preferences', language: 'own', theme: 'system' },
    scenes: [
      {
        say: w(
          'Choose the language of your screen. It changes for you alone, and customers see no difference.',
          'اختر لغة شاشتك. تتغير لك وحدك، ولا يرى العملاء أي فرق.',
        ),
        look: 'languages',
      },
      {
        say: w(
          'Choose “{themeDark}” for a dim room. “{themeSystem}” follows your computer or phone.',
          'اختر «{themeDark}» للغرفة المعتمة. أما «{themeSystem}» فيتبع حاسوبك أو هاتفك.',
        ),
        look: 'themes',
        press: 'dark',
        then: { theme: 'dark' },
      },
      {
        say: w(
          'If you answer customers, tick the languages you write. Chats in them come to you. Leave both empty for any language.',
          'إذا كنت ترد على العملاء، فاختر اللغات التي تكتب بها لتصلك محادثاتها. واترك الاثنتين فارغتين لأي لغة.',
        ),
        look: 'reply-arabic',
        press: 'reply-arabic',
        then: { replyArabic: true },
      },
      {
        say: w(
          'Turn this on for an email at 8 with the day’s work. No email comes on a day with nothing to say.',
          'شغّل هذا لتصلك رسالة في الثامنة بعمل اليوم. ولا تصلك رسالة في يوم لا جديد فيه.',
        ),
        look: 'digest',
        press: 'digest',
        then: { digest: true },
      },
    ],
    practice: {
      start: { page: 'preferences', language: 'own', theme: 'dark' },
      tasks: [
        {
          ask: w(
            'The sun shines on your screen and you cannot read it. Choose the bright theme.',
            'تسطع الشمس على شاشتك ولا تستطيع القراءة. اختر المظهر المضيء.',
          ),
          press: 'light',
          hint: w('Look at the three choices under “{theme}”.', 'انظر إلى الخيارات الثلاثة تحت «{theme}».'),
          then: { theme: 'light' },
        },
        {
          ask: w('Ask for the morning email.', 'اطلب رسالة الصباح.'),
          press: 'digest',
          hint: w('It is the last switch under “{myWorkTitle}”.', 'إنه آخر مفتاح تحت «{myWorkTitle}».'),
          then: { digest: true },
        },
      ],
    },
    real: {
      href: '/settings',
      stops: [
        {
          at: '{displayTitle}',
          say: w(
            'Your language and theme are here. The choice is saved at once.',
            'هنا لغتك ومظهر شاشتك. يُحفظ الاختيار فورًا.',
          ),
          wait: w(
            'Open “{preferences}” in the list of settings.',
            'افتح «{preferences}» من قائمة الإعدادات.',
          ),
        },
        {
          at: '{myWorkTitle}',
          say: w(
            'The languages you answer in and the morning email are here.',
            'هنا اللغات التي ترد بها ورسالة الصباح.',
          ),
          wait: w(
            'This panel is missing when you work alone and email is not set up.',
            'لا تظهر هذه اللوحة إذا كنت تعمل وحدك ولم يُضبط البريد.',
          ),
        },
      ],
    },
  },

  'safe-account': {
    pages: {
      security: {
        title: 'preferences',
        nav: 'settings',
        blocks: [
          {
            card: 'security',
            at: 'sessions',
            parts: [
              { text: 'securityHelp', quiet: true },
              { button: 'signOutOthers', icon: 'device', at: 'others' },
              { state: ['good', 'otherSessionsRevoked'], icon: 'check', when: 'alone', at: 'alone' },
            ],
          },
          {
            card: 'authenticator',
            at: 'authenticator',
            parts: [
              { text: 'authenticatorOff', quiet: true, unless: 'on' },
              { button: 'mfaRequired', icon: 'shield', at: 'setup', unless: 'on' },
              { state: ['good', 'authenticatorOn'], icon: 'check', when: 'on', at: 'on' },
              { button: 'authenticatorReplace', at: 'replace', when: 'on' },
            ],
          },
        ],
      },
      enrol: {
        title: 'mfaRequired',
        nav: 'settings',
        blocks: [
          {
            card: null,
            at: 'codes',
            unless: 'kept',
            parts: [
              { text: 'mfaRecoveryCodes' },
              {
                sides: [
                  [{ text: { en: '4F7K-22QM', ar: '4F7K-22QM' } }],
                  [{ text: { en: '9XTD-81RC', ar: '9XTD-81RC' } }],
                ],
              },
              { button: 'mfaSaveCodes', icon: 'download', at: 'keep' },
            ],
          },
          { text: 'mfaScan', quiet: true, when: 'kept' },
          { state: ['good', w('Codes kept', 'حُفظت الرموز')], icon: 'check', when: 'kept' },
          { field: 'mfaTypeCode', fill: 'code', at: 'code' },
          { button: 'mfaVerify', main: true, at: 'verify' },
        ],
      },
    },
    start: { page: 'security' },
    scenes: [
      {
        say: w(
          'Left yourself signed in on a shared computer, or lost a phone? This signs you out everywhere else.',
          'هل بقي حسابك مفتوحًا على حاسوب مشترك أو فقدت هاتفًا؟ هذا الزر يسجّل خروجك من كل مكان آخر.',
        ),
        look: 'others',
        press: 'others',
        then: { alone: true },
      },
      {
        say: w(
          'An authenticator asks for a code from your phone at every sign-in. A stolen password alone then opens nothing.',
          'يطلب تطبيق المصادقة رمزًا من هاتفك عند كل دخول. فلا تكفي كلمة مرور مسروقة لفتح حسابك.',
        ),
        look: 'authenticator',
        press: 'setup',
        then: { page: 'enrol' },
      },
      {
        say: w(
          'Keep the recovery codes outside your phone. Each one opens your account once, and you see them only now.',
          'احفظ رموز الاسترداد خارج هاتفك. يفتح كل رمز حسابك مرة واحدة، ولن تراها إلا الآن.',
        ),
        look: 'codes',
        press: 'keep',
        then: { kept: true },
      },
      {
        say: w(
          'Type the code that the app on your phone shows now. The number changes every few seconds.',
          'اكتب الرمز الذي يعرضه التطبيق على هاتفك الآن. يتغير الرقم كل بضع ثوانٍ.',
        ),
        show: { code: '482 615' },
        look: 'verify',
        press: 'verify',
        then: { page: 'security', on: true },
      },
      {
        say: w(
          'Getting a new phone? Press “{authenticatorReplace}” while you still have the old one.',
          'هل ستغيّر هاتفك؟ اضغط «{authenticatorReplace}» ما دام الهاتف القديم معك.',
        ),
        look: 'replace',
      },
    ],
    practice: {
      start: { page: 'security' },
      tasks: [
        {
          ask: w('Protect your account with a second step.', 'احمِ حسابك بخطوة ثانية.'),
          press: 'setup',
          hint: w('Look in the panel “{authenticator}”.', 'انظر في لوحة «{authenticator}».'),
          then: { page: 'enrol' },
        },
        {
          ask: w('Keep your recovery codes first.', 'احفظ رموز الاسترداد أولًا.'),
          press: 'keep',
          hint: w('The button stands under the codes.', 'الزر تحت الرموز.'),
          then: { kept: true },
        },
        {
          ask: w('Your phone shows 482615. Type it and finish.', 'يعرض هاتفك 482615. اكتبه ثم أكمل الإعداد.'),
          press: 'verify',
          into: 'code',
          writes: w('Type the code from the phone first.', 'اكتب الرمز الظاهر على الهاتف أولًا.'),
          hint: w('Write in the box, then press “{mfaVerify}”.', 'اكتب في المربع ثم اضغط «{mfaVerify}».'),
          then: { page: 'security', on: true },
        },
      ],
    },
    check: {
      ask: w(
        'You lost the phone with your authenticator. How do you sign in?',
        'فقدت الهاتف الذي عليه تطبيق المصادقة. كيف تسجّل الدخول؟',
      ),
      answers: [
        {
          text: w('With my password alone', 'بكلمة المرور وحدها'),
          because: w(
            'The password is not enough any more. That is what protects you from a thief.',
            'لم تعد كلمة المرور تكفي وحدها. وهذا ما يحميك من السارق.',
          ),
        },
        {
          text: w('With my password and one recovery code', 'بكلمة المرور وأحد رموز الاسترداد'),
          right: true,
          because: w(
            'Right. Then replace the authenticator and sign out the other sessions.',
            'صحيح. ثم استبدل تطبيق المصادقة وسجّل الخروج من الجلسات الأخرى.',
          ),
        },
        {
          text: w('With the code of a colleague', 'برمز أحد الزملاء'),
          because: w(
            'A code works only for the account it belongs to. Never share yours.',
            'لا يعمل الرمز إلا للحساب الذي يخصه. لا تشارك رمزك مع أحد.',
          ),
        },
      ],
    },
    real: {
      href: '/settings',
      stops: [
        {
          at: '{signOutOthers}',
          say: w(
            'This acts at once on your real account. You stay signed in here, and every other device has to sign in again.',
            'يعمل هذا فورًا على حسابك الحقيقي. تبقى مسجّلًا هنا، ويحتاج كل جهاز آخر إلى تسجيل الدخول من جديد.',
          ),
          wait: w(
            'Open “{preferences}” in the list of settings and scroll down.',
            'افتح «{preferences}» من قائمة الإعدادات وانزل إلى أسفل.',
          ),
        },
        {
          at: '{authenticator}',
          say: w(
            'Set it up here with your phone beside you. It takes a few minutes.',
            'أعدّه من هنا وهاتفك بجانبك. يستغرق ذلك بضع دقائق.',
          ),
          wait: w(
            'The panel is at the end of “{preferences}”. If it is not there, this service does not use it.',
            'اللوحة في آخر «{preferences}». إن لم تجدها، فهذه الخدمة لا تستخدمها.',
          ),
        },
      ],
    },
  },

  notices: {
    pages: {
      device: {
        title: 'thisDevice',
        nav: 'settings',
        blocks: [
          {
            card: 'deviceNotices',
            at: 'state',
            parts: [
              { text: 'deviceOff', unless: 'on' },
              { button: 'deviceTurnOn', icon: 'bell', main: true, at: 'turn-on', unless: 'on' },
              { state: ['good', 'deviceOn'], icon: 'check', when: 'on' },
              { text: 'deviceSays', quiet: true, when: 'on', at: 'says' },
            ],
          },
          { ...kinds, when: 'on' },
          {
            card: 'yourDevices',
            at: 'devices',
            when: 'list',
            parts: [
              {
                rows: [
                  { title: w('This phone', 'هذا الهاتف'), icon: 'mobile', at: 'mine' },
                  { title: w('Old tablet', 'جهاز لوحي قديم'), icon: 'device', at: 'old', unless: 'removed' },
                ],
              },
              { button: 'remove', icon: 'trash', at: 'remove', unless: 'removed' },
            ],
          },
        ],
      },
    },
    start: { page: 'device', messages: true, due: true, money: true },
    scenes: [
      {
        say: w(
          'Turn notifications on for each device you use. Your browser asks once, and you allow it.',
          'شغّل الإشعارات على كل جهاز تستخدمه. يسألك المتصفح مرة واحدة فتوافق.',
        ),
        look: 'turn-on',
        press: 'turn-on',
        then: { on: true },
      },
      {
        say: w(
          'Read here what a notification shows on a locked screen. An owner decides whether it may show names.',
          'اقرأ هنا ما يظهره الإشعار على شاشة مقفلة. يقرر المالك هل تظهر فيه الأسماء.',
        ),
        look: 'says',
      },
      {
        say: w(
          'Switch off what you do not need. Your choices hold on all your devices.',
          'أوقف ما لا تحتاج إليه. تسري اختياراتك على كل أجهزتك.',
        ),
        look: 'money',
        press: 'money',
        then: { money: false },
      },
      {
        say: w(
          'In quiet hours nothing rings. What happens then reaches you when they end. Save your choices.',
          'لا يصدر أي تنبيه في ساعات الهدوء. ما يحدث خلالها يصلك عند انتهائها. احفظ اختياراتك.',
        ),
        show: { quiet: true },
        look: 'hours',
        press: 'save',
        then: { saved: true },
      },
      {
        say: w(
          'Remove a device that you no longer use. Signing out on a device also ends its notifications.',
          'أزل الجهاز الذي لم تعد تستخدمه. وتسجيل الخروج من جهاز يوقف إشعاراته أيضًا.',
        ),
        show: { list: true },
        look: 'devices',
        press: 'remove',
        then: { removed: true },
      },
    ],
    practice: {
      start: { page: 'device', messages: true, due: true, money: true },
      tasks: [
        {
          ask: w(
            'Let this device tell you when a customer writes.',
            'اجعل هذا الجهاز يخبرك عندما يكتب عميل.',
          ),
          press: 'turn-on',
          hint: w('The button is in the first panel.', 'الزر في اللوحة الأولى.'),
          then: { on: true },
        },
        {
          ask: w(
            'You want to sleep. Switch on the hours without notifications.',
            'تريد أن تنام. شغّل الساعات التي لا تصلك فيها إشعارات.',
          ),
          press: 'quiet',
          hint: w('Look for “{quietHours}” under the kinds.', 'ابحث عن «{quietHours}» تحت أنواع الإشعارات.'),
          then: { quiet: true },
        },
        {
          ask: w('Keep your choices.', 'احفظ اختياراتك.'),
          press: 'save',
          hint: w('A switch counts only after you save.', 'لا يسري المفتاح إلا بعد الحفظ.'),
          then: { saved: true },
        },
      ],
    },
    real: {
      href: '/settings/device',
      stops: [
        {
          at: '{deviceNotices}',
          say: w(
            'This panel says whether this device tells you about new work, and what to do if it is blocked.',
            'تبيّن هذه اللوحة هل يخبرك هذا الجهاز بالعمل الجديد، وما تفعله إذا كان ممنوعًا.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{deviceKinds}',
          say: w(
            'Choose the kinds of notifications and your quiet hours, then press “{saveChoices}”.',
            'اختر أنواع الإشعارات وساعات الهدوء، ثم اضغط «{saveChoices}».',
          ),
          wait: w(
            'This panel is still loading. It is below the first two.',
            'ما زالت هذه اللوحة تُحمَّل. تجدها تحت اللوحتين الأوليين.',
          ),
        },
      ],
    },
  },

  phone: {
    pages: {
      browser: {
        title: 'installTitle',
        frame: 'phone',
        blocks: [
          { text: 'installHelp', quiet: true },
          { button: 'installNow', icon: 'download', main: true, at: 'install' },
          {
            rows: [
              { title: 'installShare', icon: 'upload' },
              { title: 'installAddHome', icon: 'plus' },
            ],
            at: 'steps',
          },
        ],
      },
      home: {
        title: w('Home Screen', 'الشاشة الرئيسية'),
        frame: 'phone',
        blocks: [
          {
            rows: [
              { title: w('Camera', 'الكاميرا'), icon: 'image', at: 'camera' },
              { title: 'brand', icon: 'chat', state: ['good', w('New', 'جديد')], at: 'icon' },
              { title: w('Calendar', 'التقويم'), icon: 'calendar', at: 'calendar' },
            ],
          },
        ],
      },
      app: {
        title: 'inbox',
        frame: 'phone',
        blocks: [
          {
            rows: [
              { title: sara, person: true, note: w('Is the lamp still there?', 'هل المصباح ما زال متوفرًا؟') },
              { title: karim, person: true, note: w('Asks about a desk', 'يسأل عن مكتب') },
              { title: mona, person: true, note: w('Thank you', 'شكرًا لكم') },
            ],
          },
          bar,
        ],
      },
      more: {
        title: 'more',
        frame: 'phone',
        blocks: [
          {
            rows: [
              { title: 'jumpOpen', icon: 'search', at: 'search' },
              { title: 'settings', icon: 'settings', at: 'settings' },
              { title: 'thisDevice', icon: 'mobile', at: 'device' },
              { title: 'signOut', icon: 'leave', at: 'leave' },
            ],
            at: 'rest',
          },
        ],
      },
      device: {
        title: 'thisDevice',
        frame: 'phone',
        blocks: [
          {
            card: 'deviceNotices',
            at: 'notices',
            parts: [
              { text: 'deviceOff', unless: 'on' },
              { button: 'deviceTurnOn', icon: 'bell', main: true, at: 'turn-on', unless: 'on' },
              { state: ['good', 'deviceOn'], icon: 'check', when: 'on' },
            ],
          },
          { state: ['good', 'installDone'], icon: 'check' },
        ],
      },
    },
    start: { page: 'browser' },
    scenes: [
      {
        say: w(
          'Open this page on your phone. Press “{installNow}”, or follow the steps that it shows for your browser.',
          'افتح هذه الصفحة على هاتفك. اضغط «{installNow}» أو اتبع الخطوات التي تعرضها لمتصفحك.',
        ),
        look: 'install',
        press: 'install',
        then: { page: 'home' },
      },
      {
        say: w(
          'The app now has its own icon. Open it from there. On an iPhone, sign in once more.',
          'أصبحت للتطبيق أيقونة خاصة. افتحه منها. وعلى iPhone سجّل الدخول مرة أخرى.',
        ),
        look: 'icon',
        press: 'icon',
        then: { page: 'app' },
      },
      {
        say: w(
          'The pages you use most stand at the bottom, under your thumb. They follow your role.',
          'الصفحات التي تستخدمها أكثر في الأسفل قرب إبهامك. وهي تتبع دورك.',
        ),
        look: 'bar',
      },
      {
        say: w(
          'Everything else is under “{more}”. Its number counts what waits in those pages.',
          'كل ما عدا ذلك تحت «{more}». ويجمع رقمه ما ينتظر في تلك الصفحات.',
        ),
        look: 'more',
        press: 'more',
        then: { page: 'more' },
      },
      {
        say: w(
          'If you work on chats, turn on notifications here. An iPhone shows them only from the installed app.',
          'إذا كنت تعمل على المحادثات، فشغّل الإشعارات هنا. لا يعرضها iPhone إلا من التطبيق المثبّت.',
        ),
        show: { page: 'device' },
        look: 'notices',
        press: 'turn-on',
        then: { on: true },
      },
    ],
    practice: {
      start: { page: 'browser' },
      tasks: [
        {
          ask: w('Put the app on your phone.', 'ضع التطبيق على هاتفك.'),
          press: 'install',
          hint: w('The button is near the top.', 'الزر قرب أعلى الصفحة.'),
          then: { page: 'home' },
        },
        {
          ask: w('Open it like any other app.', 'افتحه كأي تطبيق آخر.'),
          press: 'icon',
          hint: w('Look for the icon that is new.', 'ابحث عن الأيقونة الجديدة.'),
          then: { page: 'app' },
        },
        {
          ask: w(
            'You need your settings. Open the rest of the menu.',
            'تحتاج إلى إعداداتك. افتح بقية القائمة.',
          ),
          press: 'more',
          hint: w('It is the last button at the bottom.', 'إنه الزر الأخير في الأسفل.'),
          then: { page: 'more' },
        },
        {
          ask: w('Open the page about this phone.', 'افتح الصفحة الخاصة بهذا الهاتف.'),
          press: 'device',
          hint: w('Its name is “{thisDevice}”.', 'اسمها «{thisDevice}».'),
          then: { page: 'device' },
        },
      ],
    },
    real: {
      href: '/settings/device',
      stops: [
        {
          at: '{thisDevice}',
          say: w(
            'Everything about the device in your hand is on this page. Each phone and computer has its own.',
            'كل ما يخص الجهاز الذي بين يديك في هذه الصفحة. ولكل هاتف وحاسوب صفحته.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{installTitle}',
          say: w(
            'The steps here fit the phone and browser that you hold now.',
            'تناسب الخطوات هنا الهاتف والمتصفح اللذين تستخدمهما الآن.',
          ),
          wait: w(
            'Open this lesson on your phone. On a computer the panel is called “{installTitleDesktop}”.',
            'افتح هذا الدرس على هاتفك. اسم اللوحة على الحاسوب «{installTitleDesktop}».',
          ),
        },
      ],
    },
  },

  businesses: {
    pages: {
      home: {
        title: 'today',
        nav: 'today',
        blocks: [
          businesses,
          {
            card: 'alsoWaiting',
            at: 'people',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Asks about an oak lamp', 'تسأل عن مصباح بلوط'),
                    at: 'sara',
                  },
                  { title: karim, person: true, note: w('Asks about a desk', 'يسأل عن مكتب'), at: 'karim' },
                ],
              },
            ],
          },
          accountButton,
        ],
      },
      garden: {
        title: 'today',
        nav: 'today',
        blocks: [
          businesses,
          {
            card: 'alsoWaiting',
            at: 'people',
            parts: [
              {
                rows: [
                  {
                    title: mona,
                    person: true,
                    note: w('Asks about garden chairs', 'تسأل عن كراسي حديقة'),
                    at: 'mona',
                  },
                ],
              },
            ],
          },
          accountButton,
        ],
      },
      account: {
        title: 'account',
        blocks: [
          {
            rows: [
              { title: 'thisDevice', icon: 'device', at: 'device' },
              { title: 'newWorkspace', icon: 'plus', at: 'new' },
              { title: 'signOut', icon: 'leave', at: 'leave' },
            ],
          },
        ],
      },
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          { state: ['plain', garden], icon: 'building' },
          {
            message: w('Do you have garden chairs?', 'هل لديكم كراسي حديقة؟'),
            from: 'customer',
            meta: { time: '09:40' },
          },
        ],
      },
    },
    start: { page: 'home', business: 'home' },
    scenes: [
      {
        say: w(
          '“{workspace}” shows the business you work in now. Look at it before you answer somebody.',
          'تعرض «{workspace}» النشاط الذي تعمل فيه الآن. انظر إليها قبل أن ترد على أحد.',
        ),
        look: 'switcher',
      },
      {
        say: w(
          'Choose the other business to switch. You land on its own Today page.',
          'اختر النشاط الآخر للانتقال إليه. تصل إلى صفحة اليوم الخاصة به.',
        ),
        look: 'garden',
        press: 'garden',
        then: { page: 'garden', business: 'garden' },
      },
      {
        say: w(
          'Customers, sales and settings are separate. Nobody from the first business shows here.',
          'العملاء والمبيعات والإعدادات منفصلة. لا يظهر هنا أحد من النشاط الأول.',
        ),
        look: 'people',
      },
      {
        say: w(
          'Your role can differ in each business, so the menu can change when you switch.',
          'قد يختلف دورك في كل نشاط، لذلك قد تتغير القائمة عند الانتقال.',
        ),
        show: { page: 'home', business: 'home' },
        look: 'switcher',
      },
      {
        say: w(
          '“{newWorkspace}” starts another business with its own customers and team. If sign-up is closed, only an owner can do this.',
          'يبدأ «{newWorkspace}» نشاطًا آخر بعملائه وفريقه. وإذا كان التسجيل مغلقًا، فالمالك وحده يستطيع ذلك.',
        ),
        show: { page: 'account' },
        look: 'new',
      },
    ],
    practice: {
      start: { page: 'home', business: 'home' },
      tasks: [
        {
          ask: w(
            'Mona wrote to Noor Garden. Go to that business.',
            'كتبت منى إلى نور للحدائق. انتقل إلى ذلك النشاط.',
          ),
          press: 'garden',
          hint: w('The businesses stand at the top of the page.', 'الأنشطة في أعلى الصفحة.'),
          then: { page: 'garden', business: 'garden' },
        },
        {
          ask: w('Now open Mona.', 'افتح محادثة منى الآن.'),
          press: 'mona',
          hint: w('She waits in the list of this business.', 'تنتظر في قائمة هذا النشاط.'),
          then: { page: 'chat' },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: '{workspace}',
          say: w(
            'Your businesses are in this list. Choosing one leaves the page that is open now.',
            'أنشطتك في هذه القائمة. اختيار أحدها يغلق الصفحة المفتوحة الآن.',
          ),
          wait: w(
            'On a phone it is under “{more}”. At a business’s own web address you see only that business.',
            'على الهاتف تجدها تحت «{more}». وعلى عنوان الويب الخاص بنشاط ما لا ترى سوى ذلك النشاط.',
          ),
        },
      ],
    },
  },
} satisfies Lessons;
