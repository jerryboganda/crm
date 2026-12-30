import { w, type Lessons } from '../content.ts';

const loading = w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.');
const forLeads = w(
  'Only somebody who manages every team sees this button. You can read the page below it.',
  'لا يرى هذا الزر إلا من يدير كل الفرق. يمكنك قراءة ما تحته في الصفحة.',
);
const shopNumber = w('Shop number', 'رقم المتجر');
const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const lamp = w('Oak lamp', 'مصباح بلوط');

export const content = {
  channels: {
    pages: {
      channels: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'channelsWorking',
            at: 'lines',
            parts: [
              {
                rows: [
                  {
                    title: 'kindEmail',
                    note: w('help@example.com', 'help@example.com'),
                    icon: 'mail',
                    state: ['bad', 'channelAttention'],
                    at: 'mail',
                  },
                  {
                    title: 'kindWhatsapp',
                    note: shopNumber,
                    icon: 'phone',
                    state: ['wait', 'checkPending'],
                    at: 'number',
                  },
                ],
              },
              { text: 'channelReconnect', quiet: true, when: 'seen', at: 'why' },
            ],
          },
          {
            card: 'channelsMore',
            at: 'more',
            parts: [
              {
                rows: [
                  { title: 'kindTelegram', icon: 'send', state: ['plain', 'channelNone'], at: 'telegram' },
                  { title: 'kindTiktok', icon: 'play', state: ['plain', 'tiktokOff'], at: 'tiktok' },
                ],
              },
            ],
          },
        ],
      },
      line: {
        title: 'kindWhatsapp',
        nav: 'settings',
        blocks: [
          {
            card: shopNumber,
            end: ['good', 'channelConnected'],
            at: 'folds',
            parts: [
              {
                rows: [
                  {
                    title: w('Live check', 'التحقق الفعلي'),
                    note: w('0 of 6 steps', '0 من 6 خطوات'),
                    icon: 'phone',
                    at: 'live',
                  },
                  { title: 'numberTitle', icon: 'mobile', at: 'usage' },
                  { title: 'channelDetails', icon: 'dials', at: 'details' },
                  { title: 'accessTitle', icon: 'shield', at: 'access' },
                ],
              },
            ],
          },
        ],
      },
      access: {
        title: 'accessTitle',
        nav: 'settings',
        blocks: [
          { field: 'accessOwner', value: w('Huda', 'هدى') },
          {
            choice: 'accessState',
            chosen: 'approval',
            at: 'state',
            options: [
              { at: 'submitted', label: 'approvalSubmitted' },
              { at: 'approved', label: 'approvalApproved' },
              { at: 'refused', label: 'approvalRefused' },
            ],
          },
          { state: ['good', 'saved'], when: 'done' },
          { button: 'saveAccess', main: true, at: 'save', unless: 'done' },
        ],
      },
    },
    start: { page: 'channels' },
    scenes: [
      {
        say: w(
          'Every number, page and mailbox that customers can write to stands under “{channelsWorking}”.',
          'كل رقم وصفحة وبريد يستطيع العملاء مراسلتك عليه موجود تحت «{channelsWorking}».',
        ),
        look: 'lines',
      },
      {
        say: w(
          'A line with a problem comes first. “{channelAttention}” means that messages may not arrive.',
          'القناة التي فيها مشكلة تظهر أولًا. «{channelAttention}» تعني أن الرسائل قد لا تصل.',
        ),
        look: 'mail',
      },
      {
        say: w(
          '“{checkPending}” means that nobody has tried the line from a real phone yet. It works meanwhile. Open it.',
          '«{checkPending}» تعني أن أحدًا لم يجرّب القناة من هاتف حقيقي بعد. هي تعمل في هذه الأثناء. افتحها.',
        ),
        press: 'number',
        then: { page: 'line' },
      },
      {
        say: w(
          'Here you test the line, name it, choose its team and note how far the approval of the provider is.',
          'هنا تختبر القناة وتسميها وتختار فريقها وتسجّل إلى أين وصلت موافقة المزود.',
        ),
        look: 'folds',
      },
      {
        say: w(
          'Further down you add another line. TikTok stays off, because TikTok has not approved this service.',
          'في الأسفل تضيف قناة أخرى. تبقى قناة تيك توك متوقفة لأن تيك توك لم توافق على هذه الخدمة.',
        ),
        show: { page: 'channels' },
        look: 'more',
      },
    ],
    practice: {
      start: { page: 'channels', approval: 'submitted' },
      tasks: [
        {
          ask: w('One line may be missing messages. Open it.', 'إحدى القنوات قد تفوتها رسائل. افتحها.'),
          press: 'mail',
          hint: w('It is the first line, with the red state.', 'هي القناة الأولى ذات الحالة الحمراء.'),
          then: { seen: true },
        },
        {
          ask: w('Meta approved WhatsApp today. Open that line.', 'وافقت ميتا على واتساب اليوم. افتح قناته.'),
          press: 'number',
          hint: w('Look for the shop number.', 'ابحث عن رقم المتجر.'),
          then: { page: 'line' },
        },
        {
          ask: w('Open the part about the approval.', 'افتح الجزء الخاص بالموافقة.'),
          press: 'access',
          hint: w('It is the last line, with a shield.', 'هو السطر الأخير، وبجانبه درع.'),
          then: { page: 'access' },
        },
        {
          ask: w('Choose that Meta has approved it.', 'اختر أن ميتا وافقت عليه.'),
          press: 'approved',
          hint: w('The three answers stand under “{accessState}”.', 'الإجابات الثلاث تحت «{accessState}».'),
          then: { approval: 'approved' },
        },
        {
          ask: w('Save it.', 'احفظ ذلك.'),
          press: 'save',
          hint: w('The button is under the answers.', 'الزر تحت الإجابات.'),
          then: { done: true },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{channelsWorking}',
          say: w(
            'Look for a line that needs attention. Nothing red here means that messages come in.',
            'ابحث عن قناة تحتاج إلى مراجعة. إن لم تجد لونًا أحمر فالرسائل تصل.',
          ),
          wait: w(
            'Your lines appear here once you connect the first one.',
            'تظهر قنواتك هنا بعد ربط أول قناة.',
          ),
        },
        {
          at: '{accessTitle}',
          say: w(
            'Note here who looks after the line and whether the provider has approved it. It is a note and changes nothing at the provider.',
            'سجّل هنا من يهتم بالقناة وهل وافق عليها المزود. هذه ملاحظة لا تغيّر شيئًا لدى المزود.',
          ),
          wait: loading,
        },
      ],
    },
  },
  whatsapp: {
    pages: {
      channels: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'kindWhatsapp',
            at: 'card',
            parts: [
              { text: w('An owner connects a number here.', 'يربط المالك الرقم من هنا.'), quiet: true },
              { button: 'waConnect', main: true, at: 'connect' },
              { button: 'waKeys', icon: 'plus', at: 'keys' },
            ],
          },
          { card: 'phoneStays', at: 'stay', parts: [{ text: 'phoneStaysList' }] },
        ],
      },
      sign: {
        title: 'waTitle',
        nav: 'settings',
        blocks: [
          {
            choice: 'numberQuestion',
            chosen: 'usage',
            at: 'question',
            options: [
              { at: 'stays', label: 'numberStays' },
              { at: 'moves', label: 'numberMoves' },
              { at: 'unused', label: 'numberUnused' },
            ],
          },
          { text: 'numberStaysHint', quiet: true, when: 'side', at: 'side' },
          {
            card: null,
            at: 'warning',
            when: 'leaves',
            parts: [
              { text: 'numberMovesHint' },
              { field: 'numberApprover', value: w('Huda', 'هدى') },
              { toggle: 'numberAgreed', on: 'agreed', at: 'agree' },
            ],
          },
          { button: 'waStart', main: true, at: 'start', unless: 'leaves' },
          { text: 'waBill', quiet: true, at: 'bill', unless: 'leaves' },
        ],
      },
      done: {
        title: 'waTitle',
        nav: 'settings',
        blocks: [
          { state: ['good', 'linkStepDone'], at: 'linked' },
          { rows: [{ title: shopNumber, note: 'kindWhatsapp', icon: 'phone', at: 'number' }] },
          { text: 'waBill', at: 'bill' },
        ],
      },
    },
    start: { page: 'channels' },
    scenes: [
      {
        say: w(
          '“{waConnect}” opens a short sign-in. The button below it is for keys that Meta already gave you.',
          '«{waConnect}» يفتح تسجيل دخول قصيرًا. الزر الذي تحته لمن أعطته ميتا المفاتيح من قبل.',
        ),
        press: 'connect',
        then: { page: 'sign' },
      },
      {
        say: w(
          'Does your team answer in the WhatsApp Business app? Choose the first line. The phone and this service then work side by side.',
          'هل يرد فريقك من تطبيق واتساب للأعمال؟ اختر السطر الأول. عندها يعمل الهاتف وهذه الخدمة معًا.',
        ),
        press: 'stays',
        then: { usage: 'stays', side: true },
      },
      {
        say: w(
          'If the number moves here, WhatsApp on that phone stops with it. Its old chats do not come along.',
          'إذا انتقل الرقم إلى هنا يتوقف واتساب على ذلك الهاتف. ولا تنتقل محادثاته القديمة.',
        ),
        show: { usage: 'moves', side: false, leaves: true },
        look: 'warning',
      },
      {
        say: w(
          'Then sign in and choose the number in the Facebook window. WhatsApp bills you directly, so add a payment method there.',
          'بعد ذلك سجّل الدخول واختر الرقم في نافذة فيسبوك. تحاسبك واتساب مباشرة، فأضف وسيلة دفع هناك.',
        ),
        show: { usage: 'stays', side: true, leaves: false },
        press: 'start',
        then: { page: 'done' },
      },
      {
        say: w(
          'Groups, calls and status updates never come here. Whoever has the phone still looks after them.',
          'لا تصل المجموعات والمكالمات والحالات إلى هنا أبدًا. يتابعها من يحمل الهاتف.',
        ),
        show: { page: 'channels' },
        look: 'stay',
      },
    ],
    practice: {
      start: { page: 'channels' },
      tasks: [
        {
          ask: w('Connect the number of the shop with Facebook.', 'اربط رقم المتجر عبر فيسبوك.'),
          press: 'connect',
          hint: w('It is the first button.', 'هو الزر الأول.'),
          then: { page: 'sign' },
        },
        {
          ask: w(
            'Omar answers in the app on his phone and wants to go on doing so. Choose what fits.',
            'يرد عمر من التطبيق على هاتفه ويريد أن يستمر. اختر ما يناسبه.',
          ),
          press: 'stays',
          hint: w(
            'Look for the line where the number stays in the app.',
            'ابحث عن السطر الذي يبقى فيه الرقم على التطبيق.',
          ),
          then: { usage: 'stays', side: true },
        },
        {
          ask: w('Now sign in.', 'الآن سجّل الدخول.'),
          press: 'start',
          hint: w('The button is below the question.', 'الزر تحت السؤال.'),
          then: { page: 'done' },
        },
      ],
    },
    check: {
      ask: w(
        'You move a number here. What happens on the phone that had it?',
        'نقلت رقمًا إلى هنا. ماذا يحدث على الهاتف الذي كان عليه؟',
      ),
      answers: [
        {
          text: w('WhatsApp on it stops working with this number.', 'يتوقف واتساب عليه عن العمل بهذا الرقم.'),
          right: true,
          because: w(
            'So agree on it with whoever answers there, and back up the chats first.',
            'لذلك اتفق أولًا مع من يرد منه، وانسخ المحادثات احتياطيًا.',
          ),
        },
        {
          text: w('Nothing. Both go on working.', 'لا شيء. يعمل الاثنان معًا.'),
          because: w(
            'That is so only when you choose that the number stays in the app.',
            'هذا يحدث فقط إذا اخترت بقاء الرقم على التطبيق.',
          ),
        },
        {
          text: w('Its old chats move here.', 'تنتقل محادثاته القديمة إلى هنا.'),
          because: w(
            'Old chats do not come along. Without a backup they are lost on the phone too.',
            'لا تنتقل المحادثات القديمة. ودون نسخة احتياطية تضيع من الهاتف أيضًا.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{phoneStays}',
          say: w(
            'Read this list with whoever has the phone, before you connect it.',
            'اقرأ هذه القائمة مع من يحمل الهاتف قبل الربط.',
          ),
          wait: loading,
        },
        {
          at: '{numberSave}',
          say: w(
            'Under “{numberTitle}” you change how a connected number is used. Read the warning there before you save.',
            'تحت «{numberTitle}» تغيّر طريقة استخدام الرقم المربوط. اقرأ التنبيه هناك قبل الحفظ.',
          ),
          wait: w('This appears once a number is connected.', 'يظهر هذا بعد ربط رقم.'),
        },
        {
          at: '{waConnect}',
          say: w(
            'This starts the real sign-in. Begin only when you know whether the number stays on its phone.',
            'يبدأ هذا تسجيل الدخول الفعلي. لا تبدأ إلا بعد أن تقرر هل يبقى الرقم على هاتفه.',
          ),
          wait: w(
            'Your service has no Facebook sign-in for numbers. Use “{waKeys}” instead.',
            'لا يتوفر في خدمتك ربط الأرقام عبر فيسبوك. استخدم «{waKeys}» بدلًا منه.',
          ),
        },
      ],
    },
  },
  messenger: {
    pages: {
      channels: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'kindMessenger',
            at: 'page',
            parts: [
              { state: ['plain', 'channelNone'], unless: 'linked' },
              {
                rows: [
                  {
                    title: w('Noor Home', 'نور هوم'),
                    icon: 'chat',
                    state: ['good', 'channelConnected'],
                    at: 'noorline',
                  },
                ],
                when: 'linked',
              },
              { button: 'pageConnect', main: true, at: 'connect' },
            ],
          },
          {
            card: 'kindInstagram',
            at: 'instagram',
            parts: [
              { text: 'instagramHelp', quiet: true, unless: 'linked' },
              {
                rows: [
                  {
                    title: w('@noorhome', '@noorhome'),
                    note: w('Through the Page Noor Home', 'عبر صفحة نور هوم'),
                    icon: 'image',
                    state: ['good', 'channelConnected'],
                  },
                ],
                when: 'linked',
              },
            ],
          },
        ],
      },
      sign: {
        title: 'pageTitle',
        nav: 'settings',
        blocks: [
          { text: 'pageIntro', at: 'intro' },
          { button: 'waStart', main: true, at: 'start' },
          { text: 'pageInstagram', quiet: true },
        ],
      },
      choose: {
        title: 'pageTitle',
        nav: 'settings',
        blocks: [
          { heading: 'pageChoose' },
          {
            at: 'pages',
            rows: [
              {
                title: w('Noor Home', 'نور هوم'),
                note: w('With Instagram: @noorhome', 'معها إنستغرام: @noorhome'),
                icon: 'flag',
                at: 'noor',
                unless: 'chosen',
              },
              {
                title: w('Noor Home', 'نور هوم'),
                note: w('With Instagram: @noorhome', 'معها إنستغرام: @noorhome'),
                icon: 'flag',
                state: ['good', w('Chosen', 'مختارة')],
                at: 'noorchosen',
                when: 'chosen',
              },
              {
                title: w('Noor Home old page', 'صفحة نور هوم القديمة'),
                note: 'pageNoInstagram',
                icon: 'flag',
                at: 'old',
              },
              {
                title: w('Garden Corner', 'ركن الحديقة'),
                note: 'pageTaken',
                icon: 'lock',
                at: 'taken',
              },
            ],
          },
          { button: 'pageGo', main: true, at: 'go' },
        ],
      },
    },
    start: { page: 'channels' },
    scenes: [
      {
        say: w(
          'Instagram comes with the Facebook Page it is linked to. So you connect the Page, and both are ready.',
          'يأتي إنستغرام مع صفحة فيسبوك المرتبط بها. لذلك تربط الصفحة فتجهز القناتان.',
        ),
        look: 'instagram',
      },
      {
        say: w(
          'Press “{pageConnect}”. Only an owner can do this.',
          'اضغط «{pageConnect}». هذا متاح للمالك فقط.',
        ),
        press: 'connect',
        then: { page: 'sign' },
      },
      {
        say: w(
          'Sign in as someone who manages the Page, and allow everything that Facebook asks for. A missing permission stops messages.',
          'سجّل الدخول بحساب يدير الصفحة، واسمح بكل ما يطلبه فيسبوك. الصلاحية الناقصة توقف الرسائل.',
        ),
        press: 'start',
        look: 'intro',
        then: { page: 'choose' },
      },
      {
        say: w(
          'Your Pages appear. Choose the one that customers write to. A Page of another business here cannot be chosen.',
          'تظهر صفحاتك. اختر التي يكتب إليها العملاء. لا يمكن اختيار صفحة تخص نشاطًا آخر هنا.',
        ),
        press: 'noor',
        look: 'pages',
        then: { chosen: true },
      },
      {
        say: w(
          '“{pageGo}” finishes it in about a minute. For a second Page, go through the same steps again.',
          '«{pageGo}» ينهي الربط في نحو دقيقة. لصفحة ثانية، كرّر الخطوات نفسها.',
        ),
        press: 'go',
        then: { page: 'channels', linked: true },
      },
    ],
    practice: {
      start: { page: 'channels' },
      tasks: [
        {
          ask: w('Start with the Facebook Page of the shop.', 'ابدأ بصفحة فيسبوك الخاصة بالمتجر.'),
          press: 'connect',
          hint: w('The button is in the first card.', 'الزر في البطاقة الأولى.'),
          then: { page: 'sign' },
        },
        {
          ask: w('Open the Facebook window.', 'افتح نافذة فيسبوك.'),
          press: 'start',
          hint: w('The button is under the text.', 'الزر تحت النص.'),
          then: { page: 'choose' },
        },
        {
          ask: w('Choose the Page that brings Instagram along.', 'اختر الصفحة التي يأتي معها إنستغرام.'),
          press: 'noor',
          hint: w('Read the small line under each name.', 'اقرأ السطر الصغير تحت كل اسم.'),
          then: { chosen: true },
        },
        {
          ask: w('Connect it.', 'اربطها.'),
          press: 'go',
          hint: w('The button is under the list.', 'الزر تحت القائمة.'),
          then: { page: 'channels', linked: true },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{pageConnect}',
          say: w(
            'This opens the sign-in for a Page. Have the Facebook account ready that manages it.',
            'يفتح هذا تسجيل الدخول لصفحة. جهّز حساب فيسبوك الذي يديرها.',
          ),
          wait: w(
            'Meta has to allow the Facebook sign-in for your service first. The Messenger card says what is missing.',
            'يجب أن تسمح ميتا أولًا لخدمتك بتسجيل الدخول عبر فيسبوك. توضح بطاقة ماسنجر ما ينقص.',
          ),
        },
      ],
    },
  },
  'email-channel': {
    pages: {
      channels: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'kindEmail',
            at: 'card',
            parts: [
              { state: ['plain', 'channelNone'] },
              { button: w('Connect Email', 'ربط البريد الإلكتروني'), icon: 'mail', at: 'open' },
            ],
          },
          {
            rows: [{ title: 'kindTelegram', icon: 'send', state: ['plain', 'channelNone'], at: 'telegram' }],
          },
        ],
      },
      form: {
        title: 'kindEmail',
        nav: 'settings',
        blocks: [
          { field: 'mailAddress', fill: 'address', at: 'address', unless: 'lower' },
          {
            sides: [
              [{ field: 'mailIncoming', fill: 'incoming' }],
              [{ field: 'mailOutgoing', fill: 'outgoing' }],
            ],
            at: 'servers',
          },
          { field: 'mailPassword', fill: 'secret', at: 'password' },
          { button: w('Connect Email', 'ربط البريد الإلكتروني'), main: true, at: 'connect' },
        ],
      },
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          {
            at: 'list',
            rows: [
              {
                title: sara,
                person: true,
                note: 'kindEmail',
                end: { time: '10:05' },
                state: ['wait', w('New', 'جديدة')],
                at: 'sara',
              },
              { title: karim, person: true, note: 'kindWhatsapp', end: { time: '09:48' } },
              { title: mona, person: true, note: 'kindInstagram', end: { time: '09:30' } },
            ],
          },
        ],
      },
      line: {
        title: 'kindEmail',
        nav: 'settings',
        blocks: [
          {
            rows: [
              {
                title: w('help@example.com', 'help@example.com'),
                icon: 'mail',
                state: ['good', 'channelConnected'],
                at: 'mailbox',
              },
            ],
          },
          { text: 'mailHelp', quiet: true, at: 'help' },
        ],
      },
    },
    start: { page: 'form' },
    scenes: [
      {
        say: w(
          'Write the address that customers use. An owner connects each mailbox once.',
          'اكتب العنوان الذي يراسلك عليه العملاء. يربط المالك كل بريد مرة واحدة.',
        ),
        show: { address: 'help@example.com' },
        look: 'address',
      },
      {
        say: w(
          'Your mail provider tells you one server for incoming mail and one for outgoing mail.',
          'يعطيك مزود البريد خادمًا للبريد الوارد وخادمًا للبريد الصادر.',
        ),
        show: { incoming: 'imap.example.com : 993', outgoing: 'smtp.example.com : 587' },
        look: 'servers',
      },
      {
        say: w(
          'Use an app password if your provider has one. Gmail asks for it. A Microsoft 365 mailbox cannot be connected.',
          'استخدم كلمة مرور للتطبيقات إن وفرها المزود، وGmail يطلبها. لا يمكن ربط بريد Microsoft 365.',
        ),
        show: { lower: true, secret: '••••••••••••' },
        look: 'password',
      },
      {
        say: w(
          'Press connect. From now on each new mail stands in the inbox beside the other chats.',
          'اضغط زر الربط. من الآن يظهر كل بريد جديد في الوارد بجانب بقية المحادثات.',
        ),
        press: 'connect',
        then: { page: 'inbox' },
      },
      {
        say: w(
          'Did the password of the mailbox change? Connect the same address again. Its conversations stay.',
          'هل تغيّرت كلمة مرور البريد؟ اربط العنوان نفسه مرة أخرى. تبقى محادثاته كما هي.',
        ),
        show: { page: 'line' },
        look: 'mailbox',
      },
    ],
    practice: {
      start: {
        page: 'channels',
        lower: true,
        address: 'help@example.com',
        incoming: 'imap.example.com : 993',
        outgoing: 'smtp.example.com : 587',
      },
      tasks: [
        {
          ask: w('Open the form for a mailbox.', 'افتح نموذج ربط البريد.'),
          press: 'open',
          hint: w('The button is in the email card.', 'الزر في بطاقة البريد الإلكتروني.'),
          then: { page: 'form' },
        },
        {
          ask: w(
            'The servers are filled in. Write a made-up app password, then connect.',
            'بيانات الخوادم مكتوبة. اكتب كلمة مرور وهمية ثم اربط البريد.',
          ),
          press: 'connect',
          into: 'secret',
          writes: w('Write any letters as the password first.', 'اكتب أي حروف في كلمة المرور أولًا.'),
          hint: w('The password box is under the two servers.', 'خانة كلمة المرور تحت الخادمين.'),
          then: { page: 'inbox' },
        },
        {
          ask: w('A mail has come in. Open it.', 'وصل بريد. افتحه.'),
          press: 'sara',
          hint: w('The small line says how each customer wrote.', 'يوضح السطر الصغير من أين كتب كل عميل.'),
          then: { page: 'line' },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{mailAddress}',
          say: w(
            'Begin with the address, then fill in what your provider gave you. The password is not shown again.',
            'ابدأ بالعنوان، ثم اكتب ما أعطاك إياه المزود. لا تظهر كلمة المرور مرة أخرى.',
          ),
          wait: w('Open “Connect Email” in the email card.', 'افتح «ربط البريد الإلكتروني» في بطاقة البريد.'),
        },
      ],
    },
  },
  'web-telegram': {
    pages: {
      web: {
        title: 'kindWeb',
        nav: 'settings',
        blocks: [
          { field: 'siteAddress', fill: 'address', at: 'address' },
          { field: 'siteGreeting', value: w('Hello. How can we help?', 'أهلًا. كيف نساعدك؟'), at: 'greeting' },
          {
            button: w('Connect Website chat', 'ربط محادثة الموقع'),
            main: true,
            at: 'connect',
            unless: 'code',
          },
          {
            card: 'channelCodeTitle',
            at: 'code',
            when: 'code',
            parts: [
              { text: 'webCode', quiet: true },
              { drop: w('example.com/chat.js', 'example.com/chat.js'), icon: 'code' },
            ],
          },
        ],
      },
      site: {
        title: w('Noor Home', 'نور هوم'),
        frame: 'customer',
        blocks: [
          { message: w('Hello. How can we help?', 'أهلًا. كيف نساعدك؟'), from: 'team', at: 'hello' },
          {
            message: w('Is the oak lamp in stock?', 'هل مصباح البلوط متوفر؟'),
            from: 'customer',
            at: 'asked',
          },
        ],
      },
      telegram: {
        title: 'kindTelegram',
        nav: 'settings',
        blocks: [
          { text: 'telegramHelp', at: 'help' },
          { field: 'telegramToken', fill: 'token', at: 'token' },
          { button: w('Connect Telegram', 'ربط تيليغرام'), main: true, at: 'join' },
          { button: 'cancel', at: 'cancel' },
        ],
      },
      bot: {
        title: 'kindTelegram',
        nav: 'settings',
        blocks: [
          {
            rows: [
              {
                title: w('@noorhomebot', '@noorhomebot'),
                icon: 'send',
                state: ['good', 'channelConnected'],
                at: 'bot',
              },
            ],
          },
          { card: 'telegramRenew', at: 'renew', parts: [{ text: 'telegramRenewHelp', quiet: true }] },
        ],
      },
    },
    start: { page: 'web', address: 'www.example.com' },
    scenes: [
      {
        say: w(
          'For website chat, an owner writes the address of the website and a greeting, then connects it.',
          'لمحادثة الموقع يكتب المالك عنوان الموقع وعبارة ترحيب، ثم يربطها.',
        ),
        press: 'connect',
        look: 'address',
        then: { code: true },
      },
      {
        say: w(
          'You get a code. Give it to whoever looks after your website. The chat box appears once it is there.',
          'تحصل على رمز. أعطه لمن يدير موقعك. يظهر صندوق المحادثة بعد إضافته.',
        ),
        look: 'code',
      },
      {
        say: w(
          'A visitor reads your greeting and writes. The question comes to your inbox like any other chat.',
          'يقرأ الزائر ترحيبك ويكتب. يصل سؤاله إلى الوارد مثل أي محادثة.',
        ),
        show: { page: 'site' },
        look: 'asked',
      },
      {
        say: w(
          'For Telegram, make a bot with BotFather inside Telegram. Paste the token it gives you, and connect.',
          'لتيليغرام، أنشئ بوتًا عبر BotFather داخل تيليغرام. الصق الرمز الذي يعطيك إياه ثم اربط.',
        ),
        show: { page: 'telegram', token: '12345:EXAMPLE' },
        press: 'join',
        look: 'token',
        then: { page: 'bot' },
      },
      {
        say: w(
          'If you make a new token for the same bot, use “{telegramRenew}”. Its chats stay here.',
          'إذا أنشأت رمزًا جديدًا للبوت نفسه، فاستخدم «{telegramRenew}». تبقى محادثاته هنا.',
        ),
        look: 'renew',
      },
    ],
    practice: {
      start: { page: 'web' },
      tasks: [
        {
          ask: w(
            'Write www.example.com as the address, then connect.',
            'اكتب www.example.com عنوانًا ثم اربط.',
          ),
          press: 'connect',
          into: 'address',
          writes: w('Write the address of the website first.', 'اكتب عنوان الموقع أولًا.'),
          hint: w('The button is under the greeting.', 'الزر تحت عبارة الترحيب.'),
          then: { page: 'telegram' },
        },
        {
          ask: w(
            'Now Telegram. Write a made-up token, then connect.',
            'الآن تيليغرام. اكتب رمزًا وهميًا ثم اربط.',
          ),
          press: 'join',
          into: 'token',
          writes: w('Write any letters as the token first.', 'اكتب أي حروف في خانة الرمز أولًا.'),
          hint: w('The button is under the token.', 'الزر تحت الرمز.'),
          then: { page: 'bot' },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{telegramToken}',
          say: w(
            'Paste the token of your bot here. Keep it private, because it opens the bot.',
            'الصق رمز البوت هنا. لا تشاركه مع أحد، فهو يفتح البوت.',
          ),
          wait: w('Open “Connect Telegram” in the Telegram card.', 'افتح «ربط تيليغرام» في بطاقة تيليغرام.'),
        },
        {
          at: '{channelCodeTitle}',
          say: w(
            'Copy the code from here for whoever looks after your website.',
            'انسخ الرمز من هنا لمن يدير موقعك.',
          ),
          wait: w('The code appears once website chat is connected.', 'يظهر الرمز بعد ربط محادثة الموقع.'),
        },
      ],
    },
  },
  'live-check': {
    pages: {
      line: {
        title: 'kindWhatsapp',
        nav: 'settings',
        blocks: [
          {
            card: shopNumber,
            end: ['wait', 'checkPending'],
            at: 'card',
            unless: 'proven',
            parts: [
              {
                rows: [
                  {
                    title: w('Live check', 'التحقق الفعلي'),
                    note: w('0 of 6 steps', '0 من 6 خطوات'),
                    icon: 'phone',
                    at: 'open',
                  },
                ],
              },
              { text: 'checkFree', quiet: true, at: 'free' },
            ],
          },
          {
            card: shopNumber,
            end: ['good', 'checkProven'],
            at: 'proof',
            when: 'proven',
            parts: [
              { text: w('Every step was seen to work.', 'شوهدت كل الخطوات وهي تعمل.') },
              { button: 'checkRestart', icon: 'undo', at: 'again' },
            ],
          },
        ],
      },
      steps: {
        title: w('Live check', 'التحقق الفعلي'),
        nav: 'settings',
        blocks: [
          {
            at: 'steps',
            rows: [
              { title: 'stepInTitle', icon: 'reply', state: ['plain', 'checkPending'], unless: 'first' },
              { title: 'stepInTitle', icon: 'reply', state: ['good', 'checkWorked'], when: 'first' },
              { title: 'stepTextTitle', icon: 'send', state: ['plain', 'checkPending'], unless: 'second' },
              { title: 'stepTextTitle', icon: 'send', state: ['good', 'checkWorked'], when: 'second' },
              { title: 'stepImageTitle', icon: 'image', state: ['plain', 'checkPending'], unless: 'third' },
              { title: 'stepImageTitle', icon: 'image', state: ['bad', 'checkBroke'], when: 'third' },
            ],
          },
          {
            card: 'checkWrite',
            at: 'write',
            unless: 'first',
            parts: [
              { text: w('Seen here at 10:05.', 'ظهر هنا الساعة 10:05.'), quiet: true, when: 'arrived' },
              { text: 'stepInHow', quiet: true, unless: 'arrived' },
              {
                line: [
                  { button: 'checkWorked', main: true, at: 'worked' },
                  { button: 'checkBroke', at: 'broke' },
                ],
              },
            ],
          },
          {
            card: 'checkWrite',
            at: 'write',
            when: 'first',
            unless: 'third',
            parts: [
              { text: 'stepTextHow', quiet: true, unless: 'second' },
              { text: 'stepImageHow', quiet: true, when: 'second' },
              { field: 'checkNoteLabel', fill: 'why', when: 'second', at: 'why' },
              {
                line: [
                  { button: 'checkWorked', main: true, at: 'worked' },
                  { button: 'checkBroke', at: 'broke' },
                ],
              },
            ],
          },
        ],
      },
      phone: {
        title: w('Noor Home', 'نور هوم'),
        frame: 'phone',
        blocks: [
          {
            message: w('Hello, this is a test.', 'أهلًا، هذه تجربة.'),
            from: 'team',
            meta: { time: '10:05' },
            at: 'test',
          },
        ],
      },
    },
    start: { page: 'line' },
    scenes: [
      {
        say: w(
          'A new line says “{checkPending}”. Six small steps prove that it works. Website chat has five.',
          'القناة الجديدة تقول «{checkPending}». ست خطوات صغيرة تثبت أنها تعمل، ولمحادثة الموقع خمس.',
        ),
        press: 'open',
        look: 'card',
        then: { page: 'steps' },
      },
      {
        say: w(
          'Take a real phone that has nothing to do with this service. Write to your line from it.',
          'خذ هاتفًا حقيقيًا لا علاقة له بهذه الخدمة. اكتب منه إلى قناتك.',
        ),
        show: { page: 'phone' },
        look: 'test',
      },
      {
        say: w(
          'The step says that the message was seen here. Only then can you press “{checkWorked}”.',
          'تقول الخطوة إن الرسالة ظهرت هنا. عندها فقط يمكنك أن تضغط «{checkWorked}».',
        ),
        show: { page: 'steps', arrived: true },
        press: 'worked',
        look: 'write',
        then: { first: true },
      },
      {
        say: w(
          'Something did not arrive? Write what you saw, without the name of a customer, and press “{checkBroke}”.',
          'لم يصل شيء؟ اكتب ما رأيته دون اسم أي عميل، ثم اضغط «{checkBroke}».',
        ),
        show: { second: true, why: w('The picture stays grey.', 'تبقى الصورة رمادية.') },
        press: 'broke',
        look: 'write',
        then: { third: true },
      },
      {
        say: w(
          'After the last step the line says “{checkProven}”. If something changes later, begin again with “{checkRestart}”.',
          'بعد آخر خطوة تقول القناة «{checkProven}». إذا تغيّر شيء لاحقًا فابدأ من جديد بزر «{checkRestart}».',
        ),
        show: { page: 'line', proven: true },
        look: 'proof',
      },
    ],
    practice: {
      start: { page: 'steps', first: true },
      tasks: [
        {
          ask: w('Your reply reached the phone. Write that down.', 'وصل ردك إلى الهاتف. سجّل ذلك.'),
          press: 'worked',
          hint: w('The two buttons are under “{checkWrite}”.', 'الزران تحت «{checkWrite}».'),
          then: { second: true },
        },
        {
          ask: w(
            'The picture did not open on the phone. Write what you saw, then say so.',
            'لم تُفتح الصورة على الهاتف. اكتب ما رأيته ثم سجّل النتيجة.',
          ),
          press: 'broke',
          into: 'why',
          writes: w('Write a short note first.', 'اكتب ملاحظة قصيرة أولًا.'),
          hint: w(
            'This step did not work. Choose the second button.',
            'لم تنجح هذه الخطوة. اختر الزر الثاني.',
          ),
          then: { third: true },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{checkTitle}',
          say: w(
            'Open the check of this line. You need a second phone for it.',
            'افتح التحقق من هذه القناة. تحتاج إلى هاتف ثانٍ.',
          ),
          wait: w(
            'Every connected line that is not proven yet has this check. Connect a line first.',
            'كل قناة مربوطة لم تثبت بعد لها هذا التحقق. اربط قناة أولًا.',
          ),
        },
        {
          at: '{checkWorked}',
          say: w(
            'Press this only after you saw it on the phone yourself.',
            'لا تضغط هذا إلا بعد أن ترى النتيجة على الهاتف بنفسك.',
          ),
          wait: w('Open one of the steps. The button is inside it.', 'افتح إحدى الخطوات. الزر بداخلها.'),
        },
      ],
    },
  },
  'old-chats': {
    pages: {
      line: {
        title: 'kindWhatsapp',
        nav: 'settings',
        blocks: [
          {
            card: 'historyTitle',
            at: 'card',
            unless: 'asked',
            parts: [
              { text: 'historyHelp', quiet: true, at: 'help' },
              { toggle: 'historyAgree', on: 'agreed', at: 'agree' },
              { button: 'historyStart', icon: 'download', main: true, at: 'import' },
            ],
          },
          {
            card: 'historyTitle',
            at: 'running',
            when: 'asked',
            parts: [
              { text: 'historyRequested' },
              {
                bars: [
                  { label: w('Imported', 'المستورد'), value: { percent: 40 }, size: 0.4, at: 'progress' },
                ],
              },
            ],
          },
        ],
      },
      late: {
        title: 'kindWhatsapp',
        nav: 'settings',
        blocks: [{ card: 'historyTitle', at: 'late', parts: [{ text: 'historyLate' }] }],
      },
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            message: w('Does the desk come in white?', 'هل يتوفر المكتب باللون الأبيض؟'),
            from: 'customer',
            meta: { date: '2025-09-14' },
            at: 'old',
          },
          {
            message: w('Yes, from next week.', 'نعم، ابتداءً من الأسبوع القادم.'),
            from: 'team',
            meta: { date: '2025-09-14' },
          },
        ],
      },
    },
    start: { page: 'line' },
    scenes: [
      {
        say: w(
          'WhatsApp can hand over up to six months of chats. You can ask once, in the first 24 hours after you connect.',
          'يستطيع واتساب تسليم محادثات حتى ستة أشهر مضت. تطلبها مرة واحدة خلال أول 24 ساعة بعد الربط.',
        ),
        look: 'help',
      },
      {
        say: w(
          'First tick that you may bring these messages in. Nothing starts without it.',
          'أولًا أكّد أنه يحق لك نقل هذه الرسائل. لا يبدأ شيء دون ذلك.',
        ),
        press: 'agree',
        then: { agreed: true },
      },
      {
        say: w(
          'Press “{historyStart}”. The first chats can take a few minutes.',
          'اضغط «{historyStart}». قد تستغرق المحادثات الأولى بضع دقائق.',
        ),
        press: 'import',
        then: { asked: true },
      },
      {
        say: w(
          'Old messages stand in the chat with their own dates. They start no alerts, no replies and no sales. Group chats do not come.',
          'تظهر الرسائل القديمة في المحادثة بتواريخها. لا تطلق تنبيهات ولا ردودًا ولا مبيعات. ولا تأتي محادثات المجموعات.',
        ),
        show: { page: 'chat' },
        look: 'old',
      },
      {
        say: w(
          'After 24 hours the request is closed. You would have to connect the number again to ask.',
          'بعد 24 ساعة يُغلق باب الطلب. عليك أن تعيد ربط الرقم لتطلب من جديد.',
        ),
        show: { page: 'late' },
        look: 'late',
      },
    ],
    practice: {
      start: { page: 'line' },
      tasks: [
        {
          ask: w(
            'You connected the number an hour ago. Confirm that you may bring the messages in.',
            'ربطت الرقم قبل ساعة. أكّد أنه يحق لك نقل الرسائل.',
          ),
          press: 'agree',
          hint: w('The switch is above the button.', 'المفتاح فوق الزر.'),
          then: { agreed: true },
        },
        {
          ask: w('Now ask for the chats.', 'الآن اطلب المحادثات.'),
          press: 'import',
          hint: w('The button is under the switch.', 'الزر تحت المفتاح.'),
          then: { asked: true },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{historyTitle}',
          say: w(
            'Open this on the day you connect a number. WhatsApp takes the request once.',
            'افتح هذا يوم ربط الرقم. يقبل واتساب الطلب مرة واحدة.',
          ),
          wait: w(
            'This stands under a connected WhatsApp number. Connect one first.',
            'يظهر هذا تحت رقم واتساب مربوط. اربط رقمًا أولًا.',
          ),
        },
      ],
    },
  },
  'channel-voice': {
    pages: {
      line: {
        title: 'kindEmail',
        nav: 'settings',
        blocks: [
          {
            card: w('help@example.com', 'help@example.com'),
            end: ['good', 'channelConnected'],
            parts: [{ rows: [{ title: 'channelDetails', icon: 'dials', at: 'open' }] }],
          },
        ],
      },
      details: {
        title: 'channelDetails',
        nav: 'settings',
        blocks: [
          { field: 'channelName', value: w('Shop mail', 'بريد المتجر'), at: 'name' },
          {
            choice: 'channelTeam',
            chosen: 'team',
            at: 'teams',
            options: [
              { at: 'none', label: 'noTeam' },
              { at: 'sales', label: w('Sales', 'المبيعات') },
              { at: 'delivery', label: w('Delivery', 'التوصيل') },
            ],
          },
          { field: 'mailSignature', fill: 'signature', at: 'signature' },
          { state: ['good', 'saved'], when: 'done', at: 'done' },
          {
            unless: 'done',
            line: [
              { button: 'saveChannel', main: true, at: 'save' },
              { button: 'removeChannel', danger: true, at: 'remove' },
            ],
          },
          {
            ask: 'removeChannel',
            when: 'removing',
            at: 'sure',
            parts: [
              { text: 'removeChannelConfirm' },
              {
                line: [
                  { button: 'cancel', at: 'keep' },
                  { button: 'removeChannel', danger: true, at: 'gone' },
                ],
              },
            ],
          },
        ],
      },
      letter: {
        title: w('Mail from Noor Home', 'بريد من نور هوم'),
        frame: 'customer',
        blocks: [
          {
            card: null,
            at: 'letter',
            parts: [
              { text: w('Your lamp leaves today.', 'يخرج مصباحك اليوم.') },
              { text: w('Omar', 'عمر') },
              {
                text: w('Noor Home, open daily until 8', 'نور هوم، يوميًا حتى الثامنة'),
                quiet: true,
                at: 'under',
              },
            ],
          },
        ],
      },
      web: {
        title: 'kindWeb',
        nav: 'settings',
        blocks: [
          {
            field: 'siteGreeting',
            value: w('Hello. Ask us about any lamp.', 'أهلًا. اسألنا عن أي مصباح.'),
            tall: true,
            at: 'greeting',
          },
          { button: 'greetingSave', main: true, at: 'greet' },
        ],
      },
      site: {
        title: w('Noor Home', 'نور هوم'),
        frame: 'customer',
        blocks: [
          {
            message: w('Hello. Ask us about any lamp.', 'أهلًا. اسألنا عن أي مصباح.'),
            from: 'team',
            at: 'hello',
          },
        ],
      },
    },
    start: { page: 'line', team: 'none' },
    scenes: [
      {
        say: w(
          'Under each line, “{channelDetails}” holds what is its own. An owner sets it.',
          'تحت كل قناة يضم «{channelDetails}» ما يخصها وحدها. يضبطه المالك.',
        ),
        press: 'open',
        then: { page: 'details' },
      },
      {
        say: w(
          'Give it a name that your team knows. Then choose the team that gets its new conversations.',
          'أعطها اسمًا يعرفه فريقك. ثم اختر الفريق الذي تذهب إليه محادثاتها الجديدة.',
        ),
        press: 'sales',
        look: 'teams',
        then: { team: 'sales' },
      },
      {
        say: w(
          'Email has a signature. The customer sees it under the name of the person who replied.',
          'للبريد توقيع. يراه العميل تحت اسم من كتب الرد.',
        ),
        show: { page: 'letter' },
        look: 'letter',
      },
      {
        say: w(
          'Website chat has a greeting. A visitor reads it before writing. Keep it to one or two lines.',
          'لمحادثة الموقع عبارة ترحيب. يقرؤها الزائر قبل أن يكتب. اجعلها سطرًا أو سطرين.',
        ),
        show: { page: 'web' },
        press: 'greet',
        look: 'greeting',
        then: { page: 'site' },
      },
      {
        say: w(
          'Careful with “{removeChannel}”. New messages stop at once and nobody can reply any more. Past conversations stay.',
          'انتبه إلى «{removeChannel}». تتوقف الرسائل الجديدة فورًا ولا يمكن لأحد الرد. تبقى المحادثات السابقة.',
        ),
        show: { page: 'details' },
        press: 'remove',
        then: { removing: true },
      },
    ],
    practice: {
      start: { page: 'details', team: 'sales' },
      tasks: [
        {
          ask: w(
            'This mailbox gets questions about deliveries. Choose its team.',
            'تصل إلى هذا البريد أسئلة التوصيل. اختر فريقه.',
          ),
          press: 'delivery',
          hint: w('The teams stand under the name.', 'الفرق تحت الاسم.'),
          then: { team: 'delivery' },
        },
        {
          ask: w('Write a signature for the shop, then save.', 'اكتب توقيعًا للمتجر ثم احفظ.'),
          press: 'save',
          into: 'signature',
          writes: w('Write one line as the signature first.', 'اكتب سطرًا واحدًا في خانة التوقيع أولًا.'),
          hint: w('The button is under the signature.', 'الزر تحت التوقيع.'),
          then: { done: true },
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{channelTeam}',
          say: w(
            '“{channelDetails}” holds this for each line. The team you choose gets its new conversations.',
            'تجد هذا في «{channelDetails}» تحت كل قناة. الفريق الذي تختاره يستلم محادثاتها الجديدة.',
          ),
          wait: w(
            'This stands under each connected line, once you have made a team.',
            'يظهر هذا تحت كل قناة مربوطة بعد إنشاء فريق.',
          ),
        },
        {
          at: '{saveChannel}',
          say: w(
            'Your team works with the new settings as soon as you save.',
            'يعمل فريقك بالإعدادات الجديدة فور الحفظ.',
          ),
          wait: w('Open “{channelDetails}” first.', 'افتح «{channelDetails}» أولًا.'),
        },
      ],
    },
  },
  'lost-channel': {
    pages: {
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            card: null,
            at: 'trouble',
            parts: [
              {
                rows: [
                  { title: 'trouble_channel', note: 'trouble_channel_help', icon: 'alert', at: 'alert' },
                ],
              },
            ],
          },
          { rows: [{ title: 'soFarWaiting', icon: 'inbox', end: 3, at: 'waiting' }] },
        ],
      },
      channels: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'kindWhatsapp',
            at: 'line',
            parts: [
              {
                rows: [
                  {
                    title: shopNumber,
                    icon: 'phone',
                    state: ['bad', 'channelAttention'],
                    unless: 'back',
                  },
                  { title: shopNumber, icon: 'phone', state: ['good', 'channelConnected'], when: 'back' },
                ],
              },
              { text: 'channelReconnect', quiet: true, unless: 'back' },
              { button: 'waRenew', main: true, at: 'renew', unless: 'back' },
              { button: 'waConnect', icon: 'plus', at: 'another' },
              { button: 'checkOpen', icon: 'inbox', at: 'go', when: 'back' },
            ],
          },
        ],
      },
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          {
            at: 'list',
            rows: [
              {
                title: sara,
                person: true,
                note: w('Are you open today?', 'هل المتجر مفتوح اليوم؟'),
                state: ['wait', 'soFarWaiting'],
                at: 'sara',
              },
              {
                title: karim,
                person: true,
                note: w('Your desk is ready.', 'مكتبك جاهز.'),
                state: ['bad', 'failedState'],
                at: 'karim',
              },
            ],
          },
        ],
      },
      chat: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            message: w('Your desk is ready.', 'مكتبك جاهز.'),
            from: 'team',
            meta: 'failedState',
            unless: 'resent',
          },
          {
            message: w('Your desk is ready.', 'مكتبك جاهز.'),
            from: 'team',
            meta: { time: '11:20' },
            when: 'resent',
          },
          { button: 'sendAgain', icon: 'refresh', at: 'resend', unless: 'resent' },
        ],
      },
      away: {
        title: 'kindWhatsapp',
        nav: 'settings',
        blocks: [
          { rows: [{ title: shopNumber, icon: 'phone', state: ['bad', 'channelAttention'] }] },
          { text: 'numberAway', at: 'away' },
        ],
      },
      notice: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: w('Messenger is disconnected', 'انفصلت قناة ماسنجر'),
            at: 'notice',
            parts: [
              { text: 'removalPermission' },
              { text: 'removalKept', quiet: true },
              {
                line: [
                  { button: 'removalAgain', main: true, at: 'relink' },
                  { button: 'linkMadeRead', at: 'read' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'today' },
    scenes: [
      {
        say: w(
          'When a line breaks, Today says so. Customers may still write while you see nothing.',
          'عندما تنقطع قناة تخبرك صفحة اليوم. قد يواصل العملاء الكتابة بينما لا ترى شيئًا.',
        ),
        press: 'alert',
        look: 'trouble',
        then: { page: 'channels' },
      },
      {
        say: w(
          'Connect this same line again. If you add it as a new one, its past conversations stay behind.',
          'أعد ربط هذه القناة نفسها. إذا أضفتها كقناة جديدة فلن تنتقل إليها محادثاتها السابقة.',
        ),
        press: 'renew',
        look: 'line',
        then: { back: true },
      },
      {
        say: w(
          'Wait about two minutes for what customers wrote. Answer it, and send again each reply that did not leave.',
          'انتظر نحو دقيقتين حتى يصل ما كتبه العملاء. رد عليهم، وأعد إرسال كل رد لم يخرج.',
        ),
        show: { page: 'inbox' },
        look: 'list',
      },
      {
        say: w(
          'Did somebody set up WhatsApp again on the phone? Finish that there first. The page tells you what to leave ticked.',
          'هل أعاد أحد إعداد واتساب على الهاتف؟ أكمل الإعداد هناك أولًا. توضح الصفحة أي خيار تتركه محددًا.',
        ),
        show: { page: 'away' },
        look: 'away',
      },
      {
        say: w(
          'Sometimes Meta ends the connection. A notice says why, and “{removalAgain}” starts over. Your chats are kept.',
          'أحيانًا تنهي ميتا الاتصال. يوضح إشعار السبب، ويبدأ «{removalAgain}» الربط من جديد. تبقى محادثاتك.',
        ),
        show: { page: 'notice' },
        look: 'notice',
      },
    ],
    practice: {
      start: { page: 'today' },
      tasks: [
        {
          ask: w('Today reports a broken line. Go to it.', 'تخبرك صفحة اليوم بقناة مقطوعة. انتقل إليها.'),
          press: 'alert',
          hint: w('It is the first line on the page.', 'هو السطر الأول في الصفحة.'),
          then: { page: 'channels' },
        },
        {
          ask: w('Bring the line back with all its conversations.', 'أعد القناة مع كل محادثاتها.'),
          press: 'renew',
          hint: w(
            'Do not add a new number. Sign in for this one.',
            'لا تضف رقمًا جديدًا. سجّل الدخول لهذا الرقم.',
          ),
          then: { page: 'inbox', back: true },
        },
        {
          ask: w('One reply never left. Open that chat.', 'رد واحد لم يخرج. افتح محادثته.'),
          press: 'karim',
          hint: w('Look for “{failedState}”.', 'ابحث عن «{failedState}».'),
          then: { page: 'chat' },
        },
        {
          ask: w('Send it once more.', 'أرسله مرة أخرى.'),
          press: 'resend',
          hint: w('The button is under the message.', 'الزر تحت الرسالة.'),
          then: { resent: true },
        },
      ],
    },
    check: {
      ask: w(
        'Your WhatsApp line asks for a new sign-in. What do you do?',
        'تطلب قناة واتساب تسجيل دخول جديدًا. ماذا تفعل؟',
      ),
      answers: [
        {
          text: w('I sign in again for this same line.', 'أسجّل الدخول من جديد للقناة نفسها.'),
          right: true,
          because: w(
            'The line comes back with its past conversations, and messages that waited come in.',
            'تعود القناة بمحادثاتها السابقة، وتصل الرسائل المنتظرة.',
          ),
        },
        {
          text: w('I add the number as a new line.', 'أضيف الرقم كقناة جديدة.'),
          because: w('Its past conversations would stay behind.', 'لن تنتقل إليها محادثاتها السابقة.'),
        },
        {
          text: w('I wait until it comes back.', 'أنتظر حتى تعود.'),
          because: w(
            'It does not come back alone. Messages stop until somebody signs in.',
            'لن تعود وحدها. تتوقف الرسائل حتى يسجّل أحد الدخول.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/channels',
      stops: [
        {
          at: '{channelsWorking}',
          say: w(
            'A broken line would stand first here, in red.',
            'القناة المقطوعة تظهر هنا أولًا باللون الأحمر.',
          ),
          wait: w(
            'Your lines appear here once you connect the first one.',
            'تظهر قنواتك هنا بعد ربط أول قناة.',
          ),
        },
        {
          at: '{waRenew}',
          say: w(
            'Sign in with an account that manages this line at Facebook. Its conversations stay.',
            'سجّل الدخول بحساب يدير هذه القناة لدى فيسبوك. تبقى محادثاتها.',
          ),
          wait: w(
            'This button is there only while a line needs a new sign-in. If you do not see it, there is nothing to repair.',
            'يظهر هذا الزر فقط عندما تحتاج قناة إلى تسجيل دخول جديد. إن لم تره فلا شيء يحتاج إلى إصلاح.',
          ),
        },
      ],
    },
  },
  'set-replies': {
    pages: {
      list: {
        title: 'manageReplies',
        nav: 'settings',
        blocks: [
          { button: w('Add a saved reply', 'إضافة رد محفوظ'), icon: 'plus', main: true, at: 'add' },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('Delivery time', 'مدة التوصيل'),
                    note: w('We deliver in two days.', 'نوصل خلال يومين.'),
                    end: w('English', 'العربية'),
                    when: 'saved',
                    at: 'fresh',
                  },
                  {
                    title: w('Winter hours', 'مواعيد الشتاء'),
                    note: w('We close at 6 in winter.', 'نغلق في السادسة شتاءً.'),
                    end: w('English', 'العربية'),
                    unless: 'archived',
                    at: 'winter',
                  },
                  {
                    title: w('Welcome', 'ترحيب'),
                    note: w('Hello, how can we help?', 'أهلًا، كيف نساعدك؟'),
                    end: w('English', 'العربية'),
                    at: 'welcome',
                  },
                ],
              },
            ],
          },
        ],
      },
      one: {
        title: w('Winter hours', 'مواعيد الشتاء'),
        nav: 'settings',
        blocks: [
          { text: w('We close at 6 in winter.', 'نغلق في السادسة شتاءً.') },
          {
            line: [
              { button: 'change', icon: 'edit', at: 'change' },
              { button: 'fieldArchive', icon: 'archive', at: 'archive' },
            ],
            at: 'both',
          },
        ],
      },
      form: {
        title: 'manageReplies',
        nav: 'settings',
        blocks: [
          { field: w('Reply title', 'عنوان الرد'), value: w('Delivery time', 'مدة التوصيل'), at: 'title' },
          {
            choice: 'approvalLanguage',
            chosen: 'spoken',
            at: 'spoken',
            options: [
              { at: 'en', label: w('English', 'العربية') },
              { at: 'ar', label: w('Arabic', 'الإنجليزية') },
            ],
          },
          { field: w('Reply text', 'نص الرد'), fill: 'text', at: 'text' },
          { button: 'saveAnswer', main: true, at: 'save' },
        ],
      },
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('How long does delivery take?', 'كم تستغرق مدة التوصيل؟'), from: 'customer' },
          { button: 'manageReplies', icon: 'draft', at: 'open', unless: 'put' },
          {
            field: 'keyReply',
            value: w('We deliver in two days.', 'نوصل خلال يومين.'),
            tall: true,
            when: 'put',
            at: 'box',
          },
        ],
      },
    },
    start: { page: 'list', spoken: 'en' },
    scenes: [
      {
        say: w(
          'Which answer does your team type most often? Write it once here. Only an owner can do that.',
          'ما الإجابة التي يكتبها فريقك أكثر من غيرها؟ اكتبها هنا مرة واحدة. هذا متاح للمالك فقط.',
        ),
        press: 'add',
        then: { page: 'form' },
      },
      {
        say: w(
          'Give it a title that is quick to find, and choose its language. For the other language, write a second reply.',
          'أعطه عنوانًا يسهل العثور عليه واختر لغته. للغة الأخرى اكتب ردًا ثانيًا.',
        ),
        look: 'spoken',
      },
      {
        say: w(
          '“{saveAnswer}” gives the reply to everyone who works in the inbox.',
          '«{saveAnswer}» يتيح الرد لكل من يعمل في الوارد.',
        ),
        show: { text: w('We deliver in two days.', 'نوصل خلال يومين.') },
        press: 'save',
        then: { page: 'list', saved: true },
      },
      {
        say: w(
          'In a chat, a colleague puts it into the reply with one press. Nothing is sent until they send it.',
          'في المحادثة يضعه زميلك في الرد بضغطة واحدة. لا يُرسل شيء حتى يرسله بنفسه.',
        ),
        show: { page: 'chat' },
        press: 'open',
        then: { put: true },
      },
      {
        say: w(
          'Change the text whenever something changes. Messages that were already sent stay as they were. “{fieldArchive}” takes it out of use.',
          'عدّل النص كلما تغيّر شيء. تبقى الرسائل المرسلة كما هي. «{fieldArchive}» يخرجه من الاستخدام.',
        ),
        show: { page: 'one' },
        look: 'both',
      },
    ],
    practice: {
      start: { page: 'list', spoken: 'en' },
      tasks: [
        {
          ask: w(
            'Customers ask how long delivery takes. Begin a new reply.',
            'يسأل العملاء عن مدة التوصيل. ابدأ ردًا جديدًا.',
          ),
          press: 'add',
          hint: w('The button is at the top.', 'الزر في الأعلى.'),
          then: { page: 'form' },
        },
        {
          ask: w('Write the answer, then approve it.', 'اكتب الإجابة ثم اعتمدها.'),
          press: 'save',
          into: 'text',
          writes: w('Write the text of the reply first.', 'اكتب نص الرد أولًا.'),
          hint: w('The button is under the text.', 'الزر تحت النص.'),
          then: { page: 'list', saved: true },
        },
        {
          ask: w(
            'Winter is over. Open the reply about winter hours.',
            'انتهى الشتاء. افتح الرد الخاص بمواعيد الشتاء.',
          ),
          press: 'winter',
          hint: w('It is in the list under the new one.', 'هو في القائمة تحت الرد الجديد.'),
          then: { page: 'one' },
        },
        {
          ask: w('Take it out of use.', 'أخرجه من الاستخدام.'),
          press: 'archive',
          hint: w('Look for “{fieldArchive}”.', 'ابحث عن «{fieldArchive}».'),
          then: { page: 'list', archived: true },
        },
      ],
    },
    real: {
      href: '/settings/replies',
      stops: [
        {
          at: '{saveAnswer}',
          say: w(
            'Write a title and a text, then press this. Your whole team has the reply at once.',
            'اكتب عنوانًا ونصًا ثم اضغط هذا. يصل الرد إلى كل فريقك فورًا.',
          ),
          wait: w('Open “Add a saved reply” first.', 'افتح «إضافة رد محفوظ» أولًا.'),
        },
        {
          at: '{change}',
          say: w('Use this when the answer changes.', 'استخدم هذا عندما تتغير الإجابة.'),
          wait: w(
            'It stands beside each saved reply. Add your first one.',
            'يظهر بجانب كل رد محفوظ. أضف أول رد.',
          ),
        },
      ],
    },
  },
  answers: {
    pages: {
      list: {
        title: 'answersTitle',
        nav: 'settings',
        blocks: [
          { button: 'addAnswer', icon: 'plus', main: true, at: 'add', when: 'leads' },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('How long does delivery take?', 'كم تستغرق مدة التوصيل؟'),
                    note: 'kindFaq',
                    state: ['good', 'approvalInUse'],
                    at: 'delivery',
                  },
                  {
                    title: w('Holiday delivery', 'التوصيل في العطلة'),
                    note: w('Ended on 7 January', 'انتهت في 7 يناير'),
                    state: ['plain', 'shelfOver'],
                    at: 'holiday',
                  },
                  {
                    title: w('Returns', 'الإرجاع'),
                    note: 'kindPolicy',
                    state: ['good', 'approvalInUse'],
                    at: 'returns',
                  },
                ],
              },
            ],
          },
        ],
      },
      one: {
        title: 'answersTitle',
        nav: 'settings',
        blocks: [
          {
            card: w('How long does delivery take?', 'كم تستغرق مدة التوصيل؟'),
            end: ['good', 'approvalInUse'],
            at: 'one',
            parts: [
              { text: w('Two working days in the city.', 'يومان عمل داخل المدينة.'), unless: 'fresh' },
              { text: { from: 'body' }, when: 'fresh' },
              {
                text: w('Version 3. Huda approved it today.', 'النسخة 3. اعتمدتها هدى اليوم.'),
                quiet: true,
                when: 'fresh',
              },
              {
                text: w('Version 2. Huda approved it on 3 January.', 'النسخة 2. اعتمدتها هدى في 3 يناير.'),
                unless: 'fresh',
                quiet: true,
                at: 'version',
              },
            ],
          },
          {
            line: [
              { button: 'change', icon: 'edit', at: 'change' },
              { button: 'answerRetire', at: 'retire' },
            ],
            at: 'both',
            when: 'leads',
          },
        ],
      },
      form: {
        title: 'addAnswer',
        nav: 'settings',
        blocks: [
          {
            field: 'answerTitle',
            value: w('Do you assemble desks?', 'هل تركّبون المكاتب؟'),
            at: 'title',
            unless: 'changing',
          },
          {
            field: 'answerTitle',
            value: w('How long does delivery take?', 'كم تستغرق مدة التوصيل؟'),
            when: 'changing',
          },
          { field: 'answerBody', fill: 'body', tall: true, at: 'body' },
          { text: 'answersPrices', quiet: true, at: 'prices' },
          { button: 'approvalMore', icon: 'chevron', at: 'more', unless: 'dates' },
          {
            sides: [
              [{ field: 'approvalFrom', value: { date: '2026-02-01' } }],
              [{ field: 'answerUntil', value: { date: '2026-02-28' } }],
            ],
            when: 'dates',
            at: 'dates',
          },
          { button: 'saveAnswer', main: true, at: 'save' },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'These are the facts your business stands by. Everyone who works in the inbox can read them.',
          'هذه هي المعلومات التي يعتمدها نشاطك. يستطيع كل من يعمل في الوارد قراءتها.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Open one before you promise something. Suggested replies are checked against the same text.',
          'افتح الإجابة قبل أن تعد العميل بشيء. تُراجع الردود المقترحة على النص نفسه.',
        ),
        press: 'delivery',
        then: { page: 'one' },
      },
      {
        say: w(
          'You see who approved it and when. After a change, older conversations keep the text that was true then.',
          'ترى من اعتمدها ومتى. بعد التعديل تحتفظ المحادثات السابقة بالنص الذي كان صحيحًا وقتها.',
        ),
        look: 'version',
      },
      {
        say: w(
          'Somebody who manages every team writes them. No prices here: those come from the price list or the website.',
          'يكتبها من يدير كل الفرق. لا أسعار هنا، فهي تأتي من قائمة الأسعار أو الموقع.',
        ),
        show: {
          page: 'form',
          leads: true,
          body: w('Yes, on the day of delivery.', 'نعم، في يوم التوصيل نفسه.'),
        },
        look: 'body',
      },
      {
        say: w(
          'An answer can start later and end by itself. “{answerRetire}” ends one now.',
          'يمكن أن تبدأ الإجابة لاحقًا وتنتهي وحدها. ينهيها زر «{answerRetire}» الآن.',
        ),
        show: { dates: true },
        look: 'dates',
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Sara asks when her lamp comes. Open the answer that is in use.',
            'تسأل سارة متى يصل مصباحها. افتح الإجابة السارية.',
          ),
          press: 'delivery',
          hint: w('One of the two answers about delivery has ended.', 'إحدى الإجابتين عن التوصيل انتهت.'),
          then: { page: 'one', leads: true },
        },
        {
          ask: w(
            'Now act as a manager. Delivery takes three days from today. Change this answer.',
            'الآن قم بدور المدير. أصبح التوصيل يستغرق ثلاثة أيام. عدّل هذه الإجابة.',
          ),
          press: 'change',
          hint: w('The two buttons are under the answer.', 'الزران تحت الإجابة.'),
          then: { page: 'form', changing: true },
        },
        {
          ask: w('Write the new answer, then approve it.', 'اكتب الإجابة الجديدة ثم اعتمدها.'),
          press: 'save',
          into: 'body',
          writes: w('Write the answer first.', 'اكتب الإجابة أولًا.'),
          hint: w('The last button approves and saves.', 'الزر الأخير يعتمد ويحفظ.'),
          then: { page: 'one', fresh: true },
        },
      ],
    },
    real: {
      href: '/settings/answers',
      stops: [
        {
          at: '{answersTitle}',
          say: w(
            'Read this page once. Your suggested replies rely on it.',
            'اقرأ هذه الصفحة مرة. تعتمد عليها ردودك المقترحة.',
          ),
          wait: loading,
        },
        {
          at: '{addAnswer}',
          say: w(
            'Write an answer that your team misses. It is used as soon as you save it.',
            'اكتب إجابة يحتاجها فريقك. يبدأ استخدامها فور الحفظ.',
          ),
          wait: w(
            'Only somebody who manages every team sees this button. Tell them which answer is missing.',
            'لا يرى هذا الزر إلا من يدير كل الفرق. أخبره بالإجابة الناقصة.',
          ),
        },
      ],
    },
  },
  links: {
    pages: {
      list: {
        title: 'linksTitle',
        nav: 'settings',
        blocks: [
          { button: 'linkAdd', icon: 'plus', main: true, at: 'add', when: 'leads' },
          { state: ['good', 'devCopied'], when: 'copied', at: 'copied' },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('Find the right desk', 'اختر المكتب المناسب'),
                    note: w('example.com/desk-size', 'example.com/desk-size'),
                    icon: 'copy',
                    state: ['good', 'approvalInUse'],
                    at: 'desk',
                  },
                  {
                    title: w('Open an account', 'افتح حسابًا'),
                    note: w('Needed: an email address', 'المطلوب: بريد إلكتروني'),
                    icon: 'copy',
                    state: ['good', 'approvalInUse'],
                    at: 'account',
                  },
                  {
                    title: w('Summer offers', 'عروض الصيف'),
                    note: w('example.com/summer', 'example.com/summer'),
                    icon: 'copy',
                    state: ['plain', 'shelfOver'],
                    unless: 'added',
                    at: 'summer',
                  },
                  {
                    title: w('Follow your order', 'تابع طلبك'),
                    note: w('Needed: the order number', 'المطلوب: رقم الطلب'),
                    icon: 'copy',
                    state: ['good', 'approvalInUse'],
                    when: 'added',
                    at: 'order',
                  },
                ],
              },
            ],
          },
        ],
      },
      chat: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { message: w('Which desk fits my room?', 'أي مكتب يناسب غرفتي؟'), from: 'customer' },
          {
            card: 'suggestTitle',
            at: 'suggested',
            parts: [
              {
                text: w(
                  'This page helps you choose: example.com/desk-size',
                  'تساعدك هذه الصفحة على الاختيار: example.com/desk-size',
                ),
              },
            ],
          },
        ],
      },
      form: {
        title: 'linkAdd',
        nav: 'settings',
        blocks: [
          { field: 'linkAddress', fill: 'address', at: 'address' },
          { field: 'linkTitleField', value: w('Follow your order', 'تابع طلبك'), at: 'name' },
          { field: 'linkNeeds', value: w('The order number', 'رقم الطلب'), at: 'needs' },
          {
            line: [
              { button: 'saveAnswer', main: true, at: 'save' },
              { button: 'cancel', at: 'cancel' },
            ],
          },
        ],
      },
      old: {
        title: 'linksTitle',
        nav: 'settings',
        blocks: [
          {
            card: w('Find the right desk', 'اختر المكتب المناسب'),
            end: ['good', 'approvalInUse'],
            at: 'one',
            unless: 'over',
            parts: [
              { text: w('example.com/desk-size', 'example.com/desk-size') },
              {
                line: [
                  { button: 'change', icon: 'edit', at: 'change' },
                  { button: 'answerRetire', at: 'retire' },
                ],
              },
            ],
          },
          {
            card: w('Find the right desk', 'اختر المكتب المناسب'),
            end: ['plain', 'shelfOver'],
            when: 'over',
            parts: [{ text: w('example.com/desk-size', 'example.com/desk-size'), quiet: true }],
          },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'Take links from here, not from an old message. Press the copy sign beside the one you need.',
          'خذ الروابط من هنا، لا من رسالة قديمة. اضغط علامة النسخ بجانب الرابط الذي تحتاجه.',
        ),
        press: 'desk',
        look: 'list',
        then: { copied: true },
      },
      {
        say: w(
          'Some links say what the customer needs first, such as an email address. Tell them before they open it.',
          'توضح بعض الروابط ما يحتاجه العميل أولًا، مثل بريد إلكتروني. أخبره بذلك قبل أن يفتح الرابط.',
        ),
        show: { copied: false },
        look: 'account',
      },
      {
        say: w(
          'A suggested reply carries only these links and those of the agent’s topics. AI cannot make one up.',
          'لا يحمل الرد المقترح إلا هذه الروابط وروابط مواضيع المساعد. لا يستطيع الذكاء الاصطناعي اختراع رابط.',
        ),
        show: { page: 'chat' },
        look: 'suggested',
      },
      {
        say: w(
          'Somebody who manages every team adds a link. The address begins with https, and customers read its name.',
          'يضيف الرابط من يدير كل الفرق. يبدأ العنوان بـhttps، ويقرأ العملاء اسمه.',
        ),
        show: { page: 'form', address: 'https://example.com/order' },
        look: 'address',
      },
      {
        say: w(
          'When a page moves, they press “{change}”. When it is gone, “{answerRetire}” ends the link.',
          'عندما ينتقل عنوان الصفحة يضغط «{change}». وعندما تختفي ينهي «{answerRetire}» الرابط.',
        ),
        show: { page: 'old' },
        press: 'retire',
        look: 'one',
        then: { over: true },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Mona wants to open an account. Copy the right link.',
            'تريد منى فتح حساب. انسخ الرابط المناسب.',
          ),
          press: 'account',
          hint: w('Read the names of the links.', 'اقرأ أسماء الروابط.'),
          then: { copied: true, leads: true },
        },
        {
          ask: w(
            'Now act as a manager. Customers want to follow their order. Begin a new link.',
            'الآن قم بدور المدير. يريد العملاء متابعة طلباتهم. ابدأ رابطًا جديدًا.',
          ),
          press: 'add',
          hint: w('The button is at the top.', 'الزر في الأعلى.'),
          then: { page: 'form', copied: false },
        },
        {
          ask: w(
            'Write https://example.com/order as the address, then approve it.',
            'اكتب https://example.com/order عنوانًا ثم اعتمده.',
          ),
          press: 'save',
          into: 'address',
          writes: w('Write the address first.', 'اكتب العنوان أولًا.'),
          hint: w('The button is under the three boxes.', 'الزر تحت الخانات الثلاث.'),
          then: { page: 'list', added: true },
        },
      ],
    },
    real: {
      href: '/settings/links',
      stops: [
        {
          at: '{linksTitle}',
          say: w(
            'Copy links from this page when you answer a customer.',
            'انسخ الروابط من هذه الصفحة عندما ترد على عميل.',
          ),
          wait: loading,
        },
        {
          at: '{linkAdd}',
          say: w(
            'Open the page yourself before you approve its link. Customers get it from then on.',
            'افتح الصفحة بنفسك قبل اعتماد رابطها. يصل الرابط إلى العملاء من تلك اللحظة.',
          ),
          wait: w(
            'Only somebody who manages every team sees this button. Tell them which link is missing or wrong.',
            'لا يرى هذا الزر إلا من يدير كل الفرق. أخبره بالرابط الناقص أو الخاطئ.',
          ),
        },
      ],
    },
  },
  library: {
    pages: {
      list: {
        title: 'libraryTitle',
        nav: 'settings',
        blocks: [
          { button: 'imageAdd', icon: 'plus', main: true, at: 'add', when: 'leads' },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('Oak lamp by the sofa', 'مصباح بلوط بجانب الأريكة'),
                    note: lamp,
                    icon: 'image',
                    state: ['good', 'approvalInUse'],
                    at: 'lamp',
                  },
                  {
                    title: w('Both desks side by side', 'المكتبان جنبًا إلى جنب'),
                    note: w('Compares two desks', 'تقارن بين مكتبين'),
                    icon: 'image',
                    state: ['good', 'approvalInUse'],
                    unless: 'chosen',
                    at: 'desks',
                  },
                  {
                    title: w('Both desks side by side', 'المكتبان جنبًا إلى جنب'),
                    note: w('Compares two desks', 'تقارن بين مكتبين'),
                    icon: 'image',
                    state: ['good', w('Chosen', 'مختارة')],
                    when: 'chosen',
                    at: 'given',
                  },
                  {
                    title: w('Bookcase with doors', 'خزانة كتب بأبواب'),
                    note: w('Bookcase', 'خزانة كتب'),
                    icon: 'image',
                    state: ['good', 'approvalInUse'],
                    unless: 'added',
                    at: 'bookcase',
                  },
                  {
                    title: { from: 'caption' },
                    note: w('Desk', 'مكتب'),
                    icon: 'image',
                    state: ['good', 'approvalInUse'],
                    when: 'added',
                    at: 'desk',
                  },
                ],
              },
            ],
          },
        ],
      },
      customer: {
        title: w('Noor Home', 'نور هوم'),
        frame: 'customer',
        blocks: [
          { message: w('How big is the lamp?', 'ما حجم المصباح؟'), from: 'customer' },
          { drop: lamp, icon: 'image', at: 'picture' },
          {
            message: w('The oak lamp, 60 cm high.', 'مصباح البلوط، ارتفاعه 60 سم.'),
            from: 'team',
            at: 'caption',
          },
        ],
      },
      form: {
        title: 'imageAdd',
        nav: 'settings',
        blocks: [
          {
            card: 'imageFile',
            at: 'file',
            parts: [
              { drop: 'imageFileHelp', icon: 'image', unless: 'picked' },
              { drop: w('desk.jpg', 'desk.jpg'), icon: 'image', when: 'picked' },
              { button: 'imagePick', icon: 'upload', at: 'pick', unless: 'picked' },
            ],
          },
          { field: 'imageCaption', fill: 'caption', tall: true, at: 'caption' },
          { text: 'imageCaptionHelp', quiet: true, at: 'price' },
          { field: 'imageProducts', value: w('Desk', 'مكتب'), at: 'items' },
          { button: 'saveAnswer', main: true, at: 'save' },
        ],
      },
      one: {
        title: 'libraryTitle',
        nav: 'settings',
        blocks: [
          { drop: lamp, icon: 'image' },
          {
            text: w('Version 1. Huda approved it on 3 January.', 'النسخة 1. اعتمدتها هدى في 3 يناير.'),
            quiet: true,
            at: 'version',
          },
          {
            line: [
              { button: 'change', icon: 'edit', at: 'change' },
              { button: 'answerRetire', at: 'retire' },
            ],
            at: 'both',
          },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'Here are the pictures you may send. Each one shows an item, or compares several.',
          'هنا الصور التي يمكنك إرسالها. كل صورة تعرض عنصرًا أو تقارن بين عدة عناصر.',
        ),
        look: 'list',
      },
      {
        say: w(
          'You send one from a chat. Its caption goes to the customer with it, so read it first.',
          'ترسل الصورة من المحادثة. يصل تعليقها إلى العميل معها، فاقرأه أولًا.',
        ),
        show: { page: 'customer' },
        look: 'caption',
      },
      {
        say: w(
          'Somebody who manages every team adds a picture: JPEG or PNG, at most 5 MB, for at least one item.',
          'يضيف الصورة من يدير كل الفرق: بصيغة JPEG أو PNG، حتى 5 ميجابايت، ولعنصر واحد على الأقل.',
        ),
        show: { page: 'form' },
        press: 'pick',
        look: 'file',
        then: { picked: true },
      },
      {
        say: w(
          'A price in the caption is compared with the catalogue. If it is wrong, the picture is not suggested any more.',
          'يُقارن السعر في التعليق بالكتالوج. إن كان خاطئًا لا تُقترح الصورة بعد ذلك.',
        ),
        show: { caption: w('The desk in oak, two drawers.', 'المكتب من البلوط، بدرجين.') },
        look: 'price',
      },
      {
        say: w(
          'Below each picture stands who approved it. “{answerRetire}” takes an old one out of use.',
          'تحت كل صورة اسم من اعتمدها. يخرج زر «{answerRetire}» الصورة القديمة من الاستخدام.',
        ),
        show: { page: 'one' },
        look: 'both',
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Karim cannot decide between two desks. Choose the picture that helps him.',
            'كريم متردد بين مكتبين. اختر الصورة التي تساعده.',
          ),
          press: 'desks',
          hint: w('One picture compares two items.', 'إحدى الصور تقارن بين عنصرين.'),
          then: { leads: true, chosen: true },
        },
        {
          ask: w('Now act as a manager. Add a picture of the desk.', 'الآن قم بدور المدير. أضف صورة للمكتب.'),
          press: 'add',
          hint: w('The button is at the top.', 'الزر في الأعلى.'),
          then: { page: 'form' },
        },
        {
          ask: w('Choose the file.', 'اختر الملف.'),
          press: 'pick',
          hint: w('The button is in the first card.', 'الزر في البطاقة الأولى.'),
          then: { picked: true },
        },
        {
          ask: w('Write a caption for the customer, then approve it.', 'اكتب تعليقًا للعميل ثم اعتمد الصورة.'),
          press: 'save',
          into: 'caption',
          writes: w('Write the caption first.', 'اكتب التعليق أولًا.'),
          hint: w('The last button approves and saves.', 'الزر الأخير يعتمد ويحفظ.'),
          then: { page: 'list', added: true },
        },
      ],
    },
    real: {
      href: '/settings/library',
      stops: [
        {
          at: '{libraryTitle}',
          say: w(
            'Look through the pictures once, so you know what you can send.',
            'تصفّح الصور مرة لتعرف ما يمكنك إرساله.',
          ),
          wait: loading,
        },
        {
          at: '{imageAdd}',
          say: w(
            'Begin with the item that customers ask to see most.',
            'ابدأ بالعنصر الذي يطلب العملاء رؤيته أكثر من غيره.',
          ),
          wait: w(
            'Only somebody who manages every team sees this button, once the catalogue has an item.',
            'لا يرى هذا الزر إلا من يدير كل الفرق، وبعد إضافة عنصر إلى الكتالوج.',
          ),
        },
      ],
    },
  },
  'comment-answers': {
    pages: {
      list: {
        title: 'commentSettingsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'commentPagesFix',
            at: 'pages',
            parts: [
              {
                rows: [
                  {
                    title: w('Noor Home old page', 'صفحة نور هوم القديمة'),
                    note: w('Somebody has to sign in again.', 'يجب تسجيل الدخول من جديد.'),
                    icon: 'flag',
                    state: ['bad', 'commentStateFix'],
                    at: 'page',
                  },
                ],
              },
            ],
          },
          {
            card: 'commentTopicsTitle',
            at: 'topics',
            parts: [
              { button: 'commentTopicAdd', icon: 'plus', at: 'add', unless: 'made' },
              {
                rows: [
                  {
                    title: w('Lamp price', 'سعر المصباح'),
                    icon: 'comments',
                    state: ['plain', 'topicStateOff'],
                    unless: 'on',
                    at: 'off',
                  },
                  {
                    title: w('Lamp price', 'سعر المصباح'),
                    icon: 'comments',
                    state: ['good', 'topicStateOn'],
                    when: 'on',
                    at: 'on',
                  },
                ],
                when: 'made',
              },
              {
                line: [
                  { button: 'commentTopicApprove', main: true, at: 'approve', unless: 'on' },
                  { button: 'topicPause', icon: 'pause', at: 'pause', when: 'on' },
                  { button: 'change', icon: 'edit', at: 'change' },
                ],
                when: 'made',
              },
            ],
          },
        ],
      },
      form: {
        title: 'commentTopicAdd',
        nav: 'settings',
        blocks: [
          { field: 'topicWords', fill: 'words', at: 'words' },
          {
            field: w('Answer to comments in English', 'الرد على التعليقات بالعربية'),
            value: w('Here is the price, with every size:', 'هذا هو السعر مع كل المقاسات:'),

            at: 'answer',
          },
          { field: 'topicPriceOf', value: lamp, at: 'price' },
          { button: 'topicSave', main: true, at: 'save' },
        ],
      },
      post: {
        title: w('Noor Home on Facebook', 'نور هوم على فيسبوك'),
        frame: 'customer',
        blocks: [
          { drop: w('New: the oak lamp', 'جديد: مصباح البلوط'), icon: 'image' },
          {
            message: w('How much is the lamp?', 'كم سعر المصباح؟'),
            from: 'customer',
            meta: sara,
          },
          {
            message: w('The oak lamp costs 320 today.', 'سعر مصباح البلوط اليوم 320.'),
            from: 'team',
            meta: w('Noor Home', 'نور هوم'),
            at: 'reply',
          },
        ],
      },
      wait: {
        title: 'comments',
        nav: 'comments',
        blocks: [
          {
            at: 'waiting',
            rows: [
              {
                title: karim,
                person: true,
                note: w('Price? And do you deliver?', 'كم السعر؟ وهل توصلون؟'),
                state: ['wait', w('Two topics fit', 'يناسب موضوعين')],
              },
              {
                title: mona,
                person: true,
                note: w('Omar is answering', 'عمر يرد عليها'),
                state: ['wait', w('Taken', 'لدى زميل')],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'First look for a page that needs you. Until it is repaired, its comments cannot be answered here.',
          'ابحث أولًا عن صفحة تحتاج إليك. لا يمكن الرد على تعليقاتها من هنا قبل إصلاحها.',
        ),
        look: 'pages',
      },
      {
        say: w(
          'A topic holds words to look for and your answer. Never type a price. Choose the item, and the price sign shows today’s.',
          'يضم الموضوع كلمات للبحث عنها وإجابتك. لا تكتب سعرًا. اختر العنصر، وتعرض علامة السعر سعر اليوم.',
        ),
        show: { page: 'form', words: w('price', 'السعر') },
        press: 'save',
        look: 'words',
        then: { page: 'list', made: true },
      },
      {
        say: w(
          'Saving sends nothing. Somebody who manages every team reads the text and presses “{commentTopicApprove}”.',
          'الحفظ لا يرسل شيئًا. يقرأ من يدير كل الفرق النص ثم يضغط «{commentTopicApprove}».',
        ),
        press: 'approve',
        look: 'topics',
        then: { on: true },
      },
      {
        say: w(
          'Now the answer stands under the comment for all to read. If a comment shows a phone number or email, the answer goes in private.',
          'الآن يظهر الرد تحت التعليق ويقرؤه الجميع. إذا ظهر في التعليق رقم هاتف أو بريد يُرسل الرد على الخاص.',
        ),
        show: { page: 'post' },
        look: 'reply',
      },
      {
        say: w(
          'A comment that fits two topics waits for a person. So does one that a colleague already handles.',
          'التعليق الذي يناسب موضوعين ينتظر شخصًا. وكذلك التعليق الذي يتولاه زميل.',
        ),
        show: { page: 'wait' },
        look: 'waiting',
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Many people ask for the price of the lamp. Begin a topic.',
            'يسأل كثيرون عن سعر المصباح. ابدأ موضوعًا.',
          ),
          press: 'add',
          hint: w('The button is under “{commentTopicsTitle}”.', 'الزر تحت «{commentTopicsTitle}».'),
          then: { page: 'form' },
        },
        {
          ask: w(
            'Write a word that such comments contain, then save.',
            'اكتب كلمة ترد في هذه التعليقات ثم احفظ.',
          ),
          press: 'save',
          into: 'words',
          writes: w(
            'Write at least one word in the first box.',
            'اكتب كلمة واحدة على الأقل في الخانة الأولى.',
          ),
          hint: w('The button is at the end of the form.', 'الزر في آخر النموذج.'),
          then: { page: 'list', made: true },
        },
        {
          ask: w(
            'You read the answer and it is right. Let it go out.',
            'قرأت الإجابة وهي صحيحة. اسمح بإرسالها.',
          ),
          press: 'approve',
          hint: w('It is off until somebody approves it.', 'يبقى غير مشغّل حتى يعتمده أحد.'),
          then: { on: true },
        },
      ],
    },
    check: {
      ask: w(
        'You change one word in an answer that is on. What happens?',
        'غيّرت كلمة في رد مشغّل. ماذا يحدث؟',
      ),
      answers: [
        {
          text: w('It is off until somebody approves it again.', 'يتوقف حتى يعتمده أحد من جديد.'),
          right: true,
          because: w(
            'Customers read these answers in public, so every new text needs an approval.',
            'يقرأ الجميع هذه الردود، لذلك يحتاج كل نص جديد إلى اعتماد.',
          ),
        },
        {
          text: w('The new text goes out at once.', 'يخرج النص الجديد فورًا.'),
          because: w('Saving sends nothing. Approve it again.', 'الحفظ لا يرسل شيئًا. اعتمده من جديد.'),
        },
        {
          text: w('The old text goes on.', 'يستمر النص القديم.'),
          because: w(
            'Neither text is sent now. Until it is approved, a person answers.',
            'لا يُرسل أي من النصين الآن. يجيب شخص حتى يُعتمد النص.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/comments',
      stops: [
        {
          at: '{commentTopicsTitle}',
          say: w(
            'Read which answers are on now, and who approved them. Inside “{change}” you can remove a topic.',
            'اقرأ الردود المشغّلة الآن ومن اعتمدها. داخل «{change}» يمكنك حذف الموضوع.',
          ),
          wait: loading,
        },
        {
          at: '{commentTopicAdd}',
          say: w(
            'Add a question that comes back under every post. Nothing is sent until you approve it.',
            'أضف سؤالًا يتكرر تحت كل منشور. لا يُرسل شيء حتى تعتمده.',
          ),
          wait: forLeads,
        },
        {
          at: '{supportShow}',
          say: w(
            'Here you see what Facebook and Instagram let you do with a comment.',
            'هنا ترى ما يسمح به فيسبوك وإنستغرام مع التعليقات.',
          ),
          wait: loading,
        },
      ],
    },
  },
  'auto-followups': {
    pages: {
      list: {
        title: 'autoFollowups',
        nav: 'settings',
        blocks: [
          {
            card: 'flowUnanswered',
            end: ['plain', 'flowOff'],
            at: 'flow',
            unless: 'on',
            parts: [
              {
                text: w(
                  'You replied. Silent for 2 days. A message goes.',
                  'أرسلت ردك. سكت يومين. تخرج رسالة.',
                ),
                quiet: true,
              },
              { button: 'changeFlow', icon: 'dials', at: 'open' },
            ],
          },
          {
            card: 'flowUnanswered',
            end: ['good', 'flowOn'],
            at: 'running',
            when: 'on',
            parts: [
              {
                text: w(
                  'You replied. Silent for 2 days. A message goes.',
                  'أرسلت ردك. سكت يومين. تخرج رسالة.',
                ),
                quiet: true,
                unless: 'bytask',
              },
              {
                text: w(
                  'You replied. Silent for 2 days. Omar gets a task.',
                  'أرسلت ردك. سكت يومين. تصل مهمة إلى عمر.',
                ),
                quiet: true,
                when: 'bytask',
              },
              {
                line: [
                  { button: 'changeFlow', icon: 'dials', at: 'open' },
                  { button: 'pause', icon: 'pause', at: 'hold' },
                ],
              },
            ],
          },
          {
            rows: [
              { title: 'flowOfferSent', icon: 'tag', state: ['plain', 'flowOff'], at: 'offer' },
              { title: 'flowAbandoned', icon: 'card', state: ['plain', 'flowOff'], at: 'left' },
              { title: 'flowSurvey', icon: 'star', state: ['plain', 'flowOff'], at: 'survey' },
            ],
            at: 'others',
          },
        ],
      },
      setup: {
        title: 'flowUnanswered',
        nav: 'settings',
        blocks: [
          { field: 'waitLength', value: w('2 days', 'يومان'), at: 'wait', unless: 'seen' },
          {
            choice: 'whatHappens',
            chosen: 'acts',
            at: 'acts',
            unless: 'seen',
            options: [
              { at: 'send', label: 'sendMessage' },
              { at: 'task', label: 'leaveTask' },
            ],
          },
          {
            card: 'dryTitle',
            at: 'preview',
            when: 'seen',
            parts: [
              { text: 'dryNothingSent', quiet: true },
              {
                rows: [
                  { title: sara, person: true, state: ['good', w('Would get it', 'ستصلها')] },
                  { title: mona, person: true, note: 'why_optedOut', state: ['plain', 'stoppedState'] },
                ],
              },
            ],
          },
          { button: 'checkFirst', icon: 'eye', main: true, at: 'check', unless: 'seen' },
          { button: 'turnOn', main: true, at: 'on', when: 'seen' },
        ],
      },
      limits: {
        title: 'autoFollowups',
        nav: 'settings',
        blocks: [
          {
            card: 'limitsTitle',
            at: 'limits',
            parts: [
              {
                rows: [
                  { title: 'quietFrom', icon: 'moon', end: { time: '21:00' } },
                  { title: 'quietTo', icon: 'sun', end: { time: '09:00' } },
                  { title: 'perDay', icon: 'send', end: 1 },
                  { title: 'perWeek', icon: 'calendar', end: 3 },
                ],
              },
              { text: 'consentRecorded', quiet: true },
            ],
          },
        ],
      },
    },
    start: { page: 'list', acts: 'send' },
    scenes: [
      {
        say: w(
          'When a customer goes quiet, a message can leave for you. It stops by itself when they reply or pay.',
          'عندما يسكت العميل يمكن أن تخرج رسالة بدلًا منك. تتوقف وحدها إذا رد أو دفع.',
        ),
        press: 'open',
        look: 'flow',
        then: { page: 'setup' },
      },
      {
        say: w(
          'Set how long to wait. Then a message goes, or the person with the chat gets a task. Write it in both languages.',
          'حدّد مدة الانتظار. بعدها تخرج رسالة أو تصل مهمة إلى من يتابع المحادثة. اكتبها باللغتين.',
        ),
        look: 'acts',
      },
      {
        say: w(
          '“{checkFirst}” tries it on real chats. You read who would get it and why others would not. Nothing is sent.',
          '«{checkFirst}» يجرّبها على محادثات فعلية. تقرأ من ستصله ولماذا لن تصل إلى غيره. لا يُرسل شيء.',
        ),
        press: 'check',
        then: { seen: true },
      },
      {
        say: w(
          '“{turnOn}” appears only after that check. It counts silences from now on, so the people you saw get nothing.',
          'لا يظهر زر «{turnOn}» إلا بعد هذه المراجعة. يُحسب السكوت من الآن، فلا يصل شيء إلى من رأيتهم.',
        ),
        press: 'on',
        look: 'preview',
        then: { page: 'list', on: true },
      },
      {
        say: w(
          'Limits hold for all of them: quiet hours in the customer’s own time, and how many messages one person may get.',
          'تسري الحدود على كل المتابعات: ساعات هدوء بتوقيت العميل، وعدد الرسائل التي قد تصل إلى الشخص الواحد.',
        ),
        show: { page: 'limits' },
        look: 'limits',
      },
    ],
    practice: {
      start: { page: 'list', acts: 'send' },
      tasks: [
        {
          ask: w('Open the follow-up for a reply that got no answer.', 'افتح متابعة الرد الذي لم يصله جواب.'),
          press: 'open',
          hint: w('The first card has a button for it.', 'في البطاقة الأولى زر لذلك.'),
          then: { page: 'setup' },
        },
        {
          ask: w(
            'You want Omar to write himself. Choose what happens after the wait.',
            'تريد أن يكتب عمر بنفسه. اختر ما يحدث بعد الانتظار.',
          ),
          press: 'task',
          hint: w('One of the two choices leaves a task.', 'أحد الخيارين يترك مهمة.'),
          then: { acts: 'task', bytask: true },
        },
        {
          ask: w('See which chats it would touch.', 'اعرض المحادثات التي ستشملها.'),
          press: 'check',
          hint: w('The button is at the end of the form.', 'الزر في آخر النموذج.'),
          then: { seen: true },
        },
        {
          ask: w('That looks right. Turn it on.', 'هذا صحيح. شغّلها.'),
          press: 'on',
          hint: w('The new button is under the list.', 'الزر الجديد تحت القائمة.'),
          then: { page: 'list', on: true },
        },
      ],
    },
    real: {
      href: '/settings/followups',
      stops: [
        {
          at: '{limitsTitle}',
          say: w(
            'Read the limits first. They protect customers from too many messages.',
            'اقرأ الحدود أولًا. فهي تحمي العملاء من كثرة الرسائل.',
          ),
          wait: loading,
        },
        {
          at: '{waitLength}',
          say: w(
            'This is under “{changeFlow}”. Nothing changes until you save or turn it on. After that it writes to real customers.',
            'تجد هذا تحت «{changeFlow}». لا يتغير شيء حتى تحفظ أو تشغّل. بعدها تراسل عملاء حقيقيين.',
          ),
          wait: w(
            'Only somebody who manages every team can set these up. You can read when each one starts.',
            'لا يضبطها إلا من يدير كل الفرق. يمكنك أن تقرأ متى تبدأ كل متابعة.',
          ),
        },
        {
          at: '{templatesTitle}',
          say: w(
            'WhatsApp accepts only an approved template 24 hours after a customer last wrote. Here you see which ones are ready.',
            'بعد 24 ساعة من آخر رسالة للعميل لا يقبل واتساب إلا قالبًا معتمدًا. هنا ترى القوالب الجاهزة.',
          ),
          wait: w('This appears once a WhatsApp number is connected.', 'يظهر هذا بعد ربط رقم واتساب.'),
        },
      ],
    },
  },
  reminders: {
    pages: {
      list: {
        title: 'reminders',
        nav: 'settings',
        blocks: [
          { button: 'reminderAdd', icon: 'plus', main: true, at: 'add', unless: 'on' },
          { text: 'remindersHelp', quiet: true, unless: 'on', at: 'help' },
          {
            card: w('Next lamp service', 'الصيانة القادمة للمصباح'),
            end: ['good', 'reminderOn'],
            at: 'rule',
            when: 'on',
            parts: [
              {
                figures: [
                  { label: 'broadcastWaiting', value: 12 },
                  { label: 'broadcastSent', value: 0 },
                  { label: 'taskState', value: 0 },
                ],
              },
              {
                line: [
                  { button: 'changeReminder', icon: 'dials', at: 'change' },
                  { button: 'turnOff', at: 'off' },
                ],
              },
            ],
          },
        ],
      },
      form: {
        title: 'reminderAdd',
        nav: 'settings',
        blocks: [
          {
            choice: 'reminderCounts',
            chosen: 'from',
            at: 'from',
            unless: 'dated',
            options: [
              { at: 'date', label: 'triggerDate' },
              { at: 'access', label: 'triggerAccess' },
              { at: 'unpaid', label: 'triggerUnpaid' },
            ],
          },
          {
            at: 'steps',
            when: 'dated',
            rows: [
              {
                title: w('7 days before, at 10:00', 'قبل اليوم بـ7 أيام، الساعة 10:00'),
                note: 'endMessage',
                icon: 'send',
              },
              { title: 'theDayItself', icon: 'calendar' },
              {
                title: w('3 days after, at 10:00', 'بعد اليوم بـ3 أيام، الساعة 10:00'),
                note: 'endTask',
                icon: 'tasks',
                when: 'second',
              },
            ],
          },
          { button: 'reminderStepAdd', icon: 'plus', at: 'step', when: 'dated', unless: 'second' },
          { toggle: 'reminderUntilPaid', on: 'paid', at: 'paid', when: 'dated' },
          { button: 'checkFirst', icon: 'eye', main: true, at: 'check', when: 'dated' },
        ],
      },
      preview: {
        title: 'reminderAdd',
        nav: 'settings',
        blocks: [
          { heading: 'reminderNext' },
          {
            rows: [{ title: sara, person: true, note: 'endMessage', end: { date: '2026-01-12' } }],
            at: 'next',
          },
          { heading: 'reminderLeft' },
          { rows: [{ title: karim, person: true, note: 'why_noDate' }], at: 'left' },
          { button: 'turnOn', main: true, at: 'on' },
        ],
      },
    },
    start: { page: 'list', paid: true },
    scenes: [
      {
        say: w(
          'A reminder counts days from a date you know. Somebody who manages every team sets it up.',
          'يُحسب التذكير من تاريخ تعرفه. يضبطه من يدير كل الفرق.',
        ),
        press: 'add',
        look: 'help',
        then: { page: 'form' },
      },
      {
        say: w(
          'First choose the date: one from the customer’s details, the end of their access, or an unpaid link.',
          'اختر التاريخ أولًا: تاريخ من بيانات العميل، أو نهاية اشتراكه، أو رابط دفع لم يُدفع.',
        ),
        press: 'date',
        look: 'from',
        then: { from: 'date', dated: true },
      },
      {
        say: w(
          'Add up to ten steps, before or after the day. Each one sends a message or leaves a task. The time is the customer’s own.',
          'أضف حتى عشر خطوات قبل اليوم أو بعده. كل خطوة ترسل رسالة أو تترك مهمة. الساعة بتوقيت العميل.',
        ),
        press: 'step',
        look: 'steps',
        then: { second: true },
      },
      {
        say: w(
          '“{checkFirst}” names who comes next and who is left out, with the reason. Nothing is sent.',
          '«{checkFirst}» يعرض من يأتي دوره ومن لن يصله شيء، مع السبب. لا يُرسل شيء.',
        ),
        press: 'check',
        then: { page: 'preview' },
      },
      {
        say: w(
          'Then turn it on. Payments, open cases and wishes to stop are checked again just before each message.',
          'ثم شغّله. قبل كل رسالة مباشرة نراجع الدفع والحالات المفتوحة وطلبات الإيقاف.',
        ),
        press: 'on',
        then: { page: 'list', on: true },
      },
    ],
    practice: {
      start: { page: 'form', paid: true },
      tasks: [
        {
          ask: w(
            'You keep the date of the next service with each customer. Count from it.',
            'تحفظ موعد الصيانة القادمة لكل عميل. احسب التذكير منه.',
          ),
          press: 'date',
          hint: w('It is a date in the customer’s details.', 'هو تاريخ في بيانات العميل.'),
          then: { from: 'date', dated: true },
        },
        {
          ask: w('Add a second step for your team.', 'أضف خطوة ثانية لفريقك.'),
          press: 'step',
          hint: w('The button is under the steps.', 'الزر تحت الخطوات.'),
          then: { second: true },
        },
        {
          ask: w('See who comes next.', 'اعرض من يأتي دوره.'),
          press: 'check',
          hint: w('The button is at the end of the form.', 'الزر في آخر النموذج.'),
          then: { page: 'preview' },
        },
        {
          ask: w(
            'Karim has no date, and that is fine. Turn it on.',
            'لا يوجد تاريخ لكريم، ولا بأس بذلك. شغّل التذكير.',
          ),
          press: 'on',
          hint: w('The button is under the two lists.', 'الزر تحت القائمتين.'),
          then: { page: 'list', on: true },
        },
      ],
    },
    real: {
      href: '/settings/reminders',
      stops: [
        {
          at: '{reminders}',
          say: w(
            'Read which reminders are on, and how many messages wait now.',
            'اقرأ أي التذكيرات مشغّل وكم رسالة تنتظر الآن.',
          ),
          wait: loading,
        },
        {
          at: '{reminderAdd}',
          say: w(
            'Begin with one date and one step. It writes to real customers once you turn it on.',
            'ابدأ بتاريخ واحد وخطوة واحدة. يراسل عملاء حقيقيين بعد تشغيله.',
          ),
          wait: forLeads,
        },
        {
          at: '{reminderRemove}',
          say: w(
            '“{changeReminder}” holds the steps, and this at the end. It stops the reminder for good. What it sent stays in the history.',
            'في «{changeReminder}» تجد الخطوات، وهذا في آخرها. يوقف التذكير نهائيًا، ويبقى ما أرسله في السجل.',
          ),
          wait: w(
            'This stands under each reminder, for somebody who manages every team.',
            'يظهر هذا تحت كل تذكير لمن يدير كل الفرق.',
          ),
        },
      ],
    },
  },
  broadcasts: {
    pages: {
      write: {
        title: 'broadcastNew',
        nav: 'settings',
        blocks: [
          {
            choice: 'boughtBefore',
            chosen: 'bought',
            at: 'who',
            unless: 'timed',
            options: [
              { at: 'any', label: 'boughtAny' },
              { at: 'yes', label: 'boughtYes' },
              { at: 'no', label: 'boughtNo' },
            ],
          },
          { field: w('Message in English', 'الرسالة بالعربية'), fill: 'text', at: 'text' },
          {
            at: 'timing',
            when: 'timed',
            rows: [
              { title: 'broadcastWhen', icon: 'clock', end: 'whenApproved' },
              { title: 'broadcastPace', icon: 'gauge', end: w('30 a minute', '30 في الدقيقة') },
            ],
          },
          {
            line: [
              { button: 'checkFirst', icon: 'eye', main: true, at: 'check' },
              { button: 'saveDraft', at: 'save' },
            ],
          },
        ],
      },
      count: {
        title: 'broadcastCheckTitle',
        nav: 'settings',
        blocks: [
          {
            at: 'bars',
            bars: [
              { label: w('Customers who fit', 'العملاء المطابقون'), value: 240, size: 1, at: 'fit' },
              {
                label: w('150 have not agreed to such messages', '150 لم يوافقوا على هذه الرسائل'),
                value: 90,
                size: 0.375,
                when: 'agreed',
                at: 'agreed',
              },
              {
                label: w('8 asked you to stop', '8 طلبوا التوقف'),
                value: 82,
                size: 0.34,
                when: 'agreed',
                at: 'stopped',
              },
              {
                label: w('2 are in the list twice', '2 مكرران في القائمة'),
                value: 80,
                size: 0.333,
                when: 'agreed',
                at: 'twice',
              },
            ],
          },
          { text: 'dryNothingSent', quiet: true, at: 'nothing' },
          { button: 'saveDraft', main: true, at: 'save', when: 'trying' },
        ],
      },
      card: {
        title: 'broadcasts',
        nav: 'settings',
        blocks: [
          {
            card: w('Spring lamps', 'مصابيح الربيع'),
            end: ['plain', 'broadcastDraft'],
            at: 'draft',
            unless: 'asked',
            parts: [
              { button: 'testTitle', icon: 'send', at: 'test' },
              { button: 'askReview', icon: 'eye', main: true, at: 'review' },
              { button: 'discardDraft', icon: 'trash', danger: true, at: 'discard' },
            ],
          },
          {
            card: w('Spring lamps', 'مصابيح الربيع'),
            end: ['wait', 'broadcastAsked'],
            at: 'waiting',
            when: 'asked',
            parts: [
              { text: w('Sent for approval by Lina', 'أرسلتها للموافقة لينا'), quiet: true },
              { button: 'approveReview', icon: 'eye', main: true, at: 'approve', when: 'owner' },
            ],
          },
          {
            ask: w('Would get it: 80', 'ستصل إلى: 80'),
            when: 'reading',
            at: 'question',
            parts: [
              { text: w('Have you read the words in both languages?', 'هل قرأت النص باللغتين؟') },
              {
                line: [
                  { button: 'cancel', at: 'cancel' },
                  { button: 'askSend', main: true, at: 'send', unless: 'owner' },
                  {
                    button: w('Approve for 80 customers', 'موافقة على الإرسال، العدد: 80'),
                    main: true,
                    at: 'agree',
                    when: 'owner',
                  },
                ],
              },
            ],
          },
        ],
      },
      going: {
        title: 'broadcasts',
        nav: 'settings',
        blocks: [
          {
            card: w('Spring lamps', 'مصابيح الربيع'),
            end: ['wait', 'broadcastSending'],
            at: 'going',
            unless: 'over',
            parts: [
              {
                figures: [
                  { label: 'broadcastSent', value: 30 },
                  { label: 'broadcastWaiting', value: 50 },
                  { label: 'broadcastRead', value: 12 },
                ],
              },
              {
                line: [
                  { button: 'pauseBroadcasts', icon: 'pause', at: 'pause' },
                  { button: 'stopBroadcast', danger: true, at: 'stop' },
                ],
              },
            ],
          },
          {
            card: w('Spring lamps', 'مصابيح الربيع'),
            end: ['bad', 'broadcastStopped'],
            at: 'over',
            when: 'over',
            parts: [
              {
                figures: [
                  { label: 'broadcastSent', value: 30 },
                  { label: w('Did not go', 'لم تخرج'), value: 50 },
                  { label: 'broadcastReplied', value: 4 },
                ],
              },
            ],
          },
        ],
      },
    },
    start: {
      page: 'write',
      bought: 'any',
      text: w('New oak lamps are here.', 'وصلت مصابيح البلوط الجديدة.'),
    },
    scenes: [
      {
        say: w(
          'Choose who gets it: by what they bought, by language, label and more. A manager can write it, an owner approves it.',
          'اختر من ستصله: حسب الشراء أو اللغة أو التصنيف وغير ذلك. يكتبها المدير ويوافق عليها المالك.',
        ),
        press: 'yes',
        look: 'who',
        then: { bought: 'yes' },
      },
      {
        say: w(
          '“{checkFirst}” counts them before anything leaves. Here, 240 customers fit.',
          '«{checkFirst}» يحسب عددهم قبل أن يخرج شيء. هنا يطابق 240 عميلًا.',
        ),
        show: { timed: true },
        press: 'check',
        then: { page: 'count' },
      },
      {
        say: w(
          'Then the number shrinks. Only people who agreed to such messages get one, and nobody who asked you to stop. 80 are left.',
          'ثم يصغر العدد. لا تصل إلا إلى من وافق على هذه الرسائل، ولا تصل إلى من طلب التوقف. يبقى 80.',
        ),
        show: { agreed: true },
        look: 'bars',
      },
      {
        say: w(
          'The owner reads the same count and approves. It goes at once or at the time you set, and its words are fixed.',
          'يقرأ المالك العدد نفسه ثم يوافق. تخرج فورًا أو في الموعد الذي حددته، ولا يتغير نصها بعد ذلك.',
        ),
        show: { page: 'card', asked: true, owner: true },
        press: 'approve',
        then: { reading: true },
      },
      {
        say: w(
          'A message that has left cannot be called back. “{stopBroadcast}” drops only those that still wait.',
          'الرسالة التي خرجت لا يمكن استرجاعها. «{stopBroadcast}» يلغي فقط الرسائل التي ما زالت تنتظر.',
        ),
        show: { page: 'going', reading: false },
        press: 'stop',
        look: 'going',
        then: { over: true },
      },
    ],
    practice: {
      start: { page: 'write', bought: 'yes', timed: true, trying: true },
      tasks: [
        {
          ask: w(
            'Write one line about new lamps, then see who would get it.',
            'اكتب سطرًا عن المصابيح الجديدة ثم اعرض من ستصله.',
          ),
          press: 'check',
          into: 'text',
          writes: w('Write the message first.', 'اكتب الرسالة أولًا.'),
          hint: w('The button with the eye counts the customers.', 'الزر الذي عليه عين يحسب العملاء.'),
          then: { page: 'count', agreed: true },
        },
        {
          ask: w('80 of 240 would get it. Save the draft.', 'ستصل إلى 80 من 240. احفظ المسودة.'),
          press: 'save',
          hint: w('The button is under the numbers.', 'الزر تحت الأرقام.'),
          then: { page: 'card' },
        },
        {
          ask: w('Try it on one person before anything else.', 'جرّبها على شخص واحد قبل أي شيء.'),
          press: 'test',
          hint: w('One button sends a test.', 'أحد الأزرار يرسل تجربة.'),
          then: { tested: true },
        },
        {
          ask: w(
            'The test was fine. Check the draft for approval.',
            'نجحت التجربة. راجع المسودة لطلب الموافقة.',
          ),
          press: 'review',
          hint: w('It is the button with the eye.', 'هو الزر الذي عليه عين.'),
          then: { reading: true },
        },
        {
          ask: w('Now ask the owner.', 'الآن اطلب موافقة المالك.'),
          press: 'send',
          hint: w('The button is in the question.', 'الزر داخل السؤال.'),
          then: { reading: false, asked: true },
        },
      ],
    },
    check: {
      ask: w(
        'A broadcast has a wrong price. 30 of 80 messages have left. What can you still do?',
        'في رسالة جماعية سعر خاطئ. خرجت 30 رسالة من 80. ماذا يمكنك أن تفعل؟',
      ),
      answers: [
        {
          text: w(
            'Stop it for good. The other 50 do not leave.',
            'أوقفها نهائيًا، فلا تخرج الرسائل الخمسون الباقية.',
          ),
          right: true,
          because: w(
            'Then write a new one. The 30 customers have the wrong price, so write to them too.',
            'ثم اكتب رسالة جديدة. وصل السعر الخاطئ إلى 30 عميلًا، فراسلهم أيضًا.',
          ),
        },
        {
          text: w('Call all of them back.', 'أسترجعها كلها.'),
          because: w(
            'A message that has left stays with the customer.',
            'الرسالة التي خرجت تبقى لدى العميل.',
          ),
        },
        {
          text: w('Pause it, correct the price and go on.', 'أوقفها مؤقتًا وأصحح السعر ثم أكمل.'),
          because: w(
            'An approved text cannot be changed. After a pause the same words would leave.',
            'لا يمكن تغيير نص موافق عليه. بعد الإيقاف المؤقت تخرج الكلمات نفسها.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/broadcasts',
      stops: [
        {
          at: '{broadcastNew}',
          say: w(
            'Write a draft here. Nothing leaves until an owner approves it.',
            'اكتب مسودة هنا. لا يخرج شيء قبل موافقة المالك.',
          ),
          wait: forLeads,
        },
        {
          at: '{testFind}',
          say: w(
            '“{testTitle}” sends the real message to one person. Choose yourself or a colleague.',
            '«{testTitle}» يرسل الرسالة الفعلية إلى شخص واحد. اختر نفسك أو زميلًا.',
          ),
          wait: w('This stands under a saved draft.', 'يظهر هذا تحت مسودة محفوظة.'),
        },
        {
          at: '{approveReview}',
          say: w(
            'Careful: after this check and your approval, the message goes to real customers.',
            'انتبه: بعد هذه المراجعة وموافقتك تخرج الرسالة إلى عملاء حقيقيين.',
          ),
          wait: w(
            'Only an owner sees this, and only while a broadcast waits for approval. A manager asks for the approval instead.',
            'لا يراه إلا المالك، وفقط عندما تنتظر رسالة جماعية الموافقة. أما المدير فيطلب الموافقة.',
          ),
        },
      ],
    },
  },
  'outreach-history': {
    pages: {
      history: {
        title: 'outreachHistory',
        nav: 'settings',
        blocks: [
          {
            choice: 'whichFollowup',
            chosen: 'kind',
            at: 'kinds',
            options: [
              { at: 'every', label: 'anyFollowup' },
              { at: 'offers', label: 'flowOfferSent' },
            ],
          },
          {
            choice: null,
            chosen: 'side',
            at: 'sides',
            options: [
              { at: 'finished', label: 'outreachDone' },
              { at: 'planned', label: 'outreachPlanned' },
            ],
          },
          {
            card: null,
            at: 'done',
            unless: 'waiting',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: 'broadcasts',
                    state: ['good', 'broadcastDelivered'],
                    unless: 'offers',
                    at: 'sara',
                  },
                  {
                    title: karim,
                    person: true,
                    note: 'why_paid',
                    state: ['plain', 'stoppedState'],
                    at: 'karim',
                  },
                  {
                    title: mona,
                    person: true,
                    note: 'why_noTemplate',
                    state: ['plain', 'taskState'],
                    at: 'mona',
                  },
                ],
              },
            ],
          },
          {
            card: null,
            at: 'waits',
            when: 'waiting',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: 'why_quietHours',
                    end: { time: '09:00' },
                    state: ['wait', 'broadcastWaiting'],
                    at: 'later',
                  },
                ],
              },
            ],
          },
        ],
      },
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          {
            message: w('Can I think about the bookcase?', 'هل يمكنني التفكير في خزانة الكتب؟'),
            from: 'customer',
          },
          { rows: [{ title: 'taskState', note: 'why_noTemplate', icon: 'tasks', at: 'todo' }] },
        ],
      },
    },
    start: { page: 'history', kind: 'every', side: 'finished' },
    scenes: [
      {
        say: w(
          'Every message that left by itself stands here. So does each one that did not leave.',
          'كل رسالة خرجت تلقائيًا موجودة هنا. وكذلك كل رسالة لم تخرج.',
        ),
        look: 'done',
      },
      {
        say: w(
          'The reason stands beside the name. Karim got no reminder because he had already paid.',
          'السبب مكتوب بجانب الاسم. لم يصل تذكير إلى كريم لأنه دفع بالفعل.',
        ),
        look: 'karim',
      },
      {
        say: w(
          '“{taskState}” means that no message went. A person has to write to this customer.',
          '«{taskState}» تعني أن الرسالة لم تخرج. على شخص أن يراسل هذا العميل.',
        ),
        look: 'mona',
      },
      {
        say: w(
          'Choose one kind, and the list keeps only that.',
          'اختر نوعًا واحدًا فتبقى القائمة لهذا النوع فقط.',
        ),
        press: 'offers',
        look: 'kinds',
        then: { kind: 'offers', offers: true },
      },
      {
        say: w(
          '“{outreachPlanned}” shows what has not left yet, when it goes and what holds it back.',
          '«{outreachPlanned}» يعرض ما لم يخرج بعد، وموعد خروجه وما يؤخره.',
        ),
        show: { kind: 'every', offers: false },
        press: 'planned',
        then: { side: 'planned', waiting: true },
      },
    ],
    practice: {
      start: { page: 'history', kind: 'every', side: 'finished' },
      tasks: [
        {
          ask: w('Keep only the follow-ups to offers.', 'أبقِ متابعات العروض فقط.'),
          press: 'offers',
          hint: w('The kinds stand at the top.', 'الأنواع في الأعلى.'),
          then: { kind: 'offers', offers: true },
        },
        {
          ask: w('See what has not left yet.', 'اعرض ما لم يخرج بعد.'),
          press: 'planned',
          hint: w('Two buttons change the list.', 'زران يغيّران القائمة.'),
          then: { side: 'planned', waiting: true },
        },
        {
          ask: w('Go back to the finished ones.', 'ارجع إلى ما انتهى.'),
          press: 'finished',
          hint: w('The button is beside “{outreachPlanned}”.', 'الزر بجانب «{outreachPlanned}».'),
          then: { side: 'finished', waiting: false },
        },
        {
          ask: w(
            'Somebody still has to write to one of these customers. Open that chat.',
            'ما زال على أحد أن يراسل واحدًا من هؤلاء. افتح محادثته.',
          ),
          press: 'mona',
          hint: w('Look for “{taskState}”.', 'ابحث عن «{taskState}».'),
          then: { page: 'chat' },
        },
      ],
    },
    real: {
      href: '/settings/history',
      stops: [
        {
          at: '{outreachPlanned}',
          say: w(
            'See what leaves next. You see the customers of the teams that you lead.',
            'اعرض ما سيخرج لاحقًا. ترى عملاء الفرق التي تقودها.',
          ),
          wait: loading,
        },
        {
          at: '{outreachDone}',
          say: w(
            'Go back to what left or stopped. Press a name to read the chat.',
            'ارجع إلى ما خرج أو توقف. اضغط اسمًا لقراءة المحادثة.',
          ),
          wait: loading,
        },
      ],
    },
  },
  'message-costs': {
    pages: {
      costs: {
        title: 'costsTitle',
        nav: 'settings',
        blocks: [
          {
            figures: [
              { label: 'costsSoFar', value: { money: 20500 }, at: 'spent' },
              { label: 'costsDelivered', value: 1840 },
              { label: 'costsFree', value: 1210, at: 'free' },
            ],
            at: 'figures',
          },
          {
            card: 'costsLimitUsed',
            at: 'limit',
            parts: [{ bars: [{ label: { money: 25000 }, value: { percent: 82 }, size: 0.82 }] }],
          },
          {
            card: 'costsTable',
            at: 'table',
            parts: [
              {
                rows: [
                  { title: 'kind_marketing', note: 'costsFollowup', end: { money: 18200 } },
                  { title: 'kind_service', note: 'costsInChat', end: 'costsFree' },
                ],
              },
            ],
          },
        ],
      },
      limits: {
        title: 'costsSwitchTitle',
        nav: 'settings',
        blocks: [
          { toggle: 'costsSwitch', on: 'paid', at: 'paid' },
          {
            sides: [
              [{ field: 'costsCap', fill: 'cap', at: 'cap' }],
              [{ field: 'costsWarn', value: { percent: 80 } }],
            ],
            at: 'boxes',
          },
          { state: ['good', 'saved'], when: 'done', at: 'done' },
          { button: 'costsSave', main: true, at: 'save' },
          {
            card: w('While it is off', 'أثناء الإيقاف'),
            at: 'off',
            unless: 'paid',
            parts: [
              {
                rows: [
                  {
                    title: 'broadcasts',
                    icon: 'megaphone',
                    end: w('wait 3 days at most', 'تنتظر 3 أيام على الأكثر'),
                  },
                  { title: 'flowSurvey', icon: 'star', end: w('is not sent', 'لا يُرسل') },
                  { title: 'reminders', icon: 'calendar', end: w('become tasks', 'تصبح مهام') },
                ],
              },
            ],
          },
        ],
      },
      prices: {
        title: 'pricesTitle',
        nav: 'settings',
        blocks: [
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: 'kind_marketing',
                    note: w('Valid from 1 January', 'يسري من 1 يناير'),
                    icon: 'coins',
                    end: { money: 38 },
                    at: 'marketing',
                  },
                  {
                    title: 'freeTitle',
                    note: w('Each month, for each number', 'كل شهر، لكل رقم'),
                    icon: 'reply',
                    end: 1000,
                    unless: 'adding',
                    at: 'replies',
                  },
                ],
              },
            ],
          },
          { field: 'pricesEach', fill: 'price', at: 'price', when: 'adding' },
          { field: 'pricesFrom', value: { date: '2026-02-01' }, when: 'adding' },
          { button: 'pricesSave', main: true, at: 'keep', when: 'adding' },
          { button: 'pricesUpload', icon: 'upload', at: 'upload', unless: 'adding' },
          { card: 'costsAi', parts: [{ text: 'costsAiHelp', quiet: true }], at: 'ai', unless: 'adding' },
        ],
      },
    },
    start: { page: 'costs', paid: true, cap: '250' },
    scenes: [
      {
        say: w(
          'WhatsApp charges for some messages, and many replies are free. Here you see what this month has cost so far.',
          'يحاسبك واتساب على بعض الرسائل، وكثير من الردود مجاني. هنا ترى تكلفة هذا الشهر حتى الآن.',
        ),
        look: 'figures',
      },
      {
        say: w(
          'The bar is your limit. When it is full, paid follow-ups wait for room, up to three days. Replies to customers go on.',
          'الشريط هو حدك الشهري. عند امتلائه تنتظر المتابعات المدفوعة ثلاثة أيام على الأكثر. يستمر الرد على العملاء.',
        ),
        look: 'limit',
      },
      {
        say: w(
          'Somebody who manages every team sets the limit. You are warned at the share you choose, before it is full.',
          'يضع الحد من يدير كل الفرق. يصلك تنبيه عند النسبة التي تختارها قبل امتلائه.',
        ),
        show: { page: 'limits' },
        press: 'save',
        look: 'boxes',
        then: { done: true },
      },
      {
        say: w(
          'Need to stop the spending today? Turn this off. Your team still answers customers.',
          'هل تريد وقف الإنفاق اليوم؟ أوقف هذا المفتاح. يستمر فريقك في الرد على العملاء.',
        ),
        show: { done: false },
        press: 'paid',
        then: { paid: false },
      },
      {
        say: w(
          'The cost is right only with your provider’s prices. Copy each one with the day it starts, and the free replies too.',
          'لا تصح التكلفة إلا بأسعار مزودك. انقل كل سعر مع يوم بدايته، والردود المجانية أيضًا.',
        ),
        show: { page: 'prices' },
        look: 'list',
      },
    ],
    practice: {
      start: { page: 'limits', paid: true },
      tasks: [
        {
          ask: w('Write a limit of 250 for each month, then save.', 'اكتب حدًا شهريًا قدره 250 ثم احفظ.'),
          press: 'save',
          into: 'cap',
          writes: w('Write 250 in the box for the limit first.', 'اكتب 250 في خانة الحد أولًا.'),
          hint: w('The button is under the boxes.', 'الزر تحت الخانات.'),
          then: { page: 'prices', adding: true },
        },
        {
          ask: w(
            'From February one marketing message costs 0.40. Write the new price, then save.',
            'من فبراير تكلف رسالة التسويق 0.40. اكتب السعر الجديد ثم احفظ.',
          ),
          press: 'keep',
          into: 'price',
          writes: w('Write 0.40 as the price first.', 'اكتب 0.40 في خانة السعر أولًا.'),
          hint: w('The day it starts is filled in. Save under it.', 'يوم البداية مكتوب. الحفظ تحته.'),
          then: { page: 'costs' },
        },
      ],
    },
    real: {
      href: '/settings/costs',
      stops: [
        {
          at: '{costsTable}',
          say: w(
            'See which country and which kind of message costs most. “{fileExport}” gives you a file.',
            'اعرف أي دولة وأي نوع من الرسائل يكلف أكثر. يعطيك «{fileExport}» ملفًا.',
          ),
          wait: loading,
        },
        {
          at: '{costsSwitchTitle}',
          say: w('The switch and the limit for each month stand here.', 'هنا مفتاح الإيقاف والحد الشهري.'),
          wait: loading,
        },
        {
          at: '{pricesAdd}',
          say: w(
            'Enter a price from your provider. An old price stays right for its own days, so use “{remove}” only for a mistake.',
            'أدخل سعرًا من مزودك. يبقى السعر القديم صحيحًا لأيامه، فلا تستخدم «{remove}» إلا لتصحيح خطأ.',
          ),
          wait: forLeads,
        },
      ],
    },
  },
  invoices: {
    pages: {
      enter: {
        title: 'invoiceEnter',
        nav: 'settings',
        blocks: [
          { field: 'costsKind', value: 'kind_marketing' },
          { field: 'invoiceQuantity', fill: 'quantity', at: 'quantity' },
          { field: 'invoiceAmount', fill: 'amount', at: 'amount' },
          {
            line: [
              { button: 'invoiceSave', main: true, at: 'compare' },
              { button: 'invoiceUpload', icon: 'upload', at: 'upload' },
            ],
          },
        ],
      },
      compare: {
        title: 'invoicesTitle',
        nav: 'settings',
        blocks: [
          {
            figures: [
              { label: 'invoiceOnIt', value: { money: 18600 } },
              { label: 'invoiceHere', value: { money: 18200 } },
              { label: 'invoiceGapMore', value: { money: 400 }, at: 'gap' },
            ],
            at: 'figures',
          },
          {
            card: 'kind_marketing',
            end: ['wait', w('10 extra on the invoice', '10 زيادة في الفاتورة')],
            at: 'line',
            unless: 'explained',
            parts: [
              { text: 'hint_outside', quiet: true, at: 'maybe' },
              { field: 'invoiceReason', fill: 'why', tall: true, at: 'why' },
              { button: 'invoiceReasonSave', at: 'keep' },
            ],
          },
          {
            card: 'kind_marketing',
            end: ['good', 'invoiceHasReason'],
            at: 'solved',
            when: 'explained',
            parts: [{ text: { from: 'why' } }],
          },
          { button: 'invoiceClose', icon: 'lock', main: true, at: 'close', unless: 'closed' },
          {
            state: ['good', w('Settled by Huda', 'اعتمدتها هدى')],
            icon: 'lock',
            when: 'closed',
            at: 'closed',
          },
          { button: 'invoiceReopen', icon: 'undo', at: 'reopen', when: 'closed' },
        ],
      },
    },
    start: { page: 'enter' },
    scenes: [
      {
        say: w(
          'Once a month, type what your provider’s invoice says, or upload its lines. Then press “{invoiceSave}”.',
          'مرة كل شهر اكتب ما تقوله فاتورة مزودك أو ارفع بنودها. ثم اضغط «{invoiceSave}».',
        ),
        show: { quantity: '490', amount: '186.00' },
        press: 'compare',
        then: { page: 'compare' },
      },
      {
        say: w(
          'The invoice stands beside what was counted here. The third amount is the gap between them.',
          'تظهر الفاتورة بجانب ما حُسب هنا. المبلغ الثالث هو الفرق بينهما.',
        ),
        look: 'figures',
      },
      {
        say: w(
          'For each line that differs, the page lists what may explain it. Another tool may use the same number.',
          'لكل بند مختلف تعرض الصفحة ما قد يفسر الفرق. ربما تستخدم أداة أخرى الرقم نفسه.',
        ),
        look: 'maybe',
      },
      {
        say: w(
          'Write the reason and save it. If you find none, ask the provider before you pay.',
          'اكتب السبب واحفظه. إن لم تجد سببًا فاسأل المزود قبل أن تدفع.',
        ),
        show: { why: w('Our booking tool sent 10.', 'أرسلت أداة الحجز 10 رسائل.') },
        press: 'keep',
        look: 'why',
        then: { explained: true },
      },
      {
        say: w(
          'When every gap has a reason, press “{invoiceClose}”. The lines are then locked until somebody opens them again.',
          'عندما يكون لكل فرق سبب، اضغط «{invoiceClose}». تُقفل البنود حتى يفتحها أحد من جديد.',
        ),
        press: 'close',
        then: { closed: true },
      },
    ],
    practice: {
      start: { page: 'enter', quantity: '490' },
      tasks: [
        {
          ask: w(
            'The invoice says 186.00. Write it, then compare.',
            'تقول الفاتورة 186.00. اكتب المبلغ ثم قارن.',
          ),
          press: 'compare',
          into: 'amount',
          writes: w('Write 186.00 as the amount first.', 'اكتب 186.00 في خانة المبلغ أولًا.'),
          hint: w('The button that compares is under the amount.', 'زر المقارنة تحت المبلغ.'),
          then: { page: 'compare' },
        },
        {
          ask: w(
            'Your booking tool sent 10 messages. Write that as the reason and save.',
            'أرسلت أداة الحجز 10 رسائل. اكتب ذلك سببًا واحفظه.',
          ),
          press: 'keep',
          into: 'why',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          hint: w('The button is right under the reason.', 'الزر تحت السبب مباشرة.'),
          then: { explained: true },
        },
        {
          ask: w('Nothing is open any more. Settle the invoice.', 'لم يبق شيء دون تفسير. اعتمد الفاتورة.'),
          press: 'close',
          hint: w('It is the button with the lock.', 'هو الزر الذي عليه قفل.'),
          then: { closed: true },
        },
      ],
    },
    real: {
      href: '/settings/invoices',
      stops: [
        {
          at: '{invoicesTitle}',
          say: w(
            'Choose the month beside this title. An invoice that is not settled shows its gaps below.',
            'اختر الشهر بجانب هذا العنوان. الفاتورة غير المعتمدة تعرض فروقها في الأسفل.',
          ),
          wait: loading,
        },
        {
          at: '{invoiceClose}',
          say: w(
            'Press this once every gap has a reason. Today stops asking for this month. A wrong one goes with “{invoiceRemove}”.',
            'اضغط هذا عندما يكون لكل فرق سبب. تتوقف صفحة اليوم عن السؤال عن هذا الشهر. أما الفاتورة الخاطئة فاحذفها بـ«{invoiceRemove}».',
          ),
          wait: w(
            'This stands under an invoice that is not settled yet, for somebody who manages every team.',
            'يظهر هذا تحت فاتورة لم تُعتمد بعد، لمن يدير كل الفرق.',
          ),
        },
      ],
    },
  },
  'stop-all': {
    pages: {
      followups: {
        title: 'autoFollowups',
        nav: 'settings',
        blocks: [
          {
            card: w('Turned on: 3', 'المتابعات المشغّلة: 3'),
            at: 'bar',
            unless: 'paused',
            parts: [{ button: 'pauseAll', icon: 'pause', main: true, at: 'stop' }],
          },
          {
            card: 'followupsPaused',
            end: ['wait', 'flowPaused'],
            at: 'held',
            when: 'paused',
            parts: [
              {
                text: w(
                  'Paused by Huda at 14:05. Your team can still write to customers.',
                  'أوقفتها هدى الساعة 14:05. ما زال فريقك يستطيع مراسلة العملاء.',
                ),
                quiet: true,
              },
              { button: 'resume', icon: 'play', main: true, at: 'resume' },
            ],
          },
          {
            card: 'flowOfferSent',
            end: ['good', 'flowOn'],
            at: 'offer',
            unless: 'offeroff',
            parts: [{ button: 'pause', icon: 'pause', at: 'one' }],
          },
          {
            card: 'flowOfferSent',
            end: ['wait', 'flowPaused'],
            at: 'offerheld',
            when: 'offeroff',
            parts: [{ button: 'resume', icon: 'play', at: 'oneagain' }],
          },
        ],
      },
      reach: {
        title: 'followupsPaused',
        nav: 'settings',
        blocks: [
          {
            sides: [
              [
                {
                  card: w('Stops', 'يتوقف'),
                  at: 'stops',
                  parts: [
                    {
                      rows: [
                        { title: 'autoFollowups', icon: 'pause' },
                        { title: 'broadcasts', icon: 'pause' },
                        { title: 'flowManual', icon: 'pause' },
                      ],
                    },
                  ],
                },
              ],
              [
                {
                  card: w('Goes on', 'يستمر'),
                  at: 'goes',
                  parts: [
                    {
                      rows: [
                        { title: w('Replies of your team', 'ردود فريقك'), icon: 'reply' },
                        { title: w('The agent', 'المساعد الآلي'), icon: 'chat' },
                        { title: w('Answers to comments', 'ردود التعليقات'), icon: 'comments' },
                      ],
                    },
                  ],
                },
              ],
            ],
          },
        ],
      },
      later: {
        title: 'followupsPaused',
        nav: 'settings',
        blocks: [
          {
            card: w('After three days', 'بعد ثلاثة أيام'),
            at: 'later',
            parts: [
              {
                rows: [
                  { title: 'broadcasts', icon: 'megaphone', end: w('dropped', 'تُلغى') },
                  { title: 'autoFollowups', icon: 'refresh', end: w('dropped', 'تُلغى') },
                  { title: 'flowManual', icon: 'edit', end: w('a task', 'مهمة') },
                ],
              },
            ],
          },
          {
            text: w('A reminder by date becomes a task on its day.', 'يصبح التذكير بالتاريخ مهمة في يومه.'),
            quiet: true,
          },
        ],
      },
    },
    start: { page: 'followups' },
    scenes: [
      {
        say: w(
          'Is something wrong going out to customers? Press “{pauseAll}”. Somebody who manages every team can do it.',
          'هل يخرج شيء خاطئ إلى العملاء؟ اضغط «{pauseAll}». يستطيع ذلك من يدير كل الفرق.',
        ),
        press: 'stop',
        look: 'bar',
        then: { paused: true },
      },
      {
        say: w(
          'From now on no follow-up, broadcast or planned message leaves. What has already left cannot be called back.',
          'من الآن لا تخرج أي متابعة أو رسالة جماعية أو رسالة مجدولة. ما خرج من قبل لا يمكن استرجاعه.',
        ),
        show: { page: 'reach' },
        look: 'stops',
      },
      {
        say: w(
          'Your team goes on answering. So do the agent and the answers to comments. Each of those has its own switch.',
          'يستمر فريقك في الرد. وكذلك المساعد الآلي وردود التعليقات، ولكل منهما مفتاحه الخاص.',
        ),
        look: 'goes',
      },
      {
        say: w(
          'Messages wait here, but not forever. After three days most are dropped. What your team planned becomes a task.',
          'تنتظر الرسائل هنا، لكن ليس دائمًا. بعد ثلاثة أيام يُلغى معظمها. ويصبح ما خطط له فريقك مهمة.',
        ),
        show: { page: 'later' },
        look: 'later',
      },
      {
        say: w(
          'Put the mistake right first. Then press “{resume}”. Each message is checked once more before it leaves.',
          'أصلح الخطأ أولًا، ثم اضغط «{resume}». تُراجع كل رسالة مرة أخرى قبل خروجها.',
        ),
        show: { page: 'followups' },
        press: 'resume',
        look: 'held',
        then: { paused: false },
      },
    ],
    practice: {
      start: { page: 'followups' },
      tasks: [
        {
          ask: w(
            'Customers get a message with a wrong price. Stop everything.',
            'تصل إلى العملاء رسالة بسعر خاطئ. أوقف كل شيء.',
          ),
          press: 'stop',
          hint: w('The button is at the top of the page.', 'الزر في أعلى الصفحة.'),
          then: { paused: true },
        },
        {
          ask: w(
            'Only the message about offers was wrong. Hold that one.',
            'الخطأ في رسالة العروض فقط. أوقفها وحدها.',
          ),
          press: 'one',
          hint: w('Each follow-up has its own button.', 'لكل متابعة زر خاص بها.'),
          then: { offeroff: true },
        },
        {
          ask: w('Now let the others start again.', 'الآن دع البقية تعمل من جديد.'),
          press: 'resume',
          hint: w('The button is in the first card.', 'الزر في البطاقة الأولى.'),
          then: { paused: false },
        },
      ],
    },
    check: {
      ask: w(
        'You paused everything. Who can still write to customers?',
        'أوقفت كل شيء. من ما زال يستطيع مراسلة العملاء؟',
      ),
      answers: [
        {
          text: w('My team, and the agent if it is on.', 'فريقي، والمساعد الآلي إن كان مشغّلًا.'),
          right: true,
          because: w(
            'If the agent is the one that writes something wrong, switch it off on its own page too.',
            'إذا كان المساعد الآلي هو من يكتب شيئًا خاطئًا، فأوقفه أيضًا من صفحته.',
          ),
        },
        {
          text: w('Nobody.', 'لا أحد.'),
          because: w('Replies in the inbox go on as before.', 'تستمر الردود في الوارد كما كانت.'),
        },
        {
          text: w('Only broadcasts still leave.', 'الرسائل الجماعية فقط ما زالت تخرج.'),
          because: w('Broadcasts are held as well.', 'الرسائل الجماعية متوقفة أيضًا.'),
        },
      ],
    },
    real: {
      href: '/settings/followups',
      stops: [
        {
          at: '{pauseChannels}',
          say: w(
            'Here you hold one channel only, or only what your team planned.',
            'هنا توقف قناة واحدة فقط، أو ما خطط له فريقك فقط.',
          ),
          wait: w(
            'Only somebody who manages every team sees this. Know who that is before the day you need them.',
            'لا يرى هذا إلا من يدير كل الفرق. اعرف من هو قبل أن تحتاج إليه.',
          ),
        },
        {
          at: '{pauseAll}',
          say: w(
            'Remember this place. Do not press it now: it holds the automatic messages to all your real customers.',
            'تذكّر هذا المكان. لا تضغطه الآن، فهو يوقف الرسائل التلقائية إلى كل عملائك الحقيقيين.',
          ),
          wait: w(
            'The button is here while a follow-up is on, for somebody who manages every team. Broadcasts have their own pause on their page.',
            'يظهر الزر ما دامت متابعة مشغّلة، لمن يدير كل الفرق. وللرسائل الجماعية زر إيقاف في صفحتها.',
          ),
        },
      ],
    },
  },
} satisfies Lessons;
