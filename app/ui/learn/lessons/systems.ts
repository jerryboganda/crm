import { w, type Lessons } from '../content.ts';

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const omar = w('Omar', 'عمر');
const lina = w('Lina', 'لينا');
const huda = w('Huda', 'هدى');
const support = w('Support', 'الدعم');
const loading = w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.');

export const content = {
  website: {
    pages: {
      connections: {
        title: 'connections',
        nav: 'settings',
        blocks: [
          {
            card: 'siteTitle',
            at: 'site',
            end: ['good', 'isConnected'],
            when: 'saved',
            parts: [
              { button: 'checkSite', icon: 'refresh', at: 'compare' },
              { text: 'comparing', quiet: true, when: 'compared' },
            ],
          },
          {
            card: 'siteTitle',
            at: 'form',
            end: ['plain', 'isNotConnected'],
            unless: 'saved',
            parts: [
              { field: 'shopAddress', fill: 'shop', at: 'shop' },
              { field: 'paymentPage', fill: 'pay', at: 'pay' },
              { button: 'saveSite', main: true, at: 'save' },
            ],
          },
          {
            card: 'signingKey',
            at: 'signing',
            when: 'saved',
            parts: [
              { text: 'copyKeyNow', when: 'key' },
              { state: ['plain', w('your key', 'مفتاحك')], icon: 'key', when: 'key', at: 'key' },
              { toggle: 'stopOldKey', on: 'stopOld', at: 'stopOld', when: 'had' },
              { button: 'newCommerceKey', icon: 'key', at: 'make' },
            ],
          },
          {
            card: 'chatwoot',
            at: 'messages',
            end: ['plain', 'isConnected'],
            when: 'ending',
            parts: [{ button: 'disconnect', danger: true, at: 'disconnect' }],
          },
        ],
      },
      order: {
        title: 'sales',
        nav: 'sales',
        blocks: [
          {
            rows: [
              {
                title: sara,
                note: w('Oak lamp', 'مصباح بلوط'),
                person: true,
                end: { money: 32000 },
                state: ['wait', 'awaiting'],
                unless: 'paid',
                at: 'open',
              },
              {
                title: sara,
                note: w('Oak lamp', 'مصباح بلوط'),
                person: true,
                end: { money: 32000 },
                state: ['good', 'verified'],
                when: 'paid',
                at: 'done',
              },
              {
                title: karim,
                note: w('Desk', 'مكتب'),
                person: true,
                end: { money: 90000 },
                state: ['wait', 'awaiting'],
              },
            ],
          },
          {
            state: ['good', w('A signed event came from your website', 'وصل حدث موقّع من موقعك')],
            icon: 'globe',
            when: 'paid',
            at: 'event',
          },
        ],
      },
    },
    start: { page: 'connections' },
    scenes: [
      {
        say: w(
          'Give the app the address of your shop. Ask whoever runs your website for it.',
          'أعطِ التطبيق عنوان متجرك. اطلبه من مسؤول موقعك.',
        ),
        look: 'shop',
        show: { shop: w('https://shop.example.com', 'https://shop.example.com') },
      },
      {
        say: w(
          'No shop that can answer the app? Write only a payment page. The app adds the order number and the price.',
          'متجرك لا يستطيع الرد على التطبيق؟ اكتب صفحة الدفع وحدها. يضيف التطبيق رقم الطلب والسعر.',
        ),
        look: 'pay',
        show: { shop: false, pay: w('https://pay.example.com', 'https://pay.example.com') },
      },
      {
        say: w(
          'With a shop address, prices and orders are compared once a day. “{checkSite}” does it at once.',
          'مع عنوان المتجر تُقارن الأسعار والطلبات مرة كل يوم. وزر «{checkSite}» يفعل ذلك فورًا.',
        ),
        look: 'compare',
        show: { saved: true, pay: false },
        press: 'compare',
        then: { compared: true },
      },
      {
        say: w(
          'Create a signing key for your website. It is shown once, so give it to your developer the same day.',
          'أنشئ مفتاح توقيع لموقعك. يظهر مرة واحدة، فسلّمه إلى المطور في اليوم نفسه.',
        ),
        look: 'signing',
        press: 'make',
        then: { key: true },
      },
      {
        say: w(
          'When Sara pays on your website, it sends a signed event. The order turns paid, and nobody types anything.',
          'عندما تدفع سارة على موقعك، يرسل الموقع حدثًا موقّعًا. فيصبح الطلب مدفوعًا دون أن يكتب أحد شيئًا.',
        ),
        look: 'done',
        show: { page: 'order', paid: true },
      },
    ],
    practice: {
      start: { page: 'connections' },
      tasks: [
        {
          ask: w(
            'Write a made-up address for your shop, then save it.',
            'اكتب عنوانًا من خيالك لمتجرك، ثم احفظه.',
          ),
          press: 'save',
          into: 'shop',
          writes: w('The first field is still empty.', 'الحقل الأول ما زال فارغًا.'),
          hint: w(
            'Write in the first field, then use the filled button.',
            'اكتب في الحقل الأول، ثم استخدم الزر الملوّن.',
          ),
          then: { saved: true },
        },
        {
          ask: w(
            'A price changed on the website a minute ago. Do not wait for tomorrow.',
            'تغيّر سعر على الموقع قبل دقيقة. لا تنتظر إلى الغد.',
          ),
          press: 'compare',
          hint: w('Look at the top, in the card of your website.', 'انظر في الأعلى، داخل بطاقة موقعك.'),
          then: { compared: true },
        },
        {
          ask: w('Your website needs a key. Make one.', 'يحتاج موقعك إلى مفتاح. أنشئ واحدًا.'),
          press: 'make',
          hint: w('It is the button with a small key.', 'هو الزر الذي عليه مفتاح صغير.'),
          then: { key: true, had: true },
        },
        {
          ask: w(
            'A stranger saw that key. The next one must stop it at once.',
            'رأى شخص غريب هذا المفتاح. يجب أن يوقفه المفتاح التالي فورًا.',
          ),
          press: 'stopOld',
          hint: w(
            'Read the switch above the key button. Without it, the old key works one more day.',
            'اقرأ المفتاح الموجود فوق زر الإنشاء. من دونه يعمل القديم ليوم إضافي.',
          ),
          then: { stopOld: true, key: false },
        },
        {
          ask: w('Now make the new key.', 'أنشئ الآن المفتاح الجديد.'),
          press: 'make',
          hint: w('It is the same button as before.', 'هو الزر نفسه الذي استخدمته قبل قليل.'),
          then: { key: true, stopOld: false },
        },
      ],
    },
    real: {
      href: '/settings/connections',
      stops: [
        {
          at: '{shopAddress}',
          say: w(
            'The address of your shop goes here. The app reads from it, so save only an address that is yours.',
            'هنا يُكتب عنوان متجرك. يقرأ التطبيق منه، فلا تحفظ إلا عنوانًا تملكه.',
          ),
          wait: loading,
        },
        {
          at: '{newCommerceKey}',
          say: w(
            'This makes a real key. Press it only when your developer is ready to take it.',
            'ينشئ هذا مفتاحًا حقيقيًا. اضغطه فقط عندما يكون المطور مستعدًا لاستلامه.',
          ),
          wait: loading,
        },
        {
          at: '{disconnect}',
          say: w(
            'Your message inbox or website stands beside this. Disconnect it, and its events are refused at once.',
            'بجانب هذا الزر صندوق رسائلك أو موقعك. إذا فصلته رُفضت أحداثه فورًا.',
          ),
          wait: w(
            'This button appears when a system is connected. If you see “{setUpMessages}”, begin there.',
            'يظهر هذا الزر عندما يكون هناك نظام متصل. إذا رأيت «{setUpMessages}» فابدأ منه.',
          ),
        },
      ],
    },
  },

  'ad-accounts': {
    pages: {
      accounts: {
        title: 'adTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'adAccounts',
            at: 'list',
            when: 'linked',
            parts: [
              {
                rows: [
                  {
                    title: w('Noor Home ads', 'إعلانات نور هوم'),
                    note: 'adNever',
                    state: ['wait', 'costReading'],
                    unless: 'read',
                    icon: 'megaphone',
                  },
                  {
                    title: w('Noor Home ads', 'إعلانات نور هوم'),
                    note: w('Read today at 10:12', 'قُرئ اليوم 10:12'),
                    state: ['good', 'isConnected'],
                    when: 'read',
                    unless: 'hurt',
                    icon: 'megaphone',
                    at: 'fine',
                  },
                  {
                    title: w('Noor Home ads', 'إعلانات نور هوم'),
                    note: 'adToken',
                    state: ['bad', 'needsYou'],
                    when: 'broken',
                    icon: 'megaphone',
                    at: 'bad',
                  },
                  {
                    title: w('Noor Home ads', 'إعلانات نور هوم'),
                    note: w('The costs so far stay', 'تبقى التكاليف السابقة'),
                    state: ['plain', 'isNotConnected'],
                    when: 'stopped',
                    icon: 'megaphone',
                  },
                ],
              },
              {
                line: [
                  { button: 'adRefresh', icon: 'refresh', at: 'refresh' },
                  { button: 'adChange', at: 'change' },
                ],
                unless: 'stopped',
              },
              { field: 'cvToken', fill: 'token', at: 'newToken', when: 'changing' },
              { button: 'adSave', main: true, at: 'save', when: 'changing' },
              {
                line: [
                  { button: 'adStop', at: 'stop' },
                  { button: 'adRemove', danger: true, at: 'remove' },
                ],
                unless: 'stopped',
              },
            ],
          },
          {
            card: 'adAdd',
            at: 'form',
            unless: 'linked',
            parts: [
              { field: 'adNumber', fill: 'number', at: 'number' },
              { field: 'cvToken', fill: 'token', at: 'token' },
              { field: 'adFrom', value: { date: '2026-01-01' }, at: 'from' },
              { button: 'adConnect', main: true, at: 'connect' },
            ],
          },
        ],
      },
      report: {
        title: 'repCampaigns',
        nav: 'overview',
        blocks: [
          {
            bars: [
              { label: w('Oak lamp', 'مصباح بلوط'), value: { money: 42000 }, size: 1 },
              { label: w('Bookcase', 'خزانة كتب'), value: { money: 27500 }, size: 0.65 },
              { label: w('Desk', 'مكتب'), value: { money: 9000 }, size: 0.21 },
            ],
            at: 'costs',
          },
          { text: w('Cost of each campaign this month', 'تكلفة كل حملة هذا الشهر'), quiet: true },
        ],
      },
    },
    start: { page: 'accounts' },
    scenes: [
      {
        say: w(
          'Connect your ad account at Meta. The app reads the costs and never changes an ad or a budget.',
          'اربط حسابك الإعلاني لدى ميتا. يقرأ التطبيق التكاليف ولا يغيّر إعلانًا ولا ميزانية.',
        ),
        look: 'form',
      },
      {
        say: w(
          'It needs the account number and a token from Meta that may only read. The token is never shown again.',
          'يحتاج إلى رقم الحساب ورمز من ميتا للقراءة فقط. ولا يظهر الرمز مرة أخرى.',
        ),
        look: 'token',
        show: { number: w('your account number', 'رقم حسابك'), token: w('your token', 'رمزك') },
      },
      {
        say: w(
          'The first reading starts at once, from the day you chose. After that it reads several times a day.',
          'تبدأ القراءة الأولى فورًا، من اليوم الذي اخترته. ثم يقرأ عدة مرات في اليوم.',
        ),
        look: 'list',
        show: { linked: true, token: false },
      },
      {
        say: w(
          'The costs stand beside your sales in the campaign report. Several accounts are added up.',
          'تظهر التكاليف بجانب مبيعاتك في تقرير الحملات. وإذا ربطت عدة حسابات جُمعت تكاليفها.',
        ),
        look: 'costs',
        show: { page: 'report', read: true },
      },
      {
        say: w(
          'Meta can stop accepting a token. Then the account needs you: give it a new one here.',
          'قد تتوقف ميتا عن قبول الرمز. عندها يحتاج الحساب إليك: أعطه رمزًا جديدًا هنا.',
        ),
        look: 'change',
        show: { page: 'accounts', hurt: true, broken: true },
      },
    ],
    practice: {
      start: { page: 'accounts', linked: true, read: true, hurt: true, broken: true },
      tasks: [
        {
          ask: w(
            'Read what is wrong with this account, then open the place for a new token.',
            'اقرأ ما المشكلة في هذا الحساب، ثم افتح مكان الرمز الجديد.',
          ),
          press: 'change',
          hint: w(
            'The costs cannot be read before the token is changed.',
            'لا يمكن قراءة التكاليف قبل تغيير الرمز.',
          ),
          then: { changing: true },
        },
        {
          ask: w(
            'Write any made-up word as the token, then save it.',
            'اكتب أي كلمة من خيالك مكان الرمز، ثم احفظها.',
          ),
          press: 'save',
          into: 'token',
          writes: w('The token is still empty.', 'الرمز ما زال فارغًا.'),
          hint: w('Fill the token, then use the filled button.', 'املأ الرمز، ثم استخدم الزر الملوّن.'),
          then: { changing: false, broken: false, hurt: false },
        },
        {
          ask: w(
            'You leave this ad account, but last month’s costs must stay in the report.',
            'ستترك هذا الحساب الإعلاني، لكن تكاليف الشهر الماضي يجب أن تبقى في التقرير.',
          ),
          press: 'stop',
          hint: w(
            'One of the last two buttons takes the costs away with it. Choose the other one.',
            'أحد الزرين الأخيرين يزيل التكاليف أيضًا. اختر الزر الآخر.',
          ),
          then: { stopped: true, hurt: true },
        },
      ],
    },
    real: {
      href: '/settings/ad-accounts',
      stops: [
        {
          at: '{adAdd}',
          say: w(
            'A new account starts here. Have its number and its token ready.',
            'يبدأ ربط حساب جديد من هنا. جهّز رقمه ورمزه.',
          ),
          wait: loading,
        },
        {
          at: '{adAccounts}',
          say: w(
            'Your accounts stand here. “{adRefresh}” reads the costs at once, and changes nothing at Meta.',
            'هنا حساباتك. زر «{adRefresh}» يقرأ التكاليف فورًا، ولا يغيّر شيئًا لدى ميتا.',
          ),
          wait: w(
            'This part appears when an account is connected.',
            'يظهر هذا الجزء عندما يكون هناك حساب مرتبط.',
          ),
        },
        {
          at: '{adReport}',
          say: w(
            'Here you see what each campaign cost and what it sold.',
            'هنا ترى تكلفة كل حملة وما باعته.',
          ),
          wait: loading,
        },
      ],
    },
  },

  'sales-to-meta': {
    pages: {
      sales: {
        title: 'salesToMeta',
        nav: 'settings',
        blocks: [
          {
            card: 'cvWho',
            at: 'who',
            unless: 'logOnly',
            parts: [
              {
                rows: [
                  {
                    title: 'cvFromWebsite',
                    state: ['plain', 'cvOwnerWebsite'],
                    when: 'theirs',
                    icon: 'globe',
                  },
                  { title: 'cvFromWebsite', state: ['plain', 'flowOff'], unless: 'theirs', icon: 'globe' },
                  { title: 'cvFromChat', state: ['good', 'flowOn'], when: 'live', icon: 'chat' },
                  { title: 'cvFromChat', state: ['plain', 'flowOff'], unless: 'live', icon: 'chat' },
                ],
              },
              { button: 'cvSetup', icon: 'settings', at: 'open' },
            ],
          },
          {
            card: 'cvLog',
            at: 'log',
            when: 'live',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    note: 'cvPurchase',
                    person: true,
                    end: { money: 32000 },
                    state: ['good', 'cvSent'],
                    at: 'sent',
                  },
                  {
                    title: karim,
                    note: 'cvWhyNoConsent',
                    person: true,
                    end: { money: 90000 },
                    state: ['plain', 'cvSkipped'],
                    at: 'skipped',
                  },
                  {
                    title: mona,
                    note: 'cvPurchase',
                    person: true,
                    end: { money: 45000 },
                    state: ['wait', 'cvUnsure'],
                    at: 'unsure',
                  },
                ],
              },
            ],
          },
        ],
      },
      rules: {
        title: 'cvSetup',
        nav: 'settings',
        blocks: [
          { toggle: 'cvOn', on: 'on', at: 'on' },
          {
            choice: 'cvOwner',
            chosen: 'owner',
            at: 'owner',
            options: [
              { at: 'site', label: 'cvOwnerWebsite' },
              { at: 'us', label: 'cvOwnerUs' },
            ],
          },
          { toggle: 'cvConsent', on: 'consent', at: 'consent' },
          { toggle: 'cvDetails', on: 'details', at: 'details' },
          {
            line: [
              { button: 'cvSave', main: true, at: 'save' },
              { button: 'cvTry', at: 'try' },
            ],
          },
          { state: ['good', w('The test arrived', 'وصل الاختبار')], icon: 'check', when: 'tested' },
        ],
      },
    },
    start: { page: 'sales' },
    scenes: [
      {
        say: w(
          'Meta decides who sees your adverts. With this on, it hears which adverts brought a paid sale.',
          'ميتا تقرر من يرى إعلاناتك. عند تشغيل هذا، تعرف أي الإعلانات جاءت ببيع مدفوع.',
        ),
        look: 'who',
      },
      {
        say: w(
          'It is off until you switch it on. Meta hears of a sale after its payment is verified, never of chat words or receipts.',
          'هو متوقف حتى تشغّله. تعرف ميتا بالبيع بعد تأكيد دفعه، ولا يصلها كلام المحادثات ولا الإيصالات.',
        ),
        look: 'on',
        show: { page: 'rules' },
        press: 'on',
        then: { on: true },
      },
      {
        say: w(
          'Does your website already tell Meta? Say so here. If both tell it, one sale can count twice.',
          'هل يبلغ موقعك ميتا بالفعل؟ اذكر ذلك هنا. إذا أبلغها الاثنان فقد يُحسب البيع مرتين.',
        ),
        look: 'owner',
        press: 'site',
        then: { owner: 'site' },
      },
      {
        say: w(
          'Switch on “{cvConsent}”, and only customers who agreed are reported. Whoever refused is never reported.',
          'فعّل «{cvConsent}»، فلا يُبلَّغ إلا عمن وافق. ومن رفض لا يُبلَّغ عنه أبدًا.',
        ),
        look: 'consent',
        press: 'consent',
        then: { consent: true },
      },
      {
        say: w(
          'The log shows each sale and why one was not sent. Karim gave no permission, so Meta heard nothing.',
          'يعرض السجل كل بيع وسبب عدم إرساله. لم يعطِ كريم موافقته، فلم تعرف ميتا شيئًا.',
        ),
        look: 'skipped',
        show: { page: 'sales', live: true, theirs: true, logOnly: true },
      },
    ],
    practice: {
      start: { page: 'sales' },
      tasks: [
        {
          ask: w(
            'Noor Home wants to report its chat sales. Open the rules.',
            'يريد نور هوم الإبلاغ عما يباع في المحادثات. افتح القواعد.',
          ),
          press: 'open',
          hint: w('It is the button under the two lines.', 'هو الزر أسفل السطرين.'),
          then: { page: 'rules', on: true },
        },
        {
          ask: w(
            'Its website already tells Meta about website sales. Make sure nothing counts twice.',
            'يبلغ موقعه ميتا بالفعل بمبيعات الموقع. تأكد ألا يُحسب شيء مرتين.',
          ),
          press: 'site',
          hint: w(
            'There is a question with two answers. Say who does it today.',
            'هناك سؤال له إجابتان. اختر من يفعل ذلك اليوم.',
          ),
          then: { owner: 'site' },
        },
        {
          ask: w('Report only customers who agreed.', 'أبلغ فقط عن العملاء الذين وافقوا.'),
          press: 'consent',
          hint: w('Look for the switch about permission.', 'ابحث عن المفتاح الخاص بالموافقة.'),
          then: { consent: true },
        },
        {
          ask: w(
            'Before you save, check that Meta receives something.',
            'قبل الحفظ، تأكد أن ميتا تستلم شيئًا.',
          ),
          press: 'try',
          hint: w('A test event reports no real sale.', 'حدث الاختبار لا يبلغ عن بيع حقيقي.'),
          then: { tested: true },
        },
        {
          ask: w('The test arrived. Save the rules.', 'وصل الاختبار. احفظ القواعد.'),
          press: 'save',
          hint: w('It is the filled button.', 'هو الزر الملوّن.'),
          then: { page: 'sales', live: true, theirs: true, tested: false, logOnly: true },
        },
      ],
    },
    check: {
      ask: w(
        'Mona’s sale says “{cvUnsure}”. What do you do first?',
        'مكتوب على بيع منى «{cvUnsure}». ماذا تفعل أولًا؟',
      ),
      answers: [
        {
          text: w('Send it again, to be safe', 'أرسله مرة أخرى للاحتياط'),
          because: w(
            'If the first one arrived, Meta counts this sale twice.',
            'إذا كان الأول قد وصل فستحسب ميتا هذا البيع مرتين.',
          ),
        },
        {
          text: w(
            'Look for it at Meta, then say here if it arrived',
            'أبحث عنه لدى ميتا، ثم أذكر هنا هل وصل',
          ),
          right: true,
          because: w(
            'The app does not send such a sale again by itself. It waits for your answer.',
            'لا يعيد التطبيق إرسال مثل هذا البيع من نفسه. هو ينتظر إجابتك.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/conversions',
      stops: [
        {
          at: '{cvWho}',
          say: w(
            'Here you see who tells Meta about each kind of sale today.',
            'هنا ترى من يبلغ ميتا اليوم بكل نوع من المبيعات.',
          ),
          wait: loading,
        },
        {
          at: '{cvSetup}',
          say: w(
            'The rules open here. Before you add email addresses and phone numbers, check that your privacy notice says so.',
            'تُفتح القواعد من هنا. قبل إضافة البريد وأرقام الهاتف، تأكد أن إشعار الخصوصية لديك يذكر ذلك.',
          ),
          wait: loading,
        },
        {
          at: '{cvLog}',
          say: w(
            'Each verified sale leaves a line here, with Meta’s answer. A failed one has “{cvAgain}”. If you remove the connection, the log stays.',
            'يترك كل بيع مؤكد سطرًا هنا، مع إجابة ميتا. وللفاشل زر «{cvAgain}». وإذا أزلت الاتصال بقي السجل.',
          ),
          wait: loading,
        },
      ],
    },
  },

  developers: {
    pages: {
      keys: {
        title: 'devTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'devNewKey',
            at: 'form',
            unless: 'made',
            parts: [
              { field: 'devKeyName', fill: 'name', at: 'name' },
              {
                choice: 'devKeyLasts',
                chosen: 'lasts',
                at: 'lasts',
                options: [
                  { at: 'month', label: w('30 days', '30 يومًا') },
                  { at: 'quarter', label: w('90 days', '90 يومًا') },
                  { at: 'forever', label: 'devNoEnd' },
                ],
              },
              { toggle: 'scope_orders_read', on: 'orders', at: 'orders' },
              { toggle: 'scope_contacts_read', on: 'people', at: 'people' },
              { button: 'devMakeKey', main: true, at: 'make' },
            ],
          },
          {
            card: 'devCopyNow',
            at: 'once',
            when: 'shown',
            parts: [
              { state: ['plain', w('your key', 'مفتاحك')], icon: 'key' },
              {
                line: [
                  { button: 'devCopy', icon: 'copy', at: 'copy' },
                  { button: 'devDone', main: true, at: 'done' },
                ],
              },
            ],
          },
          {
            card: 'devKeys',
            at: 'keys',
            when: 'made',
            parts: [
              {
                rows: [
                  {
                    title: w('Stock program', 'برنامج المخزون'),
                    note: 'scope_orders_read',
                    state: ['plain', 'devKeyUnused'],
                    icon: 'key',
                    unless: 'revoked',
                  },
                ],
              },
              { button: 'devRevoke', danger: true, at: 'revoke', unless: 'revoked' },
              { text: w('No keys', 'لا توجد مفاتيح'), quiet: true, when: 'revoked' },
            ],
          },
          {
            ask: w('Revoke “Stock program”?', 'هل تريد إبطال «برنامج المخزون»؟'),
            at: 'sure',
            when: 'asking',
            parts: [
              { text: 'devRevokeHelp' },
              {
                line: [
                  { button: 'devRevoke', danger: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
      updates: {
        title: 'devTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'devUpdates',
            at: 'updates',
            parts: [
              { field: 'devAddress', value: w('https://stock.example.com', 'https://stock.example.com') },
              { toggle: 'event_order_changed', on: 'tellOrders', at: 'tellOrders' },
              {
                line: [
                  { button: 'devTry', icon: 'send', at: 'test' },
                  { button: 'devNewSecret', icon: 'key', at: 'secret' },
                ],
              },
              {
                line: [
                  { button: 'devResend', at: 'again' },
                  { button: 'devRemove', danger: true, at: 'drop' },
                ],
              },
              { state: ['good', 'devLastGood'], icon: 'check', when: 'arrived' },
            ],
          },
        ],
      },
    },
    start: { page: 'keys' },
    scenes: [
      {
        say: w(
          'A developer’s program reads your records with a key. You tick what it may do, and it can do no more.',
          'يقرأ برنامج المطور سجلاتك بمفتاح. تحدد أنت ما يُسمح له به، ولا يستطيع أكثر منه.',
        ),
        look: 'form',
        show: { name: w('Stock program', 'برنامج المخزون'), orders: true },
      },
      {
        say: w(
          'Choose how long it works. A key with an end date stops by itself when you forget it.',
          'اختر مدة عمله. المفتاح الذي له تاريخ انتهاء يتوقف وحده إن نسيته.',
        ),
        look: 'lasts',
        press: 'quarter',
        then: { lasts: 'quarter' },
      },
      {
        say: w(
          'The key is shown once. Copy it and hand it over in a private way, never in a group chat.',
          'يظهر المفتاح مرة واحدة. انسخه وسلّمه بطريقة خاصة، لا في محادثة جماعية.',
        ),
        look: 'once',
        show: { made: true, shown: true },
      },
      {
        say: w(
          'The app can also tell the program when something changes. It sends a signed message to an address you give.',
          'يستطيع التطبيق أيضًا إخبار البرنامج عندما يتغيّر شيء. يرسل رسالة موقّعة إلى عنوان تحدده.',
        ),
        look: 'updates',
        show: { page: 'updates', shown: false, tellOrders: true },
        press: 'test',
        then: { arrived: true },
      },
      {
        say: w(
          'Is the work over, or did somebody see the key? Revoke it. The program loses access at once.',
          'انتهى العمل، أو رأى أحد المفتاح؟ أبطله. يفقد البرنامج الوصول فورًا.',
        ),
        look: 'revoke',
        show: { page: 'keys' },
      },
    ],
    practice: {
      start: { page: 'keys', name: w('Stock program', 'برنامج المخزون'), people: true, orders: true },
      tasks: [
        {
          ask: w(
            'The stock program needs orders only. Switch off what it does not need.',
            'يحتاج برنامج المخزون إلى الطلبات فقط. أوقف ما لا يحتاجه.',
          ),
          press: 'people',
          hint: w(
            'Two switches are on. Read what each one allows.',
            'هناك مفتاحان مفعّلان. اقرأ ما يسمح به كل منهما.',
          ),
          then: { people: false },
        },
        {
          ask: w(
            'The work takes two months. Choose the shortest key that is long enough.',
            'يستغرق العمل شهرين. اختر أقصر مدة تكفي.',
          ),
          press: 'quarter',
          hint: w(
            '30 days is too short. A key without an end is too long.',
            '30 يومًا لا تكفي. والمفتاح بلا نهاية أطول من اللازم.',
          ),
          then: { lasts: 'quarter' },
        },
        {
          ask: w('Make the key.', 'أنشئ المفتاح.'),
          press: 'make',
          hint: w('It is the filled button at the bottom.', 'هو الزر الملوّن في الأسفل.'),
          then: { made: true },
        },
        {
          ask: w('The work is over. Close this door.', 'انتهى العمل. أغلق هذا الباب.'),
          press: 'revoke',
          hint: w('Look beside the key in the list.', 'انظر بجانب المفتاح في القائمة.'),
          then: { asking: true },
        },
        {
          ask: w('Read the question, then agree.', 'اقرأ السؤال، ثم وافق.'),
          press: 'yes',
          hint: w('It is the red button of the question.', 'هو الزر الأحمر في السؤال.'),
          then: { asking: false, revoked: true },
        },
      ],
    },
    check: {
      ask: w(
        'Omar made a key for a developer. Omar leaves, and you end his access. What happens to the key?',
        'أنشأ عمر مفتاحًا لمطور. ترك عمر العمل وأنهيت صلاحيته. ماذا يحدث للمفتاح؟',
      ),
      answers: [
        {
          text: w('It stops together with his access', 'يتوقف مع صلاحيته'),
          because: w(
            'It goes on. The list marks a key whose maker has left.',
            'بل يستمر. وتميّز القائمة المفتاح الذي غادر صاحبه.',
          ),
        },
        {
          text: w('It keeps working until you revoke it', 'يستمر حتى تبطله'),
          right: true,
          because: w(
            'Look at the list of keys each time somebody leaves.',
            'راجع قائمة المفاتيح كلما غادر أحد.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/developers',
      stops: [
        {
          at: '{devNewKey}',
          say: w(
            'This makes a real key. Leave without making one if no developer is waiting.',
            'ينشئ هذا مفتاحًا حقيقيًا. اخرج دون إنشائه إذا لم يكن هناك مطور ينتظره.',
          ),
          wait: loading,
        },
        {
          at: '{devUpdates}',
          say: w(
            'Add an address here and test it. After repeated failures the app stops, and “{devStart}” begins again. With “{devNewSecret}” the old secret works one more day.',
            'أضف عنوانًا هنا وجرّبه. بعد تكرار الفشل يتوقف التطبيق، ويبدأ زر «{devStart}» من جديد. ومع «{devNewSecret}» يعمل السر القديم يومًا إضافيًا.',
          ),
          wait: loading,
        },
        {
          at: '{devHow}',
          say: w(
            'Send your developer this part. It shows how a key is used.',
            'أرسل هذا الجزء إلى المطور. يوضح كيف يُستخدم المفتاح.',
          ),
          wait: loading,
        },
      ],
    },
  },

  plan: {
    pages: {
      plan: {
        title: 'plan',
        nav: 'settings',
        blocks: [
          {
            figures: [
              { label: 'planSeats', value: w('4 of 5', '4 من 5') },
              { label: 'planRenews', value: { date: '2026-07-01' } },
            ],
            at: 'facts',
            unless: 'tight',
          },
          {
            card: 'planUse',
            at: 'use',
            unless: 'hideUse',
            parts: [
              {
                rows: [
                  {
                    title: 'planMessagesUsed',
                    end: w('1,200 of 5,000', '1,200 من 5,000'),
                    icon: 'send',
                    at: 'messages',
                  },
                  {
                    title: 'planAiUsed',
                    end: w('640 of 1,000', '640 من 1,000'),
                    icon: 'dials',
                    unless: 'spent',
                    at: 'aiFine',
                  },
                  {
                    title: 'planAiUsed',
                    note: 'planAiSpent',
                    end: w('1,000 of 1,000', '1,000 من 1,000'),
                    icon: 'alert',
                    when: 'spent',
                    at: 'aiSpent',
                  },
                  {
                    title: 'planStorage',
                    end: w('2 of 10 GB', '2 من 10 غيغابايت'),
                    icon: 'file',
                    at: 'files',
                  },
                ],
              },
            ],
          },
          {
            card: 'planExtra',
            at: 'extra',
            when: 'extra',
            parts: [
              { toggle: 'planMoreAi', on: 'moreAi', at: 'moreAi' },
              {
                field: w('Most to spend each period', 'أقصى إنفاق في كل فترة'),
                fill: 'cap',
                at: 'cap',
                when: 'moreAi',
              },
              { button: 'planSaveExtra', main: true, at: 'saveExtra' },
            ],
          },
          { state: ['good', 'saved'], icon: 'check', when: 'savedExtra' },
        ],
      },
      change: {
        title: 'planChange',
        nav: 'settings',
        blocks: [
          {
            choice: 'planSeats',
            chosen: 'seats',
            at: 'seats',
            options: [
              { at: 'five', label: w('5', '5') },
              { at: 'six', label: w('6', '6') },
              { at: 'seven', label: w('7', '7') },
            ],
          },
          { button: 'planSeeCost', at: 'cost', unless: 'priced' },
          {
            card: null,
            at: 'price',
            when: 'priced',
            parts: [
              {
                rows: [
                  { title: w('To pay now', 'المطلوب الآن'), end: { money: 600 } },
                  { title: w('Then each month', 'ثم كل شهر'), end: { money: 7200 } },
                ],
              },
              { button: 'planConfirm', main: true, at: 'confirm' },
            ],
          },
          { state: ['good', 'saved'], icon: 'check', when: 'changed' },
        ],
      },
      bills: {
        title: 'plan',
        nav: 'settings',
        blocks: [
          {
            card: 'invoices',
            at: 'invoices',
            parts: [
              {
                rows: [
                  {
                    title: { date: '2026-06-01' },
                    end: { money: 6000 },
                    state: ['good', w('Paid', 'مدفوعة')],
                    icon: 'file',
                  },
                  {
                    title: { date: '2026-05-01' },
                    end: { money: 6000 },
                    state: ['good', w('Paid', 'مدفوعة')],
                    icon: 'file',
                  },
                ],
              },
            ],
          },
          {
            line: [
              { button: 'planCard', icon: 'card', at: 'card' },
              { button: 'planStop', danger: true, at: 'stop' },
            ],
          },
        ],
      },
    },
    start: { page: 'plan' },
    scenes: [
      {
        say: w(
          'Each person who can sign in takes one seat of your plan. A new business may start with a trial first.',
          'كل شخص يستطيع الدخول يشغل مقعدًا من خطتك. وقد يبدأ النشاط الجديد بفترة تجريبية أولًا.',
        ),
        look: 'facts',
      },
      {
        say: w(
          'At a limit the automatic work pauses. Your team can still reply, and customers can still write.',
          'عند بلوغ الحد يتوقف العمل التلقائي. ويبقى فريقك قادرًا على الرد والعملاء على الكتابة.',
        ),
        look: 'aiSpent',
        show: { spent: true },
      },
      {
        say: w(
          'You pay nothing extra unless you allow it here, up to the amount you set.',
          'لا تدفع أي زيادة إلا إذا سمحت بها هنا، وحتى المبلغ الذي تحدده.',
        ),
        look: 'extra',
        show: { hideUse: true, extra: true, moreAi: true, cap: '40' },
      },
      {
        say: w(
          'You see the cost before you change seats or plan. Your card is entered on a page of the payment service.',
          'ترى التكلفة قبل تغيير المقاعد أو الخطة. وتُدخل بطاقتك في صفحة خدمة الدفع.',
        ),
        look: 'price',
        show: { page: 'change', seats: 'six', priced: true },
      },
      {
        say: w(
          'Your invoices stay here. If you cancel, the plan runs to the end of its period, and until then you can keep it.',
          'تبقى فواتيرك هنا. إذا ألغيت الخطة استمرت حتى نهاية فترتها، ويمكنك الاحتفاظ بها حتى ذلك الحين.',
        ),
        look: 'invoices',
        show: { page: 'bills' },
      },
    ],
    practice: {
      start: { page: 'plan', spent: true, tight: true },
      tasks: [
        {
          ask: w(
            'Reply drafts stopped today. Press the line that says why.',
            'توقفت مسودات الردود اليوم. اضغط السطر الذي يوضح السبب.',
          ),
          press: 'aiSpent',
          hint: w('Look for the line that has reached its limit.', 'ابحث عن السطر الذي بلغ حده.'),
          then: { hideUse: true, extra: true },
        },
        {
          ask: w(
            'You agree to pay for more AI requests. Allow it.',
            'توافق على الدفع مقابل طلبات إضافية. اسمح بذلك.',
          ),
          press: 'moreAi',
          hint: w('It is the switch in this card.', 'هو المفتاح في هذه البطاقة.'),
          then: { moreAi: true },
        },
        {
          ask: w('Write the most you would spend, then save.', 'اكتب أقصى مبلغ تنفقه، ثم احفظ.'),
          press: 'saveExtra',
          into: 'cap',
          writes: w('The amount is still empty.', 'المبلغ ما زال فارغًا.'),
          hint: w('Write a number, then use the filled button.', 'اكتب رقمًا، ثم استخدم الزر الملوّن.'),
          then: { page: 'change', seats: 'five' },
        },
        {
          ask: w(
            'All 5 seats are taken, and Huda joins. Choose the seats.',
            'المقاعد الخمسة مشغولة، وستنضم هدى. اختر عدد المقاعد.',
          ),
          press: 'six',
          hint: w('One new person needs one more seat.', 'الشخص الجديد يحتاج إلى مقعد إضافي واحد.'),
          then: { seats: 'six' },
        },
        {
          ask: w('Before you agree, find out what it costs.', 'قبل أن توافق، اعرف كم سيكلف.'),
          press: 'cost',
          hint: w('The button stands under the numbers.', 'الزر موجود أسفل الأرقام.'),
          then: { priced: true },
        },
      ],
    },
    real: {
      href: '/settings/plan',
      stops: [
        {
          at: '{planSeats}',
          say: w(
            'Seats in use, and seats you have. You cannot have fewer seats than people. In a trial you set the seats here yourself.',
            'المقاعد المشغولة والمقاعد المتاحة. لا يمكن أن تقل المقاعد عن عدد الأشخاص. وفي الفترة التجريبية تحدد المقاعد هنا بنفسك.',
          ),
          wait: loading,
        },
        {
          at: '{planUse}',
          say: w(
            'Look here once a week. A line that reaches its limit says what pauses.',
            'انظر هنا مرة كل أسبوع. السطر الذي يبلغ حده يوضح ما الذي سيتوقف.',
          ),
          wait: loading,
        },
        {
          at: '{planExtra}',
          say: w(
            'Extra use is off until you allow it. Did we agree your plan with you? Then speak to us to change it.',
            'الاستخدام الإضافي متوقف حتى تسمح به. هل اتفقنا معك على خطتك؟ تحدث معنا إذن لتغييرها.',
          ),
          wait: w(
            'This part is missing when we agreed the plan with you. Speak to us to change it.',
            'لا يظهر هذا الجزء إذا كنا قد اتفقنا معك على الخطة. تحدث معنا لتغييرها.',
          ),
        },
      ],
    },
  },

  'support-access': {
    pages: {
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            card: 'supportWaiting',
            at: 'prompt',
            parts: [{ button: 'supportReview', main: true, at: 'review' }],
          },
          {
            rows: [
              { title: karim, note: w('Waits for a reply', 'ينتظر ردًا'), person: true, end: { minutes: 6 } },
            ],
          },
        ],
      },
      access: {
        title: 'supportAccess',
        nav: 'settings',
        blocks: [
          { state: ['good', 'supportShut'], icon: 'lock', when: 'ended', at: 'shut' },
          {
            card: 'supportWaiting',
            at: 'request',
            when: 'asks',
            parts: [
              {
                text: w(
                  'Reason: a payment is missing. Access ends 4 hours after you approve.',
                  'السبب: دفعة مفقودة. ينتهي الوصول بعد 4 ساعات من موافقتك.',
                ),
                unless: 'odd',
              },
              {
                text: w(
                  'Reason: general check. Access ends 24 hours after you approve.',
                  'السبب: فحص عام. ينتهي الوصول بعد 24 ساعة من موافقتك.',
                ),
                when: 'odd',
              },
              {
                line: [
                  { button: 'supportApprove', main: true, at: 'approve' },
                  { button: 'supportDecline', at: 'decline' },
                ],
              },
            ],
          },
          {
            card: w('Support can look until 14:30', 'يستطيع الدعم الاطلاع حتى 14:30'),
            at: 'live',
            when: 'live',
            parts: [
              { heading: 'supportOpened' },
              {
                rows: [
                  { title: sara, person: true, end: { time: '10:41' }, when: 'opened' },
                  { title: mona, person: true, end: { time: '10:48' }, when: 'opened' },
                ],
              },
              { text: 'supportOpenedNothing', quiet: true, unless: 'opened' },
              { button: 'supportEnd', danger: true, at: 'end' },
            ],
          },
          {
            card: 'supportEarlier',
            at: 'earlier',
            when: 'ended',
            parts: [
              {
                rows: [
                  {
                    title: support,
                    note: w('Reason: a payment is missing', 'السبب: دفعة مفقودة'),
                    end: { date: '2026-06-02' },
                    icon: 'shield',
                  },
                ],
              },
            ],
          },
          {
            ask: support,
            at: 'sure',
            when: 'asking',
            parts: [
              { text: 'supportEndConfirm' },
              {
                line: [
                  { button: 'supportEnd', danger: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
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
          'Our support team cannot open your business by itself. It has to ask, and owners and admins see it on Today.',
          'لا يستطيع فريق الدعم لدينا فتح نشاطك من نفسه. عليه أن يطلب، ويظهر الطلب للمالك ونوابه في «اليوم».',
        ),
        look: 'prompt',
      },
      {
        say: w(
          'Each request gives a reason and a length. A request that nobody answers lapses after 7 days.',
          'لكل طلب سبب ومدة. والطلب الذي لا يجيب عنه أحد يسقط بعد 7 أيام.',
        ),
        look: 'request',
        show: { page: 'access', asks: true },
      },
      {
        say: w(
          'Approve, and they can look at chats and customers. They cannot change, download or export anything.',
          'إذا وافقت استطاعوا الاطلاع على المحادثات والعملاء. ولا يستطيعون تغيير شيء ولا تنزيله ولا تصديره.',
        ),
        look: 'approve',
        press: 'approve',
        then: { asks: false, live: true },
      },
      {
        say: w('You see each customer they opened, and the time.', 'ترى كل عميل فتحوا ملفه ومتى فتحوه.'),
        look: 'live',
        show: { opened: true },
      },
      {
        say: w(
          'Access ends by itself. You can also end it now, and they lose it at once.',
          'ينتهي الوصول وحده. ويمكنك إنهاؤه الآن، فيفقدونه فورًا.',
        ),
        look: 'shut',
        show: { live: false, ended: true },
      },
    ],
    practice: {
      start: { page: 'today' },
      tasks: [
        {
          ask: w(
            'You told support about a missing payment. Now they ask for access.',
            'أخبرت الدعم عن دفعة مفقودة، وهم يطلبون الوصول الآن.',
          ),
          press: 'review',
          hint: w('It is the first thing on Today.', 'هو أول ما يظهر في «اليوم».'),
          then: { page: 'access', asks: true },
        },
        {
          ask: w(
            'The reason is the one you wrote about. Let them in.',
            'السبب هو ما كتبت عنه. اسمح لهم بالدخول.',
          ),
          press: 'approve',
          hint: w('It is the filled button.', 'هو الزر الملوّن.'),
          then: { asks: false, live: true, opened: true },
        },
        {
          ask: w(
            'They found the payment. Do not leave the door open.',
            'وجدوا الدفعة. لا تترك الباب مفتوحًا.',
          ),
          press: 'end',
          hint: w('Look under the list of what they opened.', 'انظر أسفل قائمة ما فتحوه.'),
          then: { asking: true },
        },
        {
          ask: w('Read the question, then agree.', 'اقرأ السؤال، ثم وافق.'),
          press: 'yes',
          hint: w('It is the red button of the question.', 'هو الزر الأحمر في السؤال.'),
          then: { asking: false, live: false, asks: true, odd: true },
        },
        {
          ask: w(
            'Later you get a request you know nothing about. Refuse it.',
            'لاحقًا يصل طلب لا تعرف عنه شيئًا. ارفضه.',
          ),
          press: 'decline',
          hint: w('It is the second button of the request.', 'هو الزر الثاني في الطلب.'),
          then: { asks: false, ended: true },
        },
      ],
    },
    real: {
      href: '/settings/support',
      stops: [
        {
          at: '{supportAccess}',
          say: w(
            'Requests and earlier visits stand on this page. If it shows none, nobody has asked.',
            'تظهر الطلبات والزيارات السابقة في هذه الصفحة. إذا لم يظهر شيء فلم يطلب أحد.',
          ),
          wait: loading,
        },
        {
          at: '{supportApprove}',
          say: w(
            'A real request waits here. Approve it only if you know the reason.',
            'هنا طلب حقيقي ينتظر. وافق عليه فقط إذا كنت تعرف سببه.',
          ),
          wait: w(
            'This button appears when support asks for access.',
            'يظهر هذا الزر عندما يطلب الدعم الوصول.',
          ),
        },
      ],
    },
  },

  activity: {
    pages: {
      log: {
        title: 'activityTitle',
        nav: 'settings',
        blocks: [
          {
            choice: 'activityTopic',
            chosen: 'topic',
            at: 'topics',
            options: [
              { at: 'all', label: 'activityAll' },
              { at: 'people', label: 'topicPeople' },
              { at: 'access', label: 'topicAccess' },
            ],
          },
          {
            rows: [
              {
                title: 'did_payment',
                note: omar,
                end: { time: '10:40' },
                icon: 'coins',
                unless: 'narrowed',
                at: 'payment',
              },
              {
                title: 'did_staffRole',
                note: lina,
                end: { time: '10:12' },
                icon: 'users',
                unless: 'access',
                at: 'role',
              },
              {
                title: 'did_staffRemoved',
                note: lina,
                end: { time: '09:30' },
                icon: 'users',
                when: 'people',
                at: 'removed',
              },
              {
                title: 'did_denied',
                note: omar,
                end: { time: '09:55' },
                icon: 'lock',
                unless: 'people',
                at: 'denied',
              },
              {
                title: 'did_exportTaken',
                note: huda,
                end: { time: '09:20' },
                icon: 'download',
                when: 'access',
                at: 'export',
              },
              {
                title: 'did_reply',
                note: 'byService',
                end: { time: '09:05' },
                icon: 'reply',
                unless: 'narrowed',
                at: 'auto',
              },
            ],
            at: 'list',
          },
        ],
      },
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            card: w(
              'Our support team made a password link for Omar',
              'أنشأ فريق الدعم لدينا رابط كلمة مرور لحساب عمر',
            ),
            at: 'notice',
            unless: 'read',
            parts: [{ text: 'linkMadeHelp' }, { button: 'linkMadeRead', at: 'read' }],
          },
          {
            rows: [
              { title: karim, note: w('Waits for a reply', 'ينتظر ردًا'), person: true, end: { minutes: 6 } },
            ],
          },
        ],
      },
    },
    start: { page: 'log', topic: 'all' },
    scenes: [
      {
        say: w(
          'Each change is noted here, with who and when. Nobody can edit or delete these lines, and that includes you.',
          'يُسجَّل كل تغيير هنا، مع من فعله ومتى. لا يستطيع أحد تعديل هذه السطور أو حذفها، ولا حتى أنت.',
        ),
        look: 'list',
      },
      {
        say: w(
          'The app, your website and our support team have names too. “{byService}” means the app did it.',
          'للتطبيق وموقعك وفريق الدعم لدينا أسماء أيضًا. وكلمة «{byService}» تعني أن التطبيق فعل ذلك.',
        ),
        look: 'auto',
      },
      {
        say: w(
          'Choose a kind of activity to shorten the list. You can also choose one person.',
          'اختر نوع الحدث لتقصير القائمة. ويمكنك أيضًا اختيار شخص واحد.',
        ),
        look: 'topics',
        press: 'people',
        then: { topic: 'people', people: true, narrowed: true },
      },
      {
        say: w(
          'Refusals are here as well. Omar tried something his role does not allow, and nothing happened.',
          'حالات الرفض هنا أيضًا. حاول عمر إجراءً لا يسمح به دوره، ولم يحدث شيء.',
        ),
        look: 'denied',
        show: { topic: 'access', people: false, access: true },
      },
      {
        say: w(
          'If support makes a password link for somebody, owners see this notice until they press “{linkMadeRead}”.',
          'إذا أنشأ الدعم رابط كلمة مرور لشخص، يرى المالك ونوابه هذا الإشعار حتى يضغطوا «{linkMadeRead}».',
        ),
        look: 'notice',
        show: { page: 'today' },
      },
    ],
    practice: {
      start: { page: 'log', topic: 'all' },
      tasks: [
        {
          ask: w(
            'Somebody lost their access this morning, and you did not do it. Show only what concerns your team.',
            'فقد أحدهم صلاحيته هذا الصباح، ولم تفعل أنت ذلك. اعرض ما يخص فريقك فقط.',
          ),
          press: 'people',
          hint: w('The kinds of activity stand above the list.', 'أنواع الأحداث موجودة فوق القائمة.'),
          then: { topic: 'people', people: true, narrowed: true },
        },
        {
          ask: w('Press the line that shows who ended the access.', 'اضغط السطر الذي يبيّن من أنهى الصلاحية.'),
          press: 'removed',
          hint: w(
            'Read the bold words. The name stands under them.',
            'اقرأ الكلمات الواضحة. الاسم موجود أسفلها.',
          ),
          then: { topic: 'access', people: false, access: true },
        },
        {
          ask: w(
            'The list now shows views, downloads and refusals. Who took customer records out? Press that line.',
            'تعرض القائمة الآن الاطلاع والتنزيل والرفض. من أخرج سجلات العملاء؟ اضغط ذلك السطر.',
          ),
          press: 'export',
          hint: w('A file was downloaded. Look for that line.', 'تم تنزيل ملف. ابحث عن ذلك السطر.'),
          then: { topic: 'all', access: false, narrowed: false },
        },
      ],
    },
    real: {
      href: '/settings/activity',
      stops: [
        {
          at: '{activityTopic}',
          say: w('Begin here when you look for one thing.', 'ابدأ من هنا عندما تبحث عن شيء محدد.'),
          wait: loading,
        },
        {
          at: '{activityPerson}',
          say: w('Choose one person here to see what they changed.', 'اختر شخصًا واحدًا هنا لترى ما غيّره.'),
          wait: loading,
        },
      ],
    },
  },

  'who-looked': {
    pages: {
      looks: {
        title: 'viewsTitle',
        nav: 'settings',
        blocks: [
          {
            line: [
              { field: 'viewsPerson', value: 'anyone', unless: 'one' },
              { field: 'viewsPerson', value: omar, when: 'one' },
              { field: 'viewsFrom', value: { date: '2026-06-01' } },
            ],
            at: 'filters',
          },
          {
            choice: 'viewsKind',
            chosen: 'kind',
            at: 'kinds',
            options: [
              { at: 'any', label: 'viewsAnyKind' },
              { at: 'people', label: 'view_customer' },
              { at: 'files', label: 'view_file' },
            ],
          },
          {
            rows: [
              {
                title: lina,
                note: w('Opened Mona Samir', 'فتحت ملف منى سمير'),
                person: true,
                end: { time: '11:20' },
                unless: 'narrow',
                at: 'other',
              },
              {
                title: omar,
                note: w('Opened Sara Khaled', 'فتح ملف سارة خالد'),
                person: true,
                end: { time: '10:12' },
                unless: 'fileOnly',
                at: 'sara',
              },
              {
                title: omar,
                note: w('Opened a receipt of Karim Adel', 'فتح إيصال كريم عادل'),
                person: true,
                end: { time: '09:48' },
                unless: 'peopleOnly',
                at: 'receipt',
              },
              {
                title: w('Stock program', 'برنامج المخزون'),
                note: 'viewsPrograms',
                icon: 'key',
                end: { time: '09:00' },
                unless: 'narrow',
                at: 'program',
              },
            ],
            at: 'list',
          },
        ],
      },
      keep: {
        title: 'viewsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'viewsKeep',
            at: 'keep',
            parts: [
              {
                choice: 'viewsKeepMonths',
                chosen: 'months',
                at: 'months',
                options: [
                  { at: 'one', label: w('1 month', 'شهر واحد') },
                  { at: 'six', label: w('6 months', '6 أشهر') },
                  { at: 'year', label: w('12 months', '12 شهرًا') },
                ],
              },
              { button: 'saveFlow', main: true, at: 'save' },
              { state: ['good', 'saved'], icon: 'check', when: 'saved' },
            ],
          },
          {
            ask: 'viewsKeep',
            at: 'sure',
            when: 'asking',
            parts: [
              { text: 'viewsKeepConfirm' },
              {
                line: [
                  { button: 'viewsKeepGo', danger: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'looks', kind: 'any' },
    scenes: [
      {
        say: w(
          'Opening a customer, a chat or a file leaves a line here. Only owners and admins see this list.',
          'كل فتح لعميل أو محادثة أو ملف يترك سطرًا هنا. ولا يرى هذه القائمة إلا المالك ونوابه.',
        ),
        look: 'list',
      },
      {
        say: w(
          'The same person at the same record counts once in 15 minutes. Opening this list is noted too.',
          'يُحسب الشخص نفسه على السجل نفسه مرة واحدة كل 15 دقيقة. وفتح هذه القائمة يُسجَّل أيضًا.',
        ),
        look: 'sara',
      },
      {
        say: w(
          'A program that reads your customers with a key stands here as well.',
          'والبرنامج الذي يقرأ بيانات عملائك بمفتاح يظهر هنا أيضًا.',
        ),
        look: 'program',
      },
      {
        say: w(
          'Narrow the list by person, by kind or by day. Here you see which files Omar opened.',
          'ضيّق القائمة حسب الشخص أو النوع أو اليوم. هنا ترى الملفات التي فتحها عمر.',
        ),
        look: 'receipt',
        press: 'files',
        then: { kind: 'files', one: true, narrow: true, fileOnly: true },
      },
      {
        say: w(
          'Lines are kept for 6 months unless you choose otherwise. A shorter time deletes older lines at once, for good.',
          'تُحفظ السطور 6 أشهر ما لم تختر غير ذلك. والمدة الأقصر تحذف السطور الأقدم فورًا ونهائيًا.',
        ),
        look: 'keep',
        show: { page: 'keep', months: 'six' },
      },
    ],
    practice: {
      start: { page: 'looks', kind: 'any' },
      tasks: [
        {
          ask: w(
            'Sara asks who saw her address. Show only customers.',
            'تسأل سارة من رأى عنوانها. اعرض العملاء فقط.',
          ),
          press: 'people',
          hint: w('Look at the kinds above the list.', 'انظر إلى الأنواع فوق القائمة.'),
          then: { kind: 'people', peopleOnly: true },
        },
        {
          ask: w('Now press the line that answers her.', 'اضغط الآن السطر الذي يجيب عن سؤالها.'),
          press: 'sara',
          hint: w('Her name stands in the small text.', 'اسمها موجود في النص الصغير.'),
          then: { page: 'keep', months: 'six' },
        },
        {
          ask: w(
            'You want to look back a whole year. Choose how long lines stay.',
            'تريد الرجوع إلى سنة كاملة. اختر مدة حفظ السطور.',
          ),
          press: 'year',
          hint: w('A year has 12 months.', 'في السنة 12 شهرًا.'),
          then: { months: 'year' },
        },
        {
          ask: w('Save it.', 'احفظ ذلك.'),
          press: 'save',
          hint: w('It is the filled button.', 'هو الزر الملوّن.'),
          then: { saved: true, months: 'one', asking: true },
        },
        {
          ask: w(
            'Later Lina chooses 1 month. Read the question and keep your lines.',
            'لاحقًا تختار لينا شهرًا واحدًا. اقرأ السؤال واحتفظ بسطورك.',
          ),
          press: 'no',
          hint: w('The red button deletes. Use the other one.', 'الزر الأحمر يحذف. استخدم الزر الآخر.'),
          then: { asking: false, months: 'year' },
        },
      ],
    },
    real: {
      href: '/settings/views',
      stops: [
        {
          at: '{viewsPerson}',
          say: w(
            'Choose one person here. The list below follows.',
            'اختر شخصًا واحدًا هنا، فتتبعه القائمة أدناه.',
          ),
          wait: loading,
        },
        {
          at: '{viewsKeep}',
          say: w(
            'This changes the real list. A shorter time deletes older lines, and they do not come back.',
            'يغيّر هذا القائمة الحقيقية. المدة الأقصر تحذف السطور الأقدم ولا تعود.',
          ),
          wait: loading,
        },
      ],
    },
  },

  'your-data': {
    pages: {
      data: {
        title: 'dataTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'dataCopy',
            at: 'copy',
            unless: 'keepOnly',
            parts: [
              { text: 'dataCopyHelp', quiet: true },
              {
                line: [
                  { button: 'dataCopyMake', main: true, at: 'make' },
                  { button: 'dataCopySee', at: 'see' },
                ],
              },
              {
                state: ['wait', w('The copy is being prepared', 'يجري تجهيز النسخة')],
                icon: 'clock',
                when: 'making',
              },
            ],
          },
          {
            card: 'dataKeep',
            at: 'keep',
            when: 'keepOnly',
            parts: [
              {
                choice: 'dataKeepFiles',
                chosen: 'files',
                at: 'files',
                options: [
                  { at: 'filesYear', label: w('12 months', '12 شهرًا') },
                  { at: 'filesLong', label: 'dataForever' },
                ],
              },
              {
                choice: 'dataKeepPeople',
                chosen: 'people',
                at: 'people',
                options: [
                  { at: 'peopleLong', label: w('24 months', '24 شهرًا') },
                  { at: 'peopleKeep', label: 'dataForever' },
                ],
              },
              { button: 'dataKeepSave', at: 'save' },
              { state: ['good', 'saved'], icon: 'check', when: 'saved' },
            ],
          },
          {
            ask: 'dataKeepTitle',
            at: 'sure',
            when: 'asking',
            parts: [
              { text: 'dataKeepAsk' },
              {
                line: [
                  { button: 'dataKeepConfirm', danger: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
      files: {
        title: 'filesTitle',
        nav: 'overview',
        blocks: [
          {
            rows: [
              {
                title: w('Records', 'السجلات'),
                note: w('Customers, chats and sales', 'العملاء والمحادثات والمبيعات'),
                icon: 'file',
                at: 'records',
                state: ['good', 'saved'],
                when: 'got',
              },
              {
                title: w('Records', 'السجلات'),
                note: w('Customers, chats and sales', 'العملاء والمحادثات والمبيعات'),
                icon: 'file',
                at: 'recordsNew',
                unless: 'got',
              },
              {
                title: w('Photos and voice notes, part 1', 'الصور والرسائل الصوتية، الجزء 1'),
                icon: 'image',
                at: 'media',
              },
            ],
            at: 'list',
          },
          { button: 'fileDownload', icon: 'download', main: true, at: 'get' },
        ],
      },
    },
    start: { page: 'data' },
    scenes: [
      {
        say: w(
          'Your records are yours. “{dataCopyMake}” is here whenever you want a copy of everything.',
          'سجلاتك ملك لك. زر «{dataCopyMake}» هنا متى أردت نسخة من كل شيء.',
        ),
        look: 'copy',
        press: 'make',
        then: { making: true },
      },
      {
        say: w(
          'The records come as one file. Photos, voice notes and documents come in more files. Keys and passwords stay out.',
          'تأتي السجلات في ملف واحد. وتأتي الصور والرسائل الصوتية والمستندات في ملفات أخرى. ولا تشمل المفاتيح وكلمات المرور.',
        ),
        look: 'list',
        show: { page: 'files', making: false },
      },
      {
        say: w(
          'A copy holds every customer’s details. Keep it where only you can open it, and delete it when you are done.',
          'في النسخة بيانات كل العملاء. احفظها حيث لا يفتحها غيرك، واحذفها عندما تنتهي منها.',
        ),
        look: 'get',
        press: 'get',
        then: { got: true },
      },
      {
        say: w(
          'You can also let old things go. Choose how long files stay, and customers who went quiet.',
          'يمكنك أيضًا التخلص من القديم. اختر مدة بقاء الملفات والعملاء الذين انقطعوا.',
        ),
        look: 'keep',
        show: { page: 'data', keepOnly: true, files: 'filesYear', people: 'peopleKeep' },
      },
      {
        say: w(
          'Then the app removes them once a day, and nobody can bring them back. Your sales figures stay.',
          'بعدها يحذفها التطبيق مرة كل يوم، ولا يستطيع أحد استعادتها. وتبقى أرقام مبيعاتك.',
        ),
        look: 'save',
        press: 'save',
        then: { asking: true },
      },
    ],
    practice: {
      start: { page: 'data' },
      tasks: [
        {
          ask: w(
            'The year ends, and you want a copy of everything. Have it prepared.',
            'تنتهي السنة وتريد نسخة من كل شيء. اطلب تجهيزها.',
          ),
          press: 'make',
          hint: w('It is the filled button.', 'هو الزر الملوّن.'),
          then: { page: 'files' },
        },
        {
          ask: w(
            'A little later the copy stands in Downloads. Take the records.',
            'بعد قليل تظهر النسخة في التنزيلات. خذ السجلات.',
          ),
          press: 'get',
          hint: w('The button stands under the list.', 'الزر موجود أسفل القائمة.'),
          then: { page: 'data', got: true, keepOnly: true, files: 'filesLong', people: 'peopleKeep' },
        },
        {
          ask: w(
            'Photos older than a year may go, but customers must stay.',
            'يمكن حذف الصور الأقدم من سنة، ويجب أن يبقى العملاء.',
          ),
          press: 'filesYear',
          hint: w(
            'The first question is about photos, the second about customers.',
            'السؤال الأول عن الصور، والثاني عن العملاء.',
          ),
          then: { files: 'filesYear' },
        },
        {
          ask: w('Save these rules.', 'احفظ هذه القواعد.'),
          press: 'save',
          hint: w('The button stands under both questions.', 'الزر موجود أسفل السؤالين.'),
          then: { asking: true },
        },
        {
          ask: w('Read what goes today, then agree.', 'اقرأ ما يُحذف اليوم، ثم وافق.'),
          press: 'yes',
          hint: w('It is the red button of the question.', 'هو الزر الأحمر في السؤال.'),
          then: { asking: false, saved: true },
        },
      ],
    },
    real: {
      href: '/settings/data',
      stops: [
        {
          at: '{dataCopyMake}',
          say: w(
            'This prepares a real copy of everything. The activity list shows who took it.',
            'يجهز هذا نسخة حقيقية من كل شيء. ويظهر في سجل النشاط من أخذها.',
          ),
          wait: loading,
        },
        {
          at: '{dataKeep}',
          say: w(
            'Leave both at “{dataForever}” if you are not sure. What is removed cannot come back.',
            'اترك الاثنين على «{dataForever}» إذا لم تكن متأكدًا. ما يُحذف لا يعود.',
          ),
          wait: w(
            'This part is missing while the business is closing.',
            'لا يظهر هذا الجزء والنشاط قيد الإغلاق.',
          ),
        },
      ],
    },
  },

  'close-business': {
    pages: {
      data: {
        title: 'dataTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'dataCopy',
            at: 'copy',
            when: 'copyFirst',
            parts: [
              { button: 'dataCopyMake', icon: 'download', at: 'make', unless: 'copied' },
              { state: ['good', 'saved'], icon: 'check', when: 'copied' },
            ],
          },
          {
            card: 'dataClose',
            at: 'steps',
            unless: 'closingOrForm',
            parts: [
              {
                rows: [
                  {
                    title: 'dataToday',
                    note: w('Replies stop, and channels are disconnected', 'تتوقف الردود وتُفصل القنوات'),
                    icon: 'pause',
                    at: 'now',
                  },
                  {
                    title: w('For 30 days', 'لمدة 30 يومًا'),
                    note: w(
                      'Your team can read, and you can come back',
                      'يستطيع فريقك القراءة، ويمكنك التراجع',
                    ),
                    icon: 'clock',
                    at: 'wait',
                  },
                  {
                    title: w('After 30 days', 'بعد 30 يومًا'),
                    note: w('Everything is erased', 'يُمحى كل شيء'),
                    icon: 'trash',
                    at: 'after',
                  },
                ],
              },
            ],
          },
          {
            card: 'dataClose',
            at: 'form',
            when: 'form',
            parts: [
              { field: w('Type “Noor Home” to confirm', 'اكتب «نور هوم» للتأكيد'), fill: 'name', at: 'name' },
              { button: 'dataCloseNow', danger: true, at: 'close' },
            ],
          },
          {
            card: 'dataClosing',
            at: 'closing',
            when: 'closing',
            parts: [{ text: 'dataReopenHelp' }, { button: 'dataReopen', main: true, at: 'reopen' }],
          },
          {
            state: ['good', w('The business is open', 'النشاط مفتوح')],
            icon: 'check',
            when: 'open',
            at: 'open',
          },
          {
            rows: [
              { title: w('WhatsApp', 'واتساب'), state: ['bad', 'isNotConnected'], icon: 'chat' },
              { title: 'siteTitle', state: ['bad', 'isNotConnected'], icon: 'globe' },
            ],
            when: 'open',
            at: 'channels',
          },
        ],
      },
    },
    start: { page: 'data' },
    scenes: [
      {
        say: w(
          'Only you, the owner, can close the business. Replies stop at once, and your channels and website are disconnected.',
          'أنت وحدك، المالك، تستطيع إغلاق النشاط. تتوقف الردود فورًا، وتُفصل قنواتك وموقعك.',
        ),
        look: 'now',
      },
      {
        say: w(
          'For 30 days your team can still read everything. You can take a copy, or change your mind.',
          'لمدة 30 يومًا يستطيع فريقك قراءة كل شيء. ويمكنك أخذ نسخة أو التراجع.',
        ),
        look: 'wait',
      },
      {
        say: w(
          'Then customers, messages, files and sales are erased. Nobody can bring them back, and that includes us.',
          'بعدها يُمحى العملاء والرسائل والملفات والمبيعات. لا يستطيع أحد استعادتها، ولا حتى نحن.',
        ),
        look: 'after',
      },
      {
        say: w(
          'To close, you type the exact name of the business. That stops a press by mistake.',
          'لإغلاق النشاط تكتب اسمه كما هو. هذا يمنع الضغط بالخطأ.',
        ),
        look: 'form',
        show: { closingOrForm: true, form: true, name: w('Noor Home', 'نور هوم') },
        press: 'close',
        then: { form: false, closing: true },
      },
      {
        say: w(
          '“{dataReopen}” stops the closing. Your records are still there, but you set up the channels and keys again.',
          'يوقف زر «{dataReopen}» الإغلاق. تبقى سجلاتك، لكنك تعيد إعداد القنوات والمفاتيح.',
        ),
        look: 'reopen',
        press: 'reopen',
        then: { closing: false, open: true },
      },
    ],
    practice: {
      start: { page: 'data', closingOrForm: true, form: true, copyFirst: true },
      tasks: [
        {
          ask: w(
            'Noor Home closes its doors. First keep what you may need later.',
            'يغلق نور هوم أبوابه. احتفظ أولًا بما قد تحتاجه لاحقًا.',
          ),
          press: 'make',
          hint: w('Before you close, take a copy.', 'خذ نسخة قبل الإغلاق.'),
          then: { copied: true },
        },
        {
          ask: w('Write the name of the business, then close it.', 'اكتب اسم النشاط، ثم أغلقه.'),
          press: 'close',
          into: 'name',
          writes: w('The name is still empty.', 'الاسم ما زال فارغًا.'),
          hint: w('The name stands above the empty field.', 'الاسم مكتوب فوق الحقل الفارغ.'),
          then: { form: false, copyFirst: false, closing: true },
        },
        {
          ask: w(
            'A week later you find a new shop. Keep the business.',
            'بعد أسبوع وجدت محلًا جديدًا. احتفظ بالنشاط.',
          ),
          press: 'reopen',
          hint: w('It is the filled button.', 'هو الزر الملوّن.'),
          then: { closing: false, open: true },
        },
      ],
    },
    check: {
      ask: w(
        'You closed the business 40 days ago. Today the tax office asks for an old sale. Where do you find it?',
        'أغلقت النشاط قبل 40 يومًا. واليوم تطلب مصلحة الضرائب بيعًا قديمًا. أين تجده؟',
      ),
      answers: [
        {
          text: w('I sign in and press “{dataReopen}”', 'أدخل وأضغط «{dataReopen}»'),
          because: w(
            'That works for 30 days. After that everything is erased.',
            'هذا ممكن لمدة 30 يومًا. بعدها يُمحى كل شيء.',
          ),
        },
        {
          text: w('Only in the copy that I took before', 'فقط في النسخة التي أخذتها من قبل'),
          right: true,
          because: w(
            'Take the copy before you close, or in the 30 days after it.',
            'خذ النسخة قبل الإغلاق، أو خلال 30 يومًا بعده.',
          ),
        },
        {
          text: w('Support brings it back for me', 'يستعيده الدعم لي'),
          because: w(
            'Nobody can bring erased records back, and that includes support.',
            'لا يستطيع أحد استعادة السجلات الممحوة، ولا حتى الدعم.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/data',
      stops: [
        {
          at: '{dataCopyMake}',
          say: w(
            'Begin here if you ever leave. Take the copy first.',
            'ابدأ من هنا إذا قررت المغادرة يومًا. خذ النسخة أولًا.',
          ),
          wait: loading,
        },
        {
          at: '{dataClose}',
          say: w(
            'Read this part, and press nothing. It would close your real business.',
            'اقرأ هذا الجزء ولا تضغط شيئًا. فهو يغلق نشاطك الحقيقي.',
          ),
          wait: w(
            'This part is missing while the business is closing.',
            'لا يظهر هذا الجزء والنشاط قيد الإغلاق.',
          ),
        },
      ],
    },
  },
} satisfies Lessons;
