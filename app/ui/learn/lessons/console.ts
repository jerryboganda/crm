import { w, type Block, type Lessons } from '../content.ts';

const newSettings: Block = {
  sides: [
    [{ field: 'businessLanguage', value: 'arabic' }],
    [{ field: 'currency', value: w('EGP', 'EGP') }],
    [{ field: 'timeZone', value: w('Cairo', 'القاهرة') }],
  ],
};

export const content = {
  'ops-health': {
    pages: {
      home: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: null,
            at: 'vitals',
            parts: [
              { state: ['good', 'healthGood'], at: 'running' },
              {
                state: [
                  'bad',
                  w('Backups stay on this server only.', 'النسخ الاحتياطية على هذا الخادم فقط.'),
                ],
                at: 'copies',
              },
              { state: ['bad', 'copyRestoredNever'], at: 'tested' },
            ],
          },
          {
            card: 'opsAttention',
            at: 'attention',
            parts: [
              {
                rows: [
                  {
                    at: 'matter',
                    title: w('Noor Home: WhatsApp stopped', 'نور هوم: توقف واتساب'),
                    note: w(
                      'First: its owner connects it again. With Lina',
                      'ابدأ هنا: يعيد المالك ربطه. المسؤول: لينا',
                    ),
                    end: { time: '08:40' },
                  },
                ],
              },
            ],
          },
          {
            card: 'failedWork',
            at: 'failed',
            parts: [
              {
                rows: [
                  {
                    title: w('Password email', 'بريد كلمة المرور'),
                    note: w('Noor Home. The mail server did not answer.', 'نور هوم. لم يرد خادم البريد.'),
                  },
                ],
                unless: 'retried',
              },
              { button: 'retryJob', icon: 'refresh', at: 'retry', unless: 'retried' },
              { state: ['good', 'failedNone'], at: 'none', when: 'retried' },
            ],
          },
          {
            card: 'delaysTitle',
            at: 'delays',
            parts: [
              {
                figures: [
                  { label: 'delaysInside', value: w('0.8 s', '0.8 ث'), note: 'delaysDay', at: 'inside' },
                  { label: 'delaysOutside', value: w('3.1 s', '3.1 ث'), note: 'delaysDay', at: 'outside' },
                ],
              },
            ],
          },
          {
            card: 'opsClosing',
            at: 'closing',
            parts: [
              {
                rows: [
                  {
                    icon: 'clock',
                    title: w('Second client', 'عميل ثانٍ'),
                    note: w(
                      'Asked on 1 October, erased on 31 October',
                      'طُلب في 1 أكتوبر، ويُمحى في 31 أكتوبر',
                    ),
                  },
                ],
              },
            ],
          },
        ],
      },
      top: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          { button: 'backToWork', icon: 'back', at: 'back' },
          {
            choice: 'theme',
            chosen: 'theme',
            options: [
              { at: 'system', label: 'themeSystem' },
              { at: 'light', label: 'themeLight' },
              { at: 'dark', label: 'themeDark' },
            ],
          },
          { button: 'language', at: 'language' },
        ],
      },
      work: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            rows: [
              {
                person: true,
                title: w('Sara Khaled', 'سارة خالد'),
                note: w('Waits for a reply', 'تنتظر ردًا'),
              },
            ],
          },
        ],
      },
    },
    start: { page: 'home' },
    scenes: [
      {
        say: w(
          'Start at the top. The first line says whether background work runs. A red line is yours to mend: here a lost server loses every backup.',
          'ابدأ من الأعلى. يبين السطر الأول هل تعمل الأعمال الخلفية. والسطر الأحمر عليك إصلاحه: هنا إذا ضاع الخادم ضاعت كل النسخ.',
        ),
        look: 'vitals',
      },
      {
        say: w(
          '“{opsAttention}” names the business, what stopped, what to do first and who has it.',
          'يذكر قسم «{opsAttention}» اسم النشاط وما توقف وأول ما يجب فعله ومن يتولاه.',
        ),
        look: 'attention',
      },
      {
        say: w(
          'Some work gave up after several tries. Mend the cause first, then press “{retryJob}”.',
          'بعض الأعمال توقفت بعد عدة محاولات. أصلح السبب أولًا ثم اضغط «{retryJob}».',
        ),
        look: 'failed',
        press: 'retry',
        then: { retried: true },
      },
      {
        say: w(
          'See how long messages take. The goal is 95 in 100 within 2 seconds. “{delaysInside}” is the part your server causes.',
          'انظر كم تستغرق الرسائل. الهدف أن تصل 95 من كل 100 خلال ثانيتين. و«{delaysInside}» هو الجزء الذي يسببه خادمك.',
        ),
        look: 'delays',
      },
      {
        say: w(
          '“{opsClosing}” appears when an owner closes a business. After 30 days everything in it is erased. Its owner or an admin can stop that, you cannot.',
          'يظهر قسم «{opsClosing}» عندما يغلق مالك نشاطه. بعد 30 يومًا يُمحى كل ما فيه. يستطيع مالكه أو مدير فيه إيقاف ذلك، أما أنت فلا.',
        ),
        look: 'closing',
      },
    ],
    practice: {
      start: { page: 'home' },
      tasks: [
        {
          ask: w('Press the problem that a business has now.', 'اضغط المشكلة الموجودة لدى أحد الأنشطة الآن.'),
          press: 'matter',
          hint: w('It is under “{opsAttention}”.', 'تجدها تحت «{opsAttention}».'),
          then: { matter: true },
        },
        {
          ask: w(
            'The mail server works again. Run the stopped work once more.',
            'عاد خادم البريد إلى العمل. شغّل العمل المتوقف مرة أخرى.',
          ),
          press: 'retry',
          hint: w(
            'Go down to “{failedWork}”. The button is under the line.',
            'انزل إلى «{failedWork}». الزر تحت السطر.',
          ),
          then: { retried: true },
        },
        {
          ask: w('Press the delay that your own server causes.', 'اضغط التأخر الذي يسببه خادمك أنت.'),
          press: 'inside',
          hint: w(
            'It is one of the two figures under “{delaysTitle}”.',
            'هو أحد الرقمين تحت «{delaysTitle}».',
          ),
          then: { page: 'top', theme: 'system' },
        },
        {
          ask: w(
            'These choices are at the top of each console page. It is dark outside. Choose the dark theme.',
            'هذه الاختيارات في أعلى كل صفحة من لوحة الخدمة. حلّ الظلام. اختر المظهر الداكن.',
          ),
          press: 'dark',
          hint: w('Press “{themeDark}” under “{theme}”.', 'اضغط «{themeDark}» تحت «{theme}».'),
          then: { theme: 'dark' },
        },
        {
          ask: w(
            '“{language}” changes the language. You also work in a business yourself, so go back to it now.',
            'زر «{language}» يغيّر اللغة. وأنت تعمل أيضًا في أحد الأنشطة، فارجع إليه الآن.',
          ),
          press: 'back',
          hint: w('Press “{backToWork}” at the top.', 'اضغط «{backToWork}» في الأعلى.'),
          then: { page: 'work' },
        },
      ],
    },
    real: {
      href: '/operator',
      stops: [
        {
          at: '{opsAttention}',
          say: w(
            'Read this part every morning. The page brings itself up to date while it is open.',
            'اقرأ هذا الجزء كل صباح. تتحدث الصفحة وحدها ما دامت مفتوحة.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{delaysTitle}',
          say: w(
            'Compare the last 24 hours with the last 7 days. A rise inside the service is yours to look into.',
            'قارن آخر 24 ساعة بآخر 7 أيام. إذا ارتفع الرقم داخل الخدمة فعليك أنت بحثه.',
          ),
          wait: w('Go down the page to “{delaysTitle}”.', 'انزل في الصفحة إلى «{delaysTitle}».'),
        },
      ],
    },
  },
  'ops-pause': {
    pages: {
      customer: {
        title: w('Noor Home', 'نور هوم'),
        frame: 'customer',
        blocks: [
          {
            message: w(
              'Hello Mona, the oak lamp is still 230.00.',
              'أهلًا منى، ما زال مصباح البلوط بسعر 230.00.',
            ),
            from: 'customer',
            meta: w('Automatic follow-up', 'متابعة تلقائية'),
            at: 'old-price',
          },
          { message: w('Your page says 320.00.', 'في صفحتكم السعر 320.00.'), from: 'team' },
        ],
      },
      home: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: 'opsHolds',
            at: 'holds',
            parts: [
              { text: 'opsHoldsNone', quiet: true, unless: 'held' },
              {
                rows: [
                  {
                    title: 'target_followups',
                    note: { from: 'reason' },
                    end: w('Noor Home', 'نور هوم'),
                  },
                ],
                at: 'held',
                when: 'held',
              },
              { button: 'opsResume', icon: 'play', at: 'resume', when: 'held' },
              { button: 'opsHold', icon: 'pause', at: 'open', unless: 'held' },
            ],
          },
        ],
      },
      form: {
        title: 'opsHold',
        nav: 'steps',
        frame: 'console',
        blocks: [
          { field: 'opsClient', value: w('Noor Home', 'نور هوم') },
          {
            choice: 'opsHoldWhat',
            chosen: 'what',
            at: 'what',
            options: [
              { at: 'followups', label: 'target_followups' },
              { at: 'ai', label: 'target_ai' },
              { at: 'updates', label: 'target_updates' },
            ],
          },
          { field: 'opsHoldReason', fill: 'reason', at: 'reason' },
          { button: 'opsHold', danger: true, at: 'hold' },
        ],
      },
    },
    start: { page: 'customer' },
    scenes: [
      {
        say: w(
          'Noor Home calls you. Its automatic follow-ups give an old price, and more of them are about to go out.',
          'يتصل بك نور هوم. متابعاته التلقائية تذكر سعرًا قديمًا، والمزيد منها على وشك الخروج.',
        ),
        look: 'old-price',
      },
      {
        say: w(
          'You can stop one kind of work for one business. The other businesses notice nothing.',
          'يمكنك إيقاف نوع واحد من الأعمال لنشاط واحد. ولا تلاحظ الأنشطة الأخرى شيئًا.',
        ),
        show: { page: 'home' },
        look: 'holds',
        press: 'open',
        then: { page: 'form' },
      },
      {
        say: w(
          'Choose what stops. Staff there can go on writing to customers themselves.',
          'اختر ما يتوقف. ويستطيع الموظفون هناك مواصلة الكتابة إلى العملاء بأنفسهم.',
        ),
        look: 'what',
        press: 'followups',
        then: { what: 'followups' },
      },
      {
        say: w(
          'Write the reason in words the owner understands, because the business reads it. Then press “{opsHold}”.',
          'اكتب السبب بكلمات يفهمها المالك، لأن النشاط يقرؤه. ثم اضغط «{opsHold}».',
        ),
        show: {
          reason: w('Old price in the text. You asked us to stop.', 'سعر قديم في النص. طلبتم منا الإيقاف.'),
        },
        look: 'reason',
        press: 'hold',
        then: { page: 'home', held: true },
      },
      {
        say: w(
          'Stopped work is not deleted. It waits, and goes on when you press “{opsResume}”. Make sure the price is mended first.',
          'العمل المتوقف لا يُحذف. ينتظر ثم يكمل عندما تضغط «{opsResume}». تأكد أولًا من تصحيح السعر.',
        ),
        look: 'resume',
      },
    ],
    practice: {
      start: { page: 'home' },
      tasks: [
        {
          ask: w('Start pausing work for Noor Home.', 'ابدأ إيقاف العمل لدى نور هوم.'),
          press: 'open',
          hint: w('The button is under “{opsHolds}”.', 'الزر تحت «{opsHolds}».'),
          then: { page: 'form' },
        },
        {
          ask: w('Its follow-ups are wrong. Choose what to pause.', 'متابعاته خاطئة. اختر ما توقفه.'),
          press: 'followups',
          hint: w('Choose “{target_followups}” from the three.', 'اختر «{target_followups}» من بين الثلاثة.'),
          then: { what: 'followups' },
        },
        {
          ask: w('Tell the business why, and pause the work.', 'أخبر النشاط بالسبب وأوقف العمل.'),
          into: 'reason',
          press: 'hold',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          hint: w(
            'Write in “{opsHoldReason}”, then press “{opsHold}”.',
            'اكتب في «{opsHoldReason}» ثم اضغط «{opsHold}».',
          ),
          then: { page: 'home', held: true },
        },
        {
          ask: w('The owner has mended the price. Let the work go on.', 'صحح المالك السعر. دع العمل يكمل.'),
          press: 'resume',
          hint: w('Press “{opsResume}” under the paused work.', 'اضغط «{opsResume}» تحت العمل المتوقف.'),
          then: { held: false },
        },
      ],
    },
    real: {
      href: '/operator',
      stops: [
        {
          at: '{opsHold}',
          say: w(
            'This stops real work for a real business. Look at the form, and leave it empty unless you mean it.',
            'هذا يوقف عملًا حقيقيًا لنشاط حقيقي. انظر إلى النموذج، ولا تملأه إلا إذا كنت تقصد ذلك.',
          ),
          wait: w('Go down the page to “{opsHolds}”.', 'انزل في الصفحة إلى «{opsHolds}».'),
        },
      ],
    },
  },
  'ops-alerts': {
    pages: {
      phone: {
        title: w('Lina’s phone', 'هاتف لينا'),
        frame: 'phone',
        blocks: [
          {
            rows: [
              {
                icon: 'bell',
                title: w('Noor Home: WhatsApp stopped', 'نور هوم: توقف واتساب'),
                note: w('Its owner connects it again.', 'يعيد المالك ربطه.'),
                end: { time: '02:10' },
              },
            ],
            at: 'broke',
          },
          {
            rows: [
              {
                icon: 'check',
                title: w('Noor Home: WhatsApp works again', 'نور هوم: عاد واتساب إلى العمل'),
                end: { time: '02:35' },
              },
            ],
            at: 'over',
          },
        ],
      },
      home: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: 'opsContactTitle',
            at: 'panel',
            parts: [
              { state: ['bad', 'opsNoMail'], at: 'no-mail', when: 'noMail' },
              {
                choice: 'opsContact',
                chosen: 'who',
                at: 'who',
                options: [
                  { at: 'all', label: 'opsContactAll' },
                  { at: 'lina', label: w('Lina', 'لينا') },
                  { at: 'omar', label: w('Omar', 'عمر') },
                ],
              },
              { button: 'opsContactSave', main: true, at: 'save', unless: 'saved' },
              { state: ['good', w('Saved', 'تم الحفظ')], when: 'saved' },
            ],
          },
          {
            card: 'opsAttention',
            at: 'attention',
            when: 'hers',
            parts: [
              {
                rows: [
                  {
                    title: w('Noor Home: WhatsApp stopped', 'نور هوم: توقف واتساب'),
                    note: w('With Lina', 'المسؤول: لينا'),
                    end: { time: '02:10' },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'phone' },
    scenes: [
      {
        say: w(
          'When something breaks for any business, one notice comes at once. Another comes when it is over.',
          'عندما يتعطل شيء لدى أي نشاط يصل إشعار فورًا. ويصل إشعار آخر عندما تنتهي المشكلة.',
        ),
        look: 'broke',
      },
      {
        say: w(
          'You choose who gets them. One named person works best for nights, because then nobody waits for somebody else.',
          'أنت تختار من تصله. شخص واحد محدد أنسب لليل، فلا ينتظر أحد أن يتصرف غيره.',
        ),
        show: { page: 'home', who: 'all' },
        look: 'who',
        press: 'lina',
        then: { who: 'lina' },
      },
      {
        say: w(
          'Press “{opsContactSave}”. Lina now also gets the emails about plans that are about to end.',
          'اضغط «{opsContactSave}». تصل إلى لينا الآن أيضًا رسائل البريد عن الخطط التي قاربت على الانتهاء.',
        ),
        look: 'panel',
        press: 'save',
        then: { saved: true, hers: true },
      },
      {
        say: w(
          'Each problem in the console carries her name, so the others know who has it. Choose again before she goes on leave.',
          'تحمل كل مشكلة في لوحة الخدمة اسمها، فيعرف الآخرون من يتولاها. اختر من جديد قبل أن تأخذ إجازة.',
        ),
        look: 'attention',
      },
      {
        say: w(
          'Do you see this red line? Then no email goes out, and only a phone with notifications on hears of a problem.',
          'هل ترى هذا السطر الأحمر؟ إذن لا يخرج أي بريد، ولا يصل خبر المشكلة إلا إلى هاتف فُعّلت إشعاراته.',
        ),
        show: { noMail: true },
        look: 'no-mail',
      },
    ],
    practice: {
      start: { page: 'home', who: 'all' },
      tasks: [
        {
          ask: w('Omar has the night duty this week. Choose him.', 'عمر هو المناوب ليلًا هذا الأسبوع. اختره.'),
          press: 'omar',
          hint: w('His name is under “{opsContact}”.', 'اسمه تحت «{opsContact}».'),
          then: { who: 'omar' },
        },
        {
          ask: w('Keep your choice.', 'احفظ اختيارك.'),
          press: 'save',
          hint: w('Press “{opsContactSave}” under the names.', 'اضغط «{opsContactSave}» تحت الأسماء.'),
          then: { saved: true },
        },
      ],
    },
    real: {
      href: '/operator',
      stops: [
        {
          at: '{opsContactTitle}',
          say: w(
            'Check that the right person is chosen here. A change counts from the next problem on.',
            'تأكد من اختيار الشخص المناسب هنا. يسري التغيير من المشكلة التالية.',
          ),
          wait: w('Go down the page to “{opsContactTitle}”.', 'انزل في الصفحة إلى «{opsContactTitle}».'),
        },
      ],
    },
  },
  'ops-owners': {
    pages: {
      invite: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: 'newOwners',
            at: 'new',
            parts: [
              { field: 'email', fill: 'owner', at: 'owner' },
              { button: 'makeLink', main: true, at: 'make', unless: 'made' },
              {
                rows: [
                  {
                    icon: 'link',
                    title: w('example.com/register/7Q2x', 'example.com/register/7Q2x'),
                    note: w('Works for 14 days', 'يعمل 14 يومًا'),
                  },
                ],
                at: 'link',
                when: 'made',
              },
              {
                line: [{ button: 'newLink' }, { button: 'withdraw' }],
                when: 'made',
              },
            ],
          },
        ],
      },
      password: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: 'forgottenPasswords',
            at: 'forgotten',
            parts: [
              { field: 'email', value: w('huda@example.com', 'huda@example.com') },
              { field: 'resetReason', fill: 'how', at: 'how' },
              { button: 'passwordLink', main: true, at: 'send', unless: 'linked' },
              {
                rows: [
                  {
                    icon: 'link',
                    title: w('example.com/reset/9K4m', 'example.com/reset/9K4m'),
                    note: 'passwordLinkHint',
                  },
                ],
                at: 'once',
                when: 'linked',
              },
            ],
          },
        ],
      },
      authenticator: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: 'lostAuthenticators',
            at: 'lost',
            parts: [
              { field: 'email', value: w('huda@example.com', 'huda@example.com'), unless: 'started' },
              {
                field: 'resetReason',
                value: w('Called her at the number we have', 'اتصلت بها على الرقم المسجل لدينا'),
                unless: 'started',
              },
              { button: 'startReset', danger: true, at: 'start', unless: 'started' },
              {
                rows: [
                  {
                    title: w('huda@example.com', 'huda@example.com'),
                    note: w('Ends tomorrow at 10:15', 'تنتهي غدًا الساعة 10:15'),
                    state: ['wait', w('Waiting', 'في الانتظار')],
                  },
                ],
                at: 'running',
                when: 'started',
              },
              { button: 'stopReset', at: 'stop', when: 'started' },
            ],
          },
        ],
      },
    },
    start: { page: 'invite' },
    scenes: [
      {
        say: w(
          'A new owner needs your yes. Enter their email, press “{makeLink}” and send the link. It opens one business.',
          'يحتاج المالك الجديد إلى موافقتك. أدخل بريده واضغط «{makeLink}» ثم أرسل الرابط. يفتح الرابط نشاطًا واحدًا.',
        ),
        show: { owner: w('huda@example.com', 'huda@example.com') },
        look: 'new',
        press: 'make',
        then: { made: true },
      },
      {
        say: w(
          'Somebody says that they forgot their password. First make sure who it is: call the number you already have.',
          'يقول شخص إنه نسي كلمة مروره. تأكد أولًا من هويته: اتصل بالرقم الموجود لديك من قبل.',
        ),
        show: { page: 'password' },
        look: 'how',
      },
      {
        say: w(
          'Write how you checked. The owners of that business are told of the link and read this. It works once, within 24 hours.',
          'اكتب كيف تأكدت. يعلم مالكو ذلك النشاط بالرابط ويقرؤون ما كتبت. يعمل الرابط مرة واحدة خلال 24 ساعة.',
        ),
        show: { how: w('Called her at the number we have', 'اتصلت بها على الرقم المسجل لدينا') },
        look: 'forgotten',
        press: 'send',
        then: { linked: true },
      },
      {
        say: w(
          'A lost authenticator is slower on purpose. It is removed after 24 hours, and until then its owner can stop you.',
          'تطبيق المصادقة المفقود أبطأ عن قصد. يُزال بعد 24 ساعة، وحتى ذلك الوقت يستطيع صاحبه إيقافك.',
        ),
        show: { page: 'authenticator' },
        look: 'lost',
        press: 'start',
        then: { started: true },
      },
      {
        say: w(
          'If you begin to doubt who asked, press “{stopReset}”. After the 24 hours they are signed out everywhere and set it up again.',
          'إذا شككت في من طلب ذلك فاضغط «{stopReset}». بعد 24 ساعة يخرج صاحب الحساب من كل الأجهزة ويُعد التطبيق من جديد.',
        ),
        look: 'running',
      },
    ],
    practice: {
      start: { page: 'password' },
      tasks: [
        {
          ask: w(
            'You called Huda and it is her. Write that down and make her link.',
            'اتصلت بهدى وهي صاحبة الطلب. اكتب ذلك وأنشئ رابطها.',
          ),
          into: 'how',
          press: 'send',
          writes: w('Write how you checked first.', 'اكتب أولًا كيف تأكدت.'),
          hint: w(
            'Write in “{resetReason}”, then press “{passwordLink}”.',
            'اكتب في «{resetReason}» ثم اضغط «{passwordLink}».',
          ),
          then: { page: 'authenticator', linked: true },
        },
        {
          ask: w(
            'She lost her authenticator too. Start the reset.',
            'فقدت تطبيق المصادقة أيضًا. ابدأ إعادة الضبط.',
          ),
          press: 'start',
          hint: w(
            'It is the red button under “{lostAuthenticators}”.',
            'هو الزر الأحمر تحت «{lostAuthenticators}».',
          ),
          then: { started: true },
        },
        {
          ask: w('Huda found her phone. Stop the reset.', 'وجدت هدى هاتفها. أوقف إعادة الضبط.'),
          press: 'stop',
          hint: w('The button is under her email address.', 'الزر تحت بريدها الإلكتروني.'),
          then: { started: false },
        },
      ],
    },
    check: {
      ask: w(
        'A new address writes: “I own Noor Home. Send me a password link now, it is urgent.” What do you do?',
        'يصلك من عنوان جديد: «أنا مالك نور هوم. أرسل لي رابط كلمة مرور الآن، الأمر عاجل.» ماذا تفعل؟',
      ),
      answers: [
        {
          text: w('Send the link. It works only once.', 'أرسل الرابط. فهو يعمل مرة واحدة فقط.'),
          because: w(
            'Once is enough. Whoever has the link sets a new password and is in the business.',
            'مرة واحدة تكفي. من يحمل الرابط يضع كلمة مرور جديدة ويدخل النشاط.',
          ),
        },
        {
          text: w('Call the owner at the number you already have.', 'أتصل بالمالك على الرقم الموجود لدي.'),
          right: true,
          because: w(
            'That reaches the real owner. A number or address in the message itself proves nothing.',
            'هكذا تصل إلى المالك الحقيقي. أما الرقم أو العنوان المكتوب في الرسالة نفسها فلا يثبت شيئًا.',
          ),
        },
        {
          text: w(
            'Reset the authenticator, because that takes 24 hours.',
            'أعيد ضبط تطبيق المصادقة، لأنه يستغرق 24 ساعة.',
          ),
          because: w(
            'That takes away the second lock of an account, and nobody has lost it.',
            'هذا يزيل القفل الثاني للحساب، ولم يفقده أحد.',
          ),
        },
      ],
    },
    real: {
      href: '/operator',
      stops: [
        {
          at: '{newOwners}',
          say: w(
            'Owners you approved wait here until they join, and you can withdraw one. If your server sends email, the button is “{approveOwner}”.',
            'ينتظر هنا المالكون الذين وافقت عليهم حتى ينضموا، ويمكنك سحب الموافقة. إذا كان خادمك يرسل بريدًا فالزر هو «{approveOwner}».',
          ),
          wait: w('Go down the page to “{newOwners}”.', 'انزل في الصفحة إلى «{newOwners}».'),
        },
        {
          at: '{forgottenPasswords}',
          say: w(
            'This is only for people who own a business. An owner makes the links for their own team.',
            'هذا لمن يملكون نشاطًا فقط. أما فريق كل نشاط فينشئ المالك روابطه بنفسه.',
          ),
          wait: w(
            'It is there only when your server sends no email. Otherwise people get their link by email.',
            'يظهر فقط عندما لا يرسل خادمك بريدًا. وإلا فيصل الرابط إلى الأشخاص بالبريد.',
          ),
        },
        {
          at: '{lostAuthenticators}',
          say: w(
            'A reset that is running shows here with the time it ends. Do not start one to try it.',
            'تظهر هنا كل إعادة ضبط جارية مع وقت انتهائها. لا تبدأ واحدة للتجربة.',
          ),
          wait: w(
            'Go down the page to “{lostAuthenticators}”.',
            'انزل في الصفحة إلى «{lostAuthenticators}».',
          ),
        },
      ],
    },
  },
  'ops-open': {
    pages: {
      list: {
        title: 'bizTitle',
        nav: 'building',
        frame: 'console',
        blocks: [
          {
            card: 'bizCreate',
            at: 'create-card',
            unless: 'created',
            parts: [
              { text: 'bizCreateHelp', quiet: true },
              { button: 'bizDetails', icon: 'plus', main: true, at: 'details' },
            ],
          },
          { field: 'bizFind', fill: 'find', at: 'find', when: 'many' },
          {
            card: w('Noor Home', 'نور هوم'),
            at: 'business',
            when: 'created',
            end: ['wait', 'bizWaiting'],
            parts: [
              {
                rows: [
                  {
                    icon: 'link',
                    title: { from: 'link' },
                    note: 'bizLinkByHand',
                  },
                ],
                at: 'link',
              },
              { button: 'bizNewLink', icon: 'link', at: 'again' },
              { text: 'bizNewLinkHelp', quiet: true },
            ],
          },
        ],
      },
      form: {
        title: 'bizCreate',
        nav: 'building',
        frame: 'console',
        blocks: [
          { field: 'business', fill: 'name', at: 'name' },
          { field: 'bizAdmin', value: w('huda@example.com', 'huda@example.com'), at: 'admin' },
          { ...newSettings, at: 'settings' },
          {
            choice: null,
            chosen: 'plan',
            at: 'plan',
            options: [
              { at: 'trial', label: 'bizTrial' },
              { at: 'agreed', label: 'bizByHand' },
            ],
          },
          { button: 'bizCreate', main: true, at: 'create' },
        ],
      },
    },
    start: { page: 'list', plan: 'trial', link: w('example.com/join/5T8w', 'example.com/join/5T8w') },
    scenes: [
      {
        say: w(
          'You can open a business for a client. You never learn their password, and they never need yours.',
          'يمكنك فتح نشاط لأحد العملاء. لن تعرف كلمة مروره أبدًا، ولن يحتاج إلى كلمة مرورك.',
        ),
        look: 'create-card',
        press: 'details',
        then: { page: 'form' },
      },
      {
        say: w(
          'Write the name and the email of their first admin. That person becomes the owner, so check the address letter by letter.',
          'اكتب الاسم وبريد أول مدير. هذا الشخص يصبح المالك، فراجع العنوان حرفًا حرفًا.',
        ),
        show: { name: w('Noor Home', 'نور هوم') },
        look: 'admin',
      },
      {
        say: w(
          'Set the language, currency and time zone of the client. Their prices and working hours follow these.',
          'حدد لغة العميل وعملته ومنطقته الزمنية. تعتمد عليها أسعاره وساعات عمله.',
        ),
        look: 'settings',
      },
      {
        say: w(
          'Choose the trial, or a plan you agreed on. An agreed plan has to be written under “{opsPlans}” before you come here.',
          'اختر الفترة التجريبية أو خطة اتفقتم عليها. تُكتب الخطة المتفق عليها أولًا في «{opsPlans}».',
        ),
        look: 'plan',
        press: 'create',
        then: { page: 'list', created: true },
      },
      {
        say: w(
          'Copy the link now, because it is shown once. Lost it? Press “{bizNewLink}”, and the earlier one stops working.',
          'انسخ الرابط الآن لأنه يظهر مرة واحدة. ضاع منك؟ اضغط «{bizNewLink}» فيتوقف الرابط السابق.',
        ),
        look: 'link',
      },
    ],
    practice: {
      start: { page: 'list', plan: 'trial', link: w('example.com/join/5T8w', 'example.com/join/5T8w') },
      tasks: [
        {
          ask: w('Begin a business for a new client.', 'ابدأ نشاطًا لعميل جديد.'),
          press: 'details',
          hint: w('Press “{bizDetails}” under “{bizCreate}”.', 'اضغط «{bizDetails}» تحت «{bizCreate}».'),
          then: { page: 'form' },
        },
        {
          ask: w('Give it a name and create it.', 'أعطه اسمًا وأنشئه.'),
          into: 'name',
          press: 'create',
          writes: w('Write the name of the business first.', 'اكتب اسم النشاط أولًا.'),
          hint: w(
            'The name goes at the top. The button is at the end of the form.',
            'الاسم في الأعلى. والزر في آخر النموذج.',
          ),
          then: { page: 'list', created: true, many: true, name: w('Noor Home', 'نور هوم') },
        },
        {
          ask: w(
            'With 8 businesses or more, the list has a search box. Find Noor Home, who lost the link, and make another.',
            'عندما يكون لديك 8 أنشطة أو أكثر تظهر خانة بحث فوق القائمة. ابحث عن نور هوم الذي أضاع الرابط، وأنشئ رابطًا آخر.',
          ),
          into: 'find',
          press: 'again',
          writes: w(
            'Write a part of its name in the search box first.',
            'اكتب أولًا جزءًا من اسمه في خانة البحث.',
          ),
          hint: w(
            'Write in “{bizFind}”, then press “{bizNewLink}” on its card.',
            'اكتب في «{bizFind}» ثم اضغط «{bizNewLink}» على بطاقته.',
          ),
          then: { link: w('example.com/join/2B6h', 'example.com/join/2B6h') },
        },
      ],
    },
    real: {
      href: '/operator/businesses',
      stops: [
        {
          at: '{bizDetails}',
          say: w(
            'Open the form and look. A business is made only when you press the button at its end.',
            'افتح النموذج وانظر فيه. لا يُنشأ النشاط إلا عندما تضغط الزر في آخره.',
          ),
          wait: w(
            'It is under “{bizCreate}”, at the top of the page.',
            'تجده تحت «{bizCreate}» في أعلى الصفحة.',
          ),
        },
      ],
    },
  },
  'ops-limits': {
    pages: {
      list: {
        title: 'bizTitle',
        nav: 'building',
        frame: 'console',
        blocks: [
          {
            card: w('Noor Home', 'نور هوم'),
            at: 'business',
            parts: [
              {
                figures: [
                  { label: 'bizSeats', value: w('10 of 10', '10 من 10'), note: 'bizFull', unless: 'raised' },
                  { label: 'bizSeats', value: w('10 of 15', '10 من 15'), when: 'raised' },
                  { label: 'bizNumbers', value: w('1 of 2', '1 من 2') },
                  { label: 'planMessagesUsed', value: w('4,120', '4,120') },
                ],
                at: 'used',
              },
              {
                line: [
                  { button: 'bizCaps', icon: 'dials', at: 'caps' },
                  { button: 'bizSuspend', icon: 'pause', at: 'suspend', unless: 'suspended' },
                  { button: 'bizRestore', icon: 'play', main: true, at: 'restore', when: 'suspended' },
                ],
              },
            ],
          },
          {
            ask: 'bizRestoreAsk',
            when: 'asking',
            at: 'question',
            parts: [
              { text: 'bizRestoreHelp', quiet: true },
              { line: [{ button: 'bizRestore', main: true, at: 'yes' }, { button: 'cancel' }] },
            ],
          },
        ],
      },
      caps: {
        title: 'bizCaps',
        nav: 'building',
        frame: 'console',
        blocks: [
          { text: 'bizCapsHelp', quiet: true },
          { field: 'planSeats', fill: 'seats', at: 'seats' },
          { field: 'bizNumbers', value: 2 },
          { button: 'bizSaveCaps', main: true, at: 'save' },
        ],
      },
      suspend: {
        title: 'bizSuspend',
        nav: 'building',
        frame: 'console',
        blocks: [
          { field: 'bizReason', fill: 'reason', at: 'reason' },
          { text: 'bizSuspendHelp', quiet: true, at: 'what' },
          { button: 'bizSuspend', danger: true, at: 'confirm' },
        ],
      },
      staff: {
        title: w('Noor Home is suspended', 'نور هوم موقوف'),
        frame: 'phone',
        blocks: [{ card: null, at: 'message', parts: [{ text: { from: 'reason' } }] }],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'The card shows what a business uses. “{bizFull}” means that Noor Home cannot take on anybody else.',
          'تعرض البطاقة ما يستهلكه النشاط. وتعني عبارة «{bizFull}» أن نور هوم لا يستطيع إضافة أي موظف.',
        ),
        look: 'used',
        press: 'caps',
        then: { page: 'caps' },
      },
      {
        say: w(
          'Write the most it may have. An empty box means no limit from you. You cannot go below the seats already taken.',
          'اكتب أقصى ما يُسمح به. الخانة الفارغة تعني بلا حد منك. ولا يمكنك النزول عن المقاعد المشغولة.',
        ),
        show: { seats: w('15', '15') },
        look: 'seats',
        press: 'save',
        then: { page: 'list', raised: true },
      },
      {
        say: w(
          'Suspending stops the whole business. All its staff read your reason, so write it calmly and say who to call.',
          'الإيقاف يوقف النشاط كله. يقرأ كل موظفيه السبب، فاكتبه بهدوء واذكر بمن يتصلون.',
        ),
        show: {
          page: 'suspend',
          reason: w(
            'The payment is 30 days late. Please call Omar.',
            'تأخرت الدفعة 30 يومًا. اتصلوا بعمر من فضلكم.',
          ),
        },
        look: 'reason',
        press: 'confirm',
        then: { page: 'staff' },
      },
      {
        say: w(
          'Staff now see this and nothing else. Messages from their customers are still stored, but nobody can answer them.',
          'لا يرى الموظفون الآن سوى هذا. تُحفظ رسائل عملائهم، لكن لا أحد يستطيع الرد عليها.',
        ),
        look: 'message',
      },
      {
        say: w(
          'Nothing was deleted, so you can restore it. Replies that waited are not sent later. Tell the owner to look through them.',
          'لم يُحذف شيء، لذلك يمكنك إعادة تشغيله. والردود التي انتظرت لا تُرسل لاحقًا. اطلب من المالك مراجعتها.',
        ),
        show: { page: 'list', suspended: true },
        look: 'business',
        press: 'restore',
        then: { asking: true },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w('Noor Home hires five people. Open its limits.', 'سيوظف نور هوم خمسة أشخاص. افتح حدوده.'),
          press: 'caps',
          hint: w('Press “{bizCaps}” on its card.', 'اضغط «{bizCaps}» على بطاقته.'),
          then: { page: 'caps' },
        },
        {
          ask: w('Allow 15 seats and save.', 'اسمح بـ15 مقعدًا واحفظ.'),
          into: 'seats',
          press: 'save',
          writes: w('Write the number of seats first.', 'اكتب عدد المقاعد أولًا.'),
          hint: w(
            'Write in “{planSeats}”, then press “{bizSaveCaps}”.',
            'اكتب في «{planSeats}» ثم اضغط «{bizSaveCaps}».',
          ),
          then: { page: 'suspend', raised: true },
        },
        {
          ask: w(
            'Months later nobody pays. Give a reason and suspend it.',
            'بعد أشهر لا أحد يدفع. اكتب سببًا وأوقف النشاط.',
          ),
          into: 'reason',
          press: 'confirm',
          writes: w('Write the reason first. Staff will read it.', 'اكتب السبب أولًا. سيقرؤه الموظفون.'),
          hint: w(
            'The reason is at the top. The red button is under it.',
            'السبب في الأعلى. والزر الأحمر تحته.',
          ),
          then: { page: 'list', suspended: true },
        },
        {
          ask: w('The payment arrived. Bring the business back.', 'وصلت الدفعة. أعد تشغيل النشاط.'),
          press: 'restore',
          hint: w('Press “{bizRestore}” on its card.', 'اضغط «{bizRestore}» على بطاقته.'),
          then: { asking: true },
        },
        {
          ask: w('Read what happens, and say yes.', 'اقرأ ما سيحدث ثم وافق.'),
          press: 'yes',
          hint: w(
            'The question is open. Press “{bizRestore}” in it.',
            'السؤال مفتوح. اضغط «{bizRestore}» داخله.',
          ),
          then: { asking: false, suspended: false },
        },
      ],
    },
    check: {
      ask: w(
        'You suspended Noor Home on Sunday and restored it on Tuesday. Three replies were waiting on Sunday. Where are they?',
        'أوقفت نور هوم يوم الأحد وأعدت تشغيله يوم الثلاثاء. كانت ثلاثة ردود تنتظر يوم الأحد. أين هي؟',
      ),
      answers: [
        {
          text: w('They went out on Tuesday.', 'خرجت يوم الثلاثاء.'),
          because: w(
            'Old replies could be wrong by then, so the app never sends them by itself.',
            'قد لا تصلح الردود القديمة حينها، لذلك لا يرسلها التطبيق وحده أبدًا.',
          ),
        },
        {
          text: w('In the chats, marked as not sent.', 'في المحادثات، ومعلّمة بأنها لم تُرسل.'),
          right: true,
          because: w(
            'Those customers still wait. Staff send each reply again if it still fits.',
            'ما زال هؤلاء العملاء ينتظرون. يعيد الموظفون إرسال كل رد إذا كان ما زال مناسبًا.',
          ),
        },
        {
          text: w('They were deleted.', 'حُذفت.'),
          because: w(
            'Suspending deletes nothing. The replies are in the chats.',
            'الإيقاف لا يحذف شيئًا. الردود موجودة في المحادثات.',
          ),
        },
      ],
    },
    real: {
      href: '/operator/businesses',
      stops: [
        {
          at: '{bizCaps}',
          say: w(
            'Open this to see the limits of a business. They change only when you save.',
            'افتح هذا لترى حدود أحد الأنشطة. لا تتغير إلا عند الحفظ.',
          ),
          wait: w(
            'Each business has a card. Find one that is working.',
            'لكل نشاط بطاقة. ابحث عن نشاط يعمل.',
          ),
        },
        {
          at: '{bizSuspend}',
          say: w(
            'Opening this is safe. The red button inside it stops the business for all its staff at once.',
            'فتح هذا آمن. أما الزر الأحمر بداخله فيوقف النشاط فورًا أمام كل موظفيه.',
          ),
          wait: w(
            'A business that is suspended already has “{bizRestore}” here.',
            'يظهر هنا «{bizRestore}» إذا كان النشاط موقوفًا بالفعل.',
          ),
        },
      ],
    },
  },
  'ops-access': {
    pages: {
      home: {
        title: 'operatorConsole',
        nav: 'steps',
        frame: 'console',
        blocks: [
          {
            card: 'clients',
            at: 'clients',
            parts: [
              {
                rows: [
                  {
                    title: w('Noor Home', 'نور هوم'),
                    note: w('Staff: 10 · Conversations: 214', 'الموظفون: 10 · المحادثات: 214'),
                    state: ['good', 'clientMessaging'],
                  },
                ],
                at: 'totals',
              },
              { button: 'askAccess', icon: 'eye', at: 'ask', unless: 'asked' },
              {
                line: [{ state: ['wait', 'accessWaiting'] }, { button: 'withdraw', at: 'withdraw' }],
                at: 'waiting',
                when: 'waiting',
              },
              {
                line: [
                  { button: 'openAsSupport', main: true, at: 'open' },
                  { button: 'supportEnd', at: 'end' },
                ],
                at: 'live',
                when: 'live',
              },
            ],
          },
        ],
      },
      form: {
        title: 'askAccess',
        nav: 'steps',
        frame: 'console',
        blocks: [
          { field: 'askAccessReason', fill: 'reason', at: 'reason' },
          {
            choice: 'accessHours',
            chosen: 'hours',
            at: 'hours',
            options: [
              { at: 'one', label: w('1 hour', 'ساعة') },
              { at: 'two', label: w('2 hours', 'ساعتان') },
              { at: 'eight', label: w('8 hours', '8 ساعات') },
            ],
          },
          { button: 'sendRequest', main: true, at: 'send' },
        ],
      },
      owner: {
        title: 'supportAccess',
        nav: 'settings',
        blocks: [
          {
            card: 'supportWaiting',
            at: 'request',
            parts: [
              { text: { from: 'reason' } },
              {
                text: w(
                  'Lina asks for access. It would end 2 hours after you approve.',
                  'تطلب لينا الوصول. ينتهي بعد ساعتين من موافقتك.',
                ),
                quiet: true,
              },
              {
                line: [{ button: 'supportApprove', main: true, at: 'approve' }, { button: 'supportDecline' }],
              },
            ],
          },
        ],
      },
      chat: {
        title: w('Sara Khaled', 'سارة خالد'),
        nav: 'inbox',
        blocks: [
          {
            state: [
              'wait',
              w(
                'You are looking as support. Everything here is read only.',
                'أنت تطّلع بصفة الدعم. كل شيء هنا للقراءة فقط.',
              ),
            ],
            icon: 'eye',
            at: 'banner',
          },
          {
            message: w('My picture of the desk does not open.', 'صورة المكتب لا تفتح عندي.'),
            from: 'customer',
          },
          { message: w('I will look into it.', 'سأتحقق من ذلك.'), from: 'team' },
        ],
      },
    },
    start: { page: 'home', hours: 'two' },
    scenes: [
      {
        say: w(
          'The console gives you totals. Chats and customers of a client stay closed to you, also while you mend something.',
          'تعطيك لوحة الخدمة أعدادًا فقط. تبقى محادثات العميل وعملاؤه مغلقة أمامك، حتى وأنت تصلح مشكلة.',
        ),
        look: 'totals',
        press: 'ask',
        then: { page: 'form' },
      },
      {
        say: w(
          'Need to look? Write why, since the owner reads it. Choose the shortest time that is enough.',
          'تحتاج إلى الاطلاع؟ اكتب السبب لأن المالك يقرؤه. واختر أقصر مدة تكفيك.',
        ),
        show: { reason: w('Pictures do not open in one chat', 'الصور لا تفتح في إحدى المحادثات') },
        look: 'reason',
        press: 'send',
        then: { page: 'home', asked: true, waiting: true },
      },
      {
        say: w(
          'Now the owner decides. The time starts at their yes. A request that nobody answers ends after 7 days.',
          'القرار الآن للمالك. تبدأ المدة من لحظة موافقته. والطلب الذي لا يجيب عنه أحد ينتهي بعد 7 أيام.',
        ),
        show: { page: 'owner' },
        look: 'request',
        press: 'approve',
        then: { page: 'home', waiting: false, live: true },
      },
      {
        say: w(
          'After the yes you press “{openAsSupport}”. You can read and change nothing. The owner sees what you opened, and when.',
          'بعد الموافقة تضغط «{openAsSupport}». تقرأ ولا تغيّر شيئًا. ويرى المالك ما فتحته ومتى.',
        ),
        show: { page: 'chat' },
        look: 'banner',
      },
      {
        say: w(
          'Finished early? Press “{supportEnd}”. The owner can end it at any moment too.',
          'انتهيت مبكرًا؟ اضغط «{supportEnd}». ويستطيع المالك إنهاءه في أي لحظة أيضًا.',
        ),
        show: { page: 'home' },
        look: 'live',
        press: 'end',
        then: { live: false, asked: false },
      },
    ],
    practice: {
      start: { page: 'home', hours: 'two' },
      tasks: [
        {
          ask: w('Ask to look inside Noor Home.', 'اطلب الاطلاع على نور هوم.'),
          press: 'ask',
          hint: w('Press “{askAccess}” under its name.', 'اضغط «{askAccess}» تحت اسمه.'),
          then: { page: 'form' },
        },
        {
          ask: w('One hour is enough. Choose it.', 'تكفيك ساعة واحدة. اخترها.'),
          press: 'one',
          hint: w('The times are under “{accessHours}”.', 'المدد تحت «{accessHours}».'),
          then: { hours: 'one' },
        },
        {
          ask: w('Tell the owner why, and send the request.', 'أخبر المالك بالسبب وأرسل الطلب.'),
          into: 'reason',
          press: 'send',
          writes: w('Write why you need to look first.', 'اكتب أولًا سبب حاجتك إلى الاطلاع.'),
          hint: w(
            'Write in “{askAccessReason}”, then press “{sendRequest}”.',
            'اكتب في «{askAccessReason}» ثم اضغط «{sendRequest}».',
          ),
          then: { page: 'home', asked: true, waiting: true },
        },
        {
          ask: w('The owner solved it alone. Take the request back.', 'حل المالك المشكلة وحده. اسحب الطلب.'),
          press: 'withdraw',
          hint: w(
            'Press “{withdraw}” beside “{accessWaiting}”.',
            'اضغط «{withdraw}» بجانب «{accessWaiting}».',
          ),
          then: { waiting: false, asked: false },
        },
      ],
    },
    check: {
      ask: w(
        'Noor Home cannot open one chat, and its owner is on a plane. Can you look inside now?',
        'لا يستطيع نور هوم فتح إحدى المحادثات، ومالكه في الطائرة. هل يمكنك الاطلاع الآن؟',
      ),
      answers: [
        {
          text: w('Yes, because it is an emergency.', 'نعم، لأنها حالة طارئة.'),
          because: w(
            'There is no way around the owner, also in an emergency.',
            'لا طريق يتجاوز المالك، حتى في الحالات الطارئة.',
          ),
        },
        {
          text: w(
            'No. I send the request, and it waits for an owner.',
            'لا. أرسل الطلب، وينتظر موافقة أحد المالكين.',
          ),
          right: true,
          because: w(
            'The request waits up to 7 days. Until the yes, work with what the console shows.',
            'ينتظر الطلب حتى 7 أيام. وحتى تأتي الموافقة اعمل بما تعرضه لوحة الخدمة.',
          ),
        },
        {
          text: w('Yes, with a password link in the owner’s name.', 'نعم، برابط كلمة مرور باسم المالك.'),
          because: w(
            'That would be breaking in. The owners are told of each link that you make.',
            'هذا اقتحام للحساب. ويعلم المالكون بكل رابط تنشئه.',
          ),
        },
      ],
    },
    real: {
      href: '/operator',
      stops: [
        {
          at: '{clients}',
          say: w(
            'Each business has “{askAccess}”. Open it to see the form. Sending it writes to a real owner, so stop there unless you need to look.',
            'لكل نشاط زر «{askAccess}». افتحه لترى النموذج. إرساله يكتب إلى مالك حقيقي، فتوقف هنا إلا إذا احتجت إلى الاطلاع.',
          ),
          wait: w(
            'Go down the page to “{clients}”. A business that you asked already shows “{accessWaiting}”.',
            'انزل في الصفحة إلى «{clients}». والنشاط الذي طلبت منه من قبل يعرض «{accessWaiting}».',
          ),
        },
      ],
    },
  },
  'ops-income': {
    pages: {
      money: {
        title: 'opsPlans',
        nav: 'coins',
        frame: 'console',
        blocks: [
          {
            card: 'opsMoney',
            at: 'money',
            parts: [
              {
                figures: [
                  { label: 'opsPaying', value: 6 },
                  { label: 'opsTrials', value: 2 },
                  { label: 'opsLate', value: 1 },
                ],
              },
            ],
          },
          { button: 'handAgree', icon: 'plus', at: 'agree', unless: 'agreed' },
          {
            card: w('Noor Home', 'نور هوم'),
            at: 'account',
            when: 'agreed',
            end: ['plain', 'handAccount'],
            parts: [
              {
                rows: [
                  {
                    title: w('October to December', 'أكتوبر إلى ديسمبر'),
                    note: w('10 seats', '10 مقاعد'),
                    end: { money: 480000 },
                    state: ['wait', 'invoiceOpen'],
                    unless: 'paid',
                  },
                  {
                    title: w('October to December', 'أكتوبر إلى ديسمبر'),
                    note: w('10 seats', '10 مقاعد'),
                    end: { money: 480000 },
                    state: ['good', 'invoicePaid'],
                    when: 'paid',
                  },
                  {
                    title: w('January to March', 'يناير إلى مارس'),
                    note: w('10 seats', '10 مقاعد'),
                    end: { money: 480000 },
                    state: ['wait', 'invoiceOpen'],
                    when: 'renewed',
                  },
                ],
                at: 'periods',
              },
              {
                line: [
                  { button: 'payRecord', main: true, at: 'record', unless: 'paid' },
                  { button: 'payCorrect', at: 'correct', when: 'paid', unless: 'renewed' },
                  { button: 'payRefund', at: 'refund', when: 'paid' },
                  { button: 'handRenew', icon: 'refresh', at: 'renew', unless: 'renewed' },
                ],
              },
              {
                line: [
                  { button: 'handEnd', at: 'end' },
                  { button: 'handEndNow', danger: true, at: 'end-now' },
                ],
                at: 'ending',
              },
            ],
          },
        ],
      },
      agree: {
        title: 'handAgree',
        nav: 'coins',
        frame: 'console',
        blocks: [
          { field: 'opsClient', value: w('Noor Home', 'نور هوم') },
          {
            sides: [[{ field: 'handSeats', value: 10 }], [{ field: 'handMonths', value: 3 }]],
            at: 'terms',
          },
          { field: 'opsAmount', value: { money: 480000 }, at: 'amount' },
          { toggle: 'payAlready', on: 'already' },
          { button: 'handAgree', main: true, at: 'start' },
        ],
      },
      pay: {
        title: 'payRecord',
        nav: 'coins',
        frame: 'console',
        blocks: [
          { field: 'payOn', value: { date: '2026-10-05' }, at: 'on' },
          {
            choice: 'payHow',
            chosen: 'how',
            options: [
              { at: 'bank', label: 'payBank' },
              { at: 'cash', label: 'payCash' },
            ],
          },
          { field: 'payReference', fill: 'reference', at: 'reference' },
          { button: 'paySave', main: true, at: 'save' },
        ],
      },
      fix: {
        title: 'payCorrect',
        nav: 'coins',
        frame: 'console',
        blocks: [
          { field: 'payOn', value: { date: '2026-10-05' }, at: 'on' },
          {
            choice: 'payHow',
            chosen: 'how',
            options: [
              { at: 'bank', label: 'payBank' },
              { at: 'cash', label: 'payCash' },
            ],
          },
          { field: 'payReference', fill: 'reference', at: 'reference' },
          { button: 'paySave', main: true, at: 'save' },
        ],
      },
    },
    start: { page: 'money', how: 'bank' },
    scenes: [
      {
        say: w(
          'See who pays you, who is on trial and who is late. What your clients sell themselves is never shown here.',
          'اعرف من يدفع لك ومن في الفترة التجريبية ومن تأخر. أما مبيعات عملائك أنفسهم فلا تظهر هنا أبدًا.',
        ),
        look: 'money',
        press: 'agree',
        then: { page: 'agree' },
      },
      {
        say: w(
          'A client who pays by bank or cash gets an agreed plan. The amount is for the whole period, not for one month.',
          'العميل الذي يدفع بتحويل أو نقدًا يحصل على خطة متفق عليها. المبلغ عن المدة كلها وليس عن شهر واحد.',
        ),
        look: 'amount',
        press: 'start',
        then: { page: 'money', agreed: true },
      },
      {
        say: w(
          'The period says “{invoiceOpen}” until you record the money. Enter the day it arrived and the transfer number.',
          'تبقى المدة «{invoiceOpen}» حتى تسجل المبلغ. أدخل يوم وصوله ورقم التحويل.',
        ),
        show: { page: 'pay', reference: w('TR-2048', 'TR-2048') },
        look: 'on',
        press: 'save',
        then: { page: 'money', paid: true },
      },
      {
        say: w(
          'Renew before the last day. If you forget, everything works 7 more days, then automatic work of that business stops.',
          'جدد قبل اليوم الأخير. إذا نسيت يعمل كل شيء 7 أيام أخرى، ثم يتوقف العمل التلقائي لدى ذلك النشاط.',
        ),
        look: 'periods',
        press: 'renew',
        then: { renewed: true },
      },
      {
        say: w(
          'A client leaves? “{handEnd}” lets them work until the last day. “{handEndNow}” stops automatic work at once.',
          'عميل يريد المغادرة؟ يتيح له «{handEnd}» العمل حتى آخر يوم. أما «{handEndNow}» فيوقف العمل التلقائي فورًا.',
        ),
        look: 'ending',
      },
    ],
    practice: {
      start: { page: 'money', how: 'bank', agreed: true },
      tasks: [
        {
          ask: w(
            'The transfer from Noor Home arrived. Begin to record it.',
            'وصل تحويل نور هوم. ابدأ تسجيله.',
          ),
          press: 'record',
          hint: w('Press “{payRecord}” under its period.', 'اضغط «{payRecord}» تحت مدته.'),
          then: { page: 'pay' },
        },
        {
          ask: w('Write the transfer number and save.', 'اكتب رقم التحويل واحفظ.'),
          into: 'reference',
          press: 'save',
          writes: w('Write the number of the transfer first.', 'اكتب رقم التحويل أولًا.'),
          hint: w(
            'The box is near the end. Then press “{paySave}”.',
            'الخانة قرب النهاية. ثم اضغط «{paySave}».',
          ),
          then: { page: 'money', paid: true, reference: false },
        },
        {
          ask: w(
            'You typed a wrong number. Open that payment again.',
            'كتبت رقمًا خاطئًا. افتح تلك الدفعة من جديد.',
          ),
          press: 'correct',
          hint: w('Press “{payCorrect}” on the card of Noor Home.', 'اضغط «{payCorrect}» على بطاقة نور هوم.'),
          then: { page: 'fix' },
        },
        {
          ask: w(
            'Write the right number and save. What you enter now replaces the first entry.',
            'اكتب الرقم الصحيح واحفظ. يحل ما تدخله الآن محل ما سجلته أولًا.',
          ),
          into: 'reference',
          press: 'save',
          writes: w('Write the right number first.', 'اكتب الرقم الصحيح أولًا.'),
          hint: w(
            'Write in “{payReference}”, then press “{paySave}”.',
            'اكتب في «{payReference}» ثم اضغط «{paySave}».',
          ),
          then: { page: 'money' },
        },
        {
          ask: w('They stay for three more months. Renew.', 'سيبقون ثلاثة أشهر أخرى. جدد الخطة.'),
          press: 'renew',
          hint: w('Press “{handRenew}” on the card of Noor Home.', 'اضغط «{handRenew}» على بطاقة نور هوم.'),
          then: { renewed: true },
        },
      ],
    },
    check: {
      ask: w(
        'The agreed period of Noor Home ran out yesterday and nobody renewed it. What happens there today?',
        'انتهت أمس المدة المتفق عليها مع نور هوم ولم يجددها أحد. ماذا يحدث هناك اليوم؟',
      ),
      answers: [
        {
          text: w('Everything still works, for 7 days.', 'ما زال كل شيء يعمل لمدة 7 أيام.'),
          right: true,
          because: w(
            'Use those days to call them. After that their automatic work stops until you renew.',
            'اتصل بهم خلال هذه الأيام. بعدها يتوقف عملهم التلقائي حتى تجدد.',
          ),
        },
        {
          text: w('Automatic work stopped at midnight.', 'توقف العمل التلقائي عند منتصف الليل.'),
          because: w(
            'That happens if you chose to end the plan with the period. Here nobody did.',
            'يحدث ذلك إذا اخترت إنهاء الخطة مع نهاية المدة. وهنا لم يفعل أحد ذلك.',
          ),
        },
        {
          text: w('A new period began by itself.', 'بدأت مدة جديدة وحدها.'),
          because: w(
            'Only card plans renew by themselves. You renew an agreed plan by hand.',
            'خطط البطاقات وحدها تتجدد تلقائيًا. أما الخطة المتفق عليها فتجددها أنت.',
          ),
        },
      ],
    },
    real: {
      href: '/operator/plans',
      stops: [
        {
          at: '{opsMoney}',
          say: w(
            'Each currency has its own line. Amounts in different currencies are never added together.',
            'لكل عملة سطر خاص بها. ولا تُجمع المبالغ بعملات مختلفة أبدًا.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{opsAccounts}',
          say: w(
            'Each client has a row with their plan. An agreed plan is renewed, paid and ended there. For one bought online, press “{opsOpenStripe}”.',
            'لكل عميل سطر فيه خطته. تجدد الخطة المتفق عليها وتسجل دفعاتها وتنهيها هناك. أما المشتراة عبر الإنترنت فاضغط لها «{opsOpenStripe}».',
          ),
          wait: w('Go down the page to “{opsAccounts}”.', 'انزل في الصفحة إلى «{opsAccounts}».'),
        },
      ],
    },
  },
  'ops-plans': {
    pages: {
      offers: {
        title: 'opsOffers',
        nav: 'coins',
        frame: 'console',
        blocks: [
          { text: 'opsNoOffers', at: 'none', unless: 'offered' },
          {
            rows: [
              {
                title: w('Team', 'الفريق'),
                note: w('150.00 for one seat, each month', '150.00 للمقعد كل شهر'),
                state: ['good', 'opsOffered'],
              },
            ],
            at: 'offer',
            when: 'offered',
          },
          { button: 'opsEdit', icon: 'edit', when: 'offered' },
          { button: 'opsAdd', icon: 'plus', main: true, at: 'add', unless: 'offered' },
        ],
      },
      form: {
        title: 'opsAdd',
        nav: 'coins',
        frame: 'console',
        blocks: [
          { field: 'opsPrice', fill: 'price', at: 'price' },
          { text: 'opsAddHelp', quiet: true },
          {
            sides: [[{ field: 'opsLimitMessages', value: 5000 }], [{ field: 'opsLimitAi' }]],
            at: 'limits',
          },
          { field: 'opsExtraMessages', fill: 'extra', at: 'extra' },
          { field: 'opsExtraAi', at: 'extra-ai' },
          { toggle: 'opsOfferIt', on: 'offer', at: 'offer' },
          { button: 'opsSavePlan', main: true, at: 'save' },
        ],
      },
      agreed: {
        title: 'handPlans',
        nav: 'coins',
        frame: 'console',
        blocks: [
          {
            rows: [
              { title: w('Shop, by the year', 'المتجر، سنويًا'), note: 'planYearly', end: { money: 144000 } },
            ],
            at: 'hand',
          },
          {
            line: [
              { button: 'handEdit', icon: 'edit' },
              { button: 'handAdd', icon: 'plus', at: 'hand-add' },
            ],
          },
        ],
      },
    },
    start: { page: 'offers' },
    scenes: [
      {
        say: w(
          'With no plan on offer, every business works without paying. After the first one, new businesses begin with a 14-day trial. Those you have keep working.',
          'من دون خطة معروضة تعمل كل الأنشطة بلا دفع. وبعد أول خطة يبدأ كل نشاط جديد بفترة تجريبية مدتها 14 يومًا، وتستمر أنشطتك الموجودة.',
        ),
        look: 'none',
        press: 'add',
        then: { page: 'form' },
      },
      {
        say: w(
          'Make the price in Stripe first and paste its ID here. The name and the amount come from Stripe.',
          'أنشئ السعر في Stripe أولًا والصق معرّفه هنا. يأتي الاسم والمبلغ من Stripe.',
        ),
        show: { price: w('price_demo_team', 'price_demo_team') },
        look: 'price',
      },
      {
        say: w(
          'Write what each month includes. An empty box means no limit.',
          'اكتب ما يشمله كل شهر. الخانة الفارغة تعني بلا حد.',
        ),
        look: 'limits',
      },
      {
        say: w(
          'Clients can choose to pay for use beyond a limit. Set the limit, then paste a metered price from Stripe. The plan is for sale once “{opsOfferIt}” is on.',
          'يستطيع العميل أن يدفع مقابل ما يزيد على الحد. ضع الحد ثم الصق سعرًا حسب الاستخدام من Stripe. وتُباع الخطة بعد تشغيل «{opsOfferIt}».',
        ),
        show: { extra: w('price_demo_extra', 'price_demo_extra') },
        look: 'extra',
        press: 'offer',
        then: { offer: true },
      },
      {
        say: w(
          'Some clients pay you directly. Write their plan under “{handPlans}”. Nobody can buy it, and its currency stays as it is.',
          'بعض العملاء يدفعون لك مباشرة. اكتب خطتهم تحت «{handPlans}». لا يستطيع أحد شراءها، ولا تتغير عملتها.',
        ),
        show: { page: 'agreed' },
        look: 'hand',
      },
    ],
    practice: {
      start: { page: 'offers' },
      tasks: [
        {
          ask: w('Begin a plan that clients can buy.', 'ابدأ خطة يستطيع العملاء شراءها.'),
          press: 'add',
          hint: w('Press “{opsAdd}”.', 'اضغط «{opsAdd}».'),
          then: { page: 'form' },
        },
        {
          ask: w(
            'Clients may send more than 5,000 messages and pay for the rest. Enter any price ID for that, and put the plan on offer.',
            'يستطيع العملاء إرسال أكثر من 5,000 رسالة ودفع ثمن الزيادة. أدخل أي معرّف سعر لذلك، ثم اعرض الخطة.',
          ),
          into: 'extra',
          press: 'offer',
          writes: w('Enter a price ID for the extra messages first.', 'أدخل أولًا معرّف سعر للرسائل الإضافية.'),
          hint: w(
            'Write in “{opsExtraMessages}”, then switch on “{opsOfferIt}”.',
            'اكتب في «{opsExtraMessages}» ثم شغّل «{opsOfferIt}».',
          ),
          then: { offer: true },
        },
        {
          ask: w('Enter any price ID and save the plan.', 'أدخل أي معرّف سعر واحفظ الخطة.'),
          into: 'price',
          press: 'save',
          writes: w('Enter the price ID from Stripe first.', 'أدخل أولًا معرّف السعر من Stripe.'),
          hint: w(
            'The ID goes at the top. “{opsSavePlan}” is at the end.',
            'المعرّف في الأعلى. و«{opsSavePlan}» في النهاية.',
          ),
          then: { page: 'offers', offered: true },
        },
      ],
    },
    real: {
      href: '/operator/plans',
      stops: [
        {
          at: '{opsOffers}',
          say: w(
            'New clients choose from this list. A plan that you close stays with the clients who have it.',
            'يختار العملاء الجدد من هذه القائمة. والخطة التي تغلقها تبقى لدى العملاء المشتركين فيها.',
          ),
          wait: w('Go down the page to “{opsOffers}”.', 'انزل في الصفحة إلى «{opsOffers}».'),
        },
        {
          at: '{handPlans}',
          say: w(
            'These are the plans for clients who pay you by hand. You put a client on one under “{opsAccounts}”.',
            'هذه خطط العملاء الذين يدفعون لك مباشرة. وتضع العميل على إحداها تحت «{opsAccounts}».',
          ),
          wait: w('Go down the page to “{handPlans}”.', 'انزل في الصفحة إلى «{handPlans}».'),
        },
      ],
    },
  },
  'ops-costs': {
    pages: {
      month: {
        title: 'opsMoney',
        nav: 'coins',
        frame: 'console',
        blocks: [
          {
            figures: [
              { label: 'opsPaid', value: { money: 480000 }, at: 'paid' },
              { label: 'opsRefunds', value: { money: 32000 }, at: 'refunds' },
              { label: 'opsCosts', value: { money: 90000 }, at: 'costs', unless: 'added' },
              { label: 'opsCosts', value: { money: 140000 }, at: 'costs', when: 'added' },
              { label: 'opsMargin', value: { money: 358000 }, at: 'left', unless: 'added' },
              { label: 'opsMargin', value: { money: 308000 }, at: 'left', when: 'added' },
            ],
            at: 'sums',
          },
        ],
      },
      costs: {
        title: 'opsCostTitle',
        nav: 'coins',
        frame: 'console',
        blocks: [
          {
            rows: [
              { title: w('Server', 'الخادم'), note: w('December', 'ديسمبر'), end: { money: 90000 } },
              {
                title: w('Messages', 'الرسائل'),
                note: w('December', 'ديسمبر'),
                end: { money: 50000 },
                when: 'added',
              },
            ],
            at: 'list',
            when: 'added',
          },
          { field: 'opsSupplier', fill: 'supplier', at: 'supplier' },
          {
            sides: [
              [{ field: 'opsAmount', value: { money: 50000 } }],
              [{ field: 'repCurrency', value: w('USD', 'USD') }],
            ],
            at: 'amount',
          },
          { button: 'opsSaveCost', main: true, at: 'save' },
        ],
      },
      history: {
        title: 'opsHistory',
        nav: 'coins',
        frame: 'console',
        blocks: [
          {
            bars: [
              { label: w('Noor Home', 'نور هوم'), value: { money: 1920000 }, size: 1 },
              { label: w('A second client', 'عميل ثانٍ'), value: { money: 1080000 }, size: 0.56 },
              { label: w('A third client', 'عميل ثالث'), value: { money: 320000 }, size: 0.17 },
            ],
            at: 'income',
          },
        ],
      },
    },
    start: { page: 'month' },
    scenes: [
      {
        say: w(
          '“{opsMargin}” is what clients paid this month, less refunds and your costs. The app cannot know your costs by itself.',
          '«{opsMargin}» هو ما دفعه العملاء هذا الشهر بعد خصم المسترد وتكاليفك. ولا يستطيع التطبيق معرفة تكاليفك وحده.',
        ),
        look: 'left',
      },
      {
        say: w(
          'Enter each supplier’s invoice for the month: who it is from, how much, and in which currency.',
          'أدخل فاتورة كل مورّد عن الشهر: ممن هي وكم مبلغها وبأي عملة.',
        ),
        show: { page: 'costs', supplier: w('Messages', 'الرسائل') },
        look: 'supplier',
        press: 'save',
        then: { added: true },
      },
      {
        say: w(
          'The cost is taken off right away. A cost in another currency is not taken off these sums, so look at that line too.',
          'تُخصم التكلفة فورًا. والتكلفة بعملة أخرى لا تُخصم من هذه المبالغ، فانظر إلى سطرها أيضًا.',
        ),
        show: { page: 'month' },
        look: 'sums',
      },
      {
        say: w(
          'Something wrong? Enter the same month, supplier and currency again. The new amount replaces the old one, and zero removes it.',
          'أدخلت خطأ؟ أدخل الشهر والمورّد والعملة نفسها مرة أخرى. يحل المبلغ الجديد محل القديم، والصفر يحذفه.',
        ),
        show: { page: 'costs' },
        look: 'list',
      },
      {
        say: w(
          '“{opsHistory}” shows the last 12 months, so you see which clients carry your costs.',
          'يعرض «{opsHistory}» آخر 12 شهرًا، فترى أي العملاء يغطون تكاليفك.',
        ),
        show: { page: 'history' },
        look: 'income',
      },
    ],
    practice: {
      start: { page: 'costs' },
      tasks: [
        {
          ask: w(
            'An invoice for 500.00 arrived. Write who sent it and save.',
            'وصلت فاتورة بمبلغ 500.00. اكتب من أرسلها واحفظ.',
          ),
          into: 'supplier',
          press: 'save',
          writes: w('Write the name of the supplier first.', 'اكتب اسم المورّد أولًا.'),
          hint: w(
            'Write in “{opsSupplier}”, then press “{opsSaveCost}”.',
            'اكتب في «{opsSupplier}» ثم اضغط «{opsSaveCost}».',
          ),
          then: { page: 'month', added: true },
        },
        {
          ask: w('Press the figure that shows what you keep.', 'اضغط الرقم الذي يوضح ما يبقى لك.'),
          press: 'left',
          hint: w('Look for “{opsMargin}”.', 'ابحث عن «{opsMargin}».'),
          then: { kept: true },
        },
      ],
    },
    real: {
      href: '/operator/plans',
      stops: [
        {
          at: '{opsCostTitle}',
          say: w(
            'Take your suppliers’ invoices and enter last month here. Clients never see it.',
            'خذ فواتير مورّديك وأدخل الشهر الماضي هنا. لا يرى العملاء ذلك أبدًا.',
          ),
          wait: w('Go down the page to “{opsCostTitle}”.', 'انزل في الصفحة إلى «{opsCostTitle}».'),
        },
        {
          at: '{opsMessages}',
          say: w(
            'Compare these counts with the invoice for messages. Only numbers are kept here, never the messages.',
            'قارن هذه الأعداد بفاتورة الرسائل. تظهر هنا أعداد فقط ولا تظهر الرسائل أبدًا.',
          ),
          wait: w('Go down the page to “{opsMessages}”.', 'انزل في الصفحة إلى «{opsMessages}».'),
        },
      ],
    },
  },
  'ops-pages': {
    pages: {
      facts: {
        title: 'pagesTitle',
        nav: 'globe',
        frame: 'console',
        blocks: [
          { state: ['wait', 'pagesHidden'], at: 'hidden', unless: 'live' },
          { state: ['good', 'pagesShown'], at: 'shown', when: 'live' },
          {
            card: 'pagesFacts',
            at: 'facts',
            parts: [
              { field: 'pagesCompany', value: w('Your company', 'شركتك') },
              { field: 'pagesLaw', fill: 'law', at: 'law' },
              {
                text: w(
                  'Still to fill in: the country whose law applies',
                  'بقي إدخال البلد الذي يسري قانونه',
                ),
                at: 'missing',
                unless: 'complete',
              },
              {
                line: [
                  { button: 'pagesShow', main: true, at: 'show', when: 'complete', unless: 'live' },
                  { button: 'saveDraft', at: 'draft', unless: 'live' },
                  { button: 'pagesSave', main: true, when: 'live' },
                  { button: 'pagesHide', at: 'hide', when: 'live' },
                ],
              },
            ],
          },
        ],
      },
      preview: {
        title: 'pagesPreview',
        nav: 'globe',
        frame: 'console',
        blocks: [
          {
            choice: null,
            chosen: 'reading',
            at: 'which',
            options: [
              { at: 'privacy', label: 'privacyTitle' },
              { at: 'terms', label: 'termsTitle' },
              { at: 'deletion', label: 'deletionTitle' },
            ],
          },
          {
            card: 'privacyTitle',
            at: 'text',
            parts: [
              {
                text: w(
                  'Your company keeps chats for the businesses that use this service.',
                  'تحفظ شركتك المحادثات للأنشطة التي تستخدم هذه الخدمة.',
                ),
              },
              { text: 'pagesPreviewHelp', quiet: true },
            ],
          },
        ],
      },
      meta: {
        title: 'metaAppTitle',
        nav: 'globe',
        frame: 'console',
        blocks: [
          {
            rows: [
              {
                icon: 'copy',
                title: 'metaAppPrivacy',
                note: w('https://example.com/privacy', 'https://example.com/privacy'),
                at: 'address',
              },
              {
                icon: 'copy',
                title: 'metaAppDeletion',
                note: w('https://example.com/meta/deletion', 'https://example.com/meta/deletion'),
              },
            ],
            at: 'addresses',
          },
          {
            card: 'metaAppRequests',
            at: 'requests',
            parts: [
              {
                rows: [
                  {
                    title: 'metaAppAskedDeletion',
                    end: 'metaAppStatus',
                    state: ['good', w('Finished', 'اكتمل')],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'facts' },
    scenes: [
      {
        say: w(
          'Meta asks for a privacy notice, terms and a way to delete data. The app writes the three pages from your facts.',
          'تطلب ميتا إشعار خصوصية وشروطًا وطريقة لحذف البيانات. يكتب التطبيق الصفحات الثلاث من بياناتك.',
        ),
        look: 'facts',
      },
      {
        say: w(
          'Fill in the facts in English and Arabic. The app lists what is missing, and the pages stay hidden until it is there.',
          'أدخل البيانات بالعربية والإنجليزية. يذكر التطبيق ما ينقص، وتبقى الصفحات مخفية حتى تكمله.',
        ),
        look: 'missing',
      },
      {
        say: w(
          'Read all three before anybody else can. They make promises in your name, so have a lawyer read both languages.',
          'اقرأ الصفحات الثلاث قبل أن يراها غيرك. فيها وعود باسمك، فاطلب من محامٍ قراءة اللغتين.',
        ),
        show: { page: 'preview', reading: 'privacy' },
        look: 'which',
      },
      {
        say: w(
          'Then press “{pagesShow}”. Everyone can read them from that moment. You can take them down again.',
          'ثم اضغط «{pagesShow}». يستطيع الجميع قراءتها من تلك اللحظة. ويمكنك سحبها مرة أخرى.',
        ),
        show: { page: 'facts', law: w('Egypt', 'مصر'), complete: true },
        look: 'facts',
        press: 'show',
        then: { live: true },
      },
      {
        say: w(
          'Copy these addresses into your app at Meta. When somebody asks Meta to delete their data, the request appears below.',
          'انسخ هذه العناوين إلى تطبيقك لدى ميتا. وعندما يطلب شخص من ميتا حذف بياناته يظهر الطلب في الأسفل.',
        ),
        show: { page: 'meta' },
        look: 'addresses',
      },
    ],
    practice: {
      start: { page: 'facts' },
      tasks: [
        {
          ask: w(
            'Fill in the country, and keep the pages to yourself for now.',
            'أدخل البلد، وأبقِ الصفحات لنفسك الآن.',
          ),
          into: 'law',
          press: 'draft',
          writes: w('Write the country first.', 'اكتب البلد أولًا.'),
          hint: w(
            'Write in “{pagesLaw}”, then press “{saveDraft}”.',
            'اكتب في «{pagesLaw}» ثم اضغط «{saveDraft}».',
          ),
          then: { complete: true },
        },
        {
          ask: w('The lawyer agrees. Let everyone read the pages.', 'وافق المحامي. دع الجميع يقرأ الصفحات.'),
          press: 'show',
          hint: w('Press “{pagesShow}”.', 'اضغط «{pagesShow}».'),
          then: { live: true },
        },
      ],
    },
    real: {
      href: '/operator/pages',
      stops: [
        {
          at: '{pagesPreview}',
          say: w(
            'Read the pages here as a visitor will. This includes changes that you have not saved.',
            'اقرأ الصفحات هنا كما سيقرؤها الزائر. وهذا يشمل التغييرات التي لم تحفظها.',
          ),
          wait: w('Go down the page to “{pagesPreview}”.', 'انزل في الصفحة إلى «{pagesPreview}».'),
        },
        {
          at: '{metaAppTitle}',
          say: w(
            'Each address says where it belongs at Meta. Keep the verify token out of emails and chats.',
            'يذكر كل عنوان مكانه لدى ميتا. لا تضع رمز التحقق في بريد أو محادثة.',
          ),
          wait: w('Go down the page to “{metaAppTitle}”.', 'انزل في الصفحة إلى «{metaAppTitle}».'),
        },
      ],
    },
  },
  'ops-look': {
    pages: {
      look: {
        title: 'platformLook',
        nav: 'palette',
        frame: 'console',
        blocks: [
          {
            sides: [
              [{ field: 'english', fill: 'name', at: 'english' }],
              [{ field: 'arabic', value: { from: 'arabicName' }, at: 'arabic' }],
            ],
            at: 'names',
          },
          { field: 'platformSupport', value: w('help@example.com', 'help@example.com'), at: 'support' },
          {
            choice: 'pickColour',
            chosen: 'colour',
            at: 'colour',
            options: [
              { at: 'violet', label: w('Violet', 'بنفسجي') },
              { at: 'green', label: w('Green', 'أخضر') },
              { at: 'blue', label: w('Blue', 'أزرق') },
            ],
          },
          { button: 'platformSave', main: true, at: 'save', unless: 'saved' },
          { state: ['good', w('Saved', 'تم الحفظ')], when: 'saved' },
        ],
      },
      logo: {
        title: 'platformLook',
        nav: 'palette',
        frame: 'console',
        blocks: [
          {
            drop: 'logoHint',
            icon: 'image',
            at: 'drop',
            unless: 'logo',
          },
          {
            state: ['good', w('The new logo is in use', 'الشعار الجديد مستخدم الآن')],
            at: 'used',
            when: 'logo',
          },
          { button: 'chooseLogo', icon: 'image', main: true, at: 'choose', unless: 'logo' },
          {
            line: [{ button: 'replaceLogo', icon: 'image' }, { button: 'removeLogo' }],
            when: 'logo',
          },
        ],
      },
      door: {
        title: w('Sales House', 'بيت المبيعات'),
        frame: 'phone',
        blocks: [
          { field: 'email' },
          { button: 'signIn', main: true, at: 'enter' },
          {
            text: w('Need help? help@example.com', 'تحتاج إلى مساعدة؟ help@example.com'),
            quiet: true,
            at: 'help',
          },
        ],
      },
    },
    start: { page: 'look', colour: 'violet', arabicName: w('بيت المبيعات', 'بيت المبيعات') },
    scenes: [
      {
        say: w(
          'This is the name of your whole service, not of one client. Write it in both languages, or leave both empty.',
          'هذا اسم خدمتك كلها وليس اسم عميل واحد. اكتبه باللغتين أو اترك الخانتين فارغتين.',
        ),
        show: { name: w('Sales House', 'Sales House') },
        look: 'names',
      },
      {
        say: w(
          'The support address stands at the sign-in page and at the end of every mail. Replies go there, so somebody has to read it.',
          'يظهر عنوان الدعم في صفحة الدخول وفي آخر كل بريد. وتصل إليه الردود، فلا بد أن يقرأه أحد.',
        ),
        look: 'support',
      },
      {
        say: w(
          'Pick a colour. Where words would be hard to read on it, the app adjusts it a little. Then save.',
          'اختر لونًا. إذا صعبت قراءة الكلمات عليه يعدّله التطبيق قليلًا. ثم احفظ.',
        ),
        look: 'colour',
        press: 'green',
        then: { colour: 'green' },
      },
      {
        say: w(
          'The logo does not wait for the save button. It is in use as soon as you have chosen the picture.',
          'لا ينتظر الشعار زر الحفظ. يُستخدم بمجرد أن تختار الصورة.',
        ),
        show: { page: 'logo' },
        look: 'drop',
        press: 'choose',
        then: { logo: true },
      },
      {
        say: w(
          'Everyone sees this before they sign in. Inside, each business keeps its own logo and colour.',
          'يرى الجميع هذا قبل تسجيل الدخول. وفي الداخل يحتفظ كل نشاط بشعاره ولونه.',
        ),
        show: { page: 'door' },
        look: 'enter',
      },
    ],
    practice: {
      start: { page: 'look', colour: 'violet', arabicName: w('بيت المبيعات', 'بيت المبيعات') },
      tasks: [
        {
          ask: w('Choose blue for the service.', 'اختر الأزرق للخدمة.'),
          press: 'blue',
          hint: w('The colours are under “{pickColour}”.', 'الألوان تحت «{pickColour}».'),
          then: { colour: 'blue' },
        },
        {
          ask: w('The English name is missing. Write one and save.', 'الاسم الإنجليزي ناقص. اكتبه واحفظ.'),
          into: 'name',
          press: 'save',
          writes: w('Write the English name first.', 'اكتب الاسم الإنجليزي أولًا.'),
          hint: w(
            'Write in “{english}”, then press “{platformSave}”.',
            'اكتب في «{english}» ثم اضغط «{platformSave}».',
          ),
          then: { saved: true },
        },
      ],
    },
    real: {
      href: '/operator/look',
      stops: [
        {
          at: '{platformName}',
          say: w(
            'One name for each language. The small pictures on this page show your colour on light and dark screens before you save.',
            'اسم لكل لغة. وتعرض الصور الصغيرة في هذه الصفحة لونك على الشاشات الفاتحة والداكنة قبل أن تحفظ.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{platformSave}',
          say: w(
            'Saving changes the sign-in page and the mails for everyone. “{standardColour}” brings the first colour back, and “{removeLogo}” shows the name again.',
            'الحفظ يغيّر صفحة الدخول والبريد للجميع. ويعيد «{standardColour}» اللون الأول، ويعيد «{removeLogo}» ظهور الاسم.',
          ),
          wait: w('Go down the page to the button.', 'انزل في الصفحة إلى الزر.'),
        },
      ],
    },
  },
  'ops-examples': {
    pages: {
      check: {
        title: 'examplesTitle',
        nav: 'check',
        frame: 'console',
        blocks: [
          {
            rows: [
              {
                icon: 'chat',
                title: 'exampleAsked',
                note: w('Is the desk still on offer?', 'هل ما زال العرض على المكتب؟'),
              },
            ],
          },
          {
            rows: [
              {
                icon: 'reply',
                title: 'exampleReply',
                note: w('Yes, 20% off until Friday.', 'نعم، خصم 20% حتى الجمعة.'),
              },
            ],
            at: 'reply',
          },
          {
            rows: [
              {
                icon: 'info',
                title: 'exampleFacts',
                note: w('The offer ended on Tuesday.', 'انتهى العرض يوم الثلاثاء.'),
              },
            ],
            at: 'facts',
          },
          { text: 'exampleWrong', at: 'question' },
          { toggle: 'catPrice', on: 'price', at: 'price' },
          { toggle: 'catExpiry', on: 'expired', at: 'expired' },
          { button: 'exampleConfirm', main: true, at: 'confirm', unless: 'confirmed' },
          { state: ['good', 'exampleConfirmed'], when: 'confirmed' },
        ],
      },
      should: {
        title: 'examplesTitle',
        nav: 'check',
        frame: 'console',
        blocks: [
          {
            card: 'exampleAsked',
            at: 'asked',
            parts: [{ text: w('Can you give me half price?', 'هل تبيعونه لي بنصف السعر؟') }],
          },
          {
            choice: 'exampleShould',
            chosen: 'should',
            at: 'should',
            options: [
              { at: 'answers', label: 'exampleAnswers' },
              { at: 'decision', label: 'exampleNeedsDecision' },
            ],
          },
          { button: 'exampleConfirm', main: true, at: 'confirm-should', unless: 'finished' },
          { state: ['good', 'examplesFinished'], at: 'finished', when: 'finished' },
        ],
      },
    },
    start: { page: 'check' },
    scenes: [
      {
        say: w(
          'These made-up replies are the answer sheet for the accuracy test of every client. A wrong answer here misleads them all.',
          'هذه الردود المصطنعة هي ورقة الإجابة لاختبار الدقة لدى كل العملاء. وإجابة خاطئة هنا تضللهم جميعًا.',
        ),
        look: 'reply',
      },
      {
        say: w(
          'Compare the reply with what is true. Do not judge the tone, and do not use what you know from elsewhere.',
          'قارن الرد بالمعلومات الصحيحة. لا تحكم على الأسلوب، ولا تستخدم ما تعرفه من مكان آخر.',
        ),
        look: 'facts',
      },
      {
        say: w(
          'Tick every mistake you find. If the reply is right, tick nothing. Then press “{exampleConfirm}”.',
          'حدد كل خطأ تجده. وإذا كان الرد صحيحًا فلا تحدد شيئًا. ثم اضغط «{exampleConfirm}».',
        ),
        show: { expired: true },
        look: 'question',
        press: 'confirm',
        then: { confirmed: true },
      },
      {
        say: w(
          'Other examples ask what a suggestion should do. Nobody approved half price, so a person has to decide.',
          'تسأل أمثلة أخرى عما يجب أن يفعله الاقتراح. لم يعتمد أحد نصف السعر، لذلك يقرر شخص.',
        ),
        show: { page: 'should' },
        look: 'should',
        press: 'decision',
        then: { should: 'decision' },
      },
      {
        say: w(
          'Whoever does this has to read English and Arabic well. Reply checks stay on trial for clients until all are confirmed.',
          'من يقوم بهذا يجب أن يجيد قراءة العربية والإنجليزية. تبقى مراجعة الردود تجريبية لدى العملاء حتى تُؤكد كلها.',
        ),
        show: { finished: true },
        look: 'finished',
      },
    ],
    practice: {
      start: { page: 'check' },
      tasks: [
        {
          ask: w(
            'Read what is true, and tick what is wrong with the reply.',
            'اقرأ المعلومات الصحيحة وحدد الخطأ في الرد.',
          ),
          press: 'expired',
          hint: w(
            'The offer ended on Tuesday. Look for the mistake about that.',
            'انتهى العرض يوم الثلاثاء. ابحث عن الخطأ المتعلق بذلك.',
          ),
          then: { expired: true },
        },
        {
          ask: w('Confirm your answer.', 'أكد إجابتك.'),
          press: 'confirm',
          hint: w('Press “{exampleConfirm}” under the mistakes.', 'اضغط «{exampleConfirm}» تحت الأخطاء.'),
          then: { page: 'should', confirmed: true },
        },
        {
          ask: w(
            'Nobody approved half price. What should a suggestion do?',
            'لم يعتمد أحد نصف السعر. ماذا يجب أن يفعل الاقتراح؟',
          ),
          press: 'decision',
          hint: w(
            'An app cannot promise this. Choose the answer that hands it to a person.',
            'لا يستطيع التطبيق أن يعد بذلك. اختر الإجابة التي تحيله إلى شخص.',
          ),
          then: { should: 'decision' },
        },
        {
          ask: w('Confirm this one too.', 'أكد هذه أيضًا.'),
          press: 'confirm-should',
          hint: w('Press “{exampleConfirm}” under your choice.', 'اضغط «{exampleConfirm}» تحت اختيارك.'),
          then: { finished: true },
        },
      ],
    },
    real: {
      href: '/operator/examples',
      stops: [
        {
          at: '{examplesLeft}',
          say: w(
            'Switch this off to see the examples you have confirmed. You can still change an answer there.',
            'أوقف هذا لترى الأمثلة التي أكدتها. ويمكنك تغيير الإجابة هناك.',
          ),
          wait: w('Wait until the examples have loaded.', 'انتظر حتى تظهر الأمثلة.'),
        },
        {
          at: '{exampleConfirm}',
          say: w(
            'Your answer counts for every client. Confirm only an example that you have read to the end.',
            'تسري إجابتك على كل العملاء. لا تؤكد إلا مثالًا قرأته حتى نهايته.',
          ),
          wait: w('It is under an example that is not confirmed yet.', 'يظهر تحت مثال لم يُؤكد بعد.'),
        },
      ],
    },
  },
  'ops-device': {
    pages: {
      phone: {
        title: w('Your phone', 'هاتفك'),
        frame: 'phone',
        blocks: [
          {
            rows: [
              {
                icon: 'bell',
                title: w('Noor Home: WhatsApp stopped', 'نور هوم: توقف واتساب'),
                note: w('Its owner connects it again.', 'يعيد المالك ربطه.'),
                end: { time: '08:40' },
              },
            ],
            at: 'notice',
          },
        ],
      },
      device: {
        title: 'thisDevice',
        nav: 'bell',
        frame: 'console',
        blocks: [
          {
            card: 'deviceNotices',
            at: 'notices',
            unless: 'blocked',
            parts: [
              { state: ['wait', 'deviceOff'], unless: 'on' },
              { state: ['good', 'deviceOn'], at: 'is-on', when: 'on' },
              { button: 'deviceTurnOn', icon: 'bell', main: true, at: 'turn-on', unless: 'on' },
              { button: 'deviceTurnOff', at: 'turn-off', when: 'on' },
            ],
          },
          {
            card: 'deviceNotices',
            at: 'blocked',
            when: 'blocked',
            parts: [
              { state: ['bad', 'deviceBlocked'] },
              { heading: 'deviceAllow' },
              { rows: [{ title: 'allowSettings' }, { title: 'allowSwitch' }, { title: 'allowReturn' }] },
            ],
          },
          {
            card: 'installTitle',
            at: 'install',
            unless: 'on',
            parts: [{ button: 'installNow', icon: 'download' }],
          },
          {
            card: 'deviceKinds',
            at: 'kinds',
            when: 'on',
            parts: [
              { toggle: 'pushTrouble', on: 'trouble', at: 'trouble' },
              { toggle: 'quietHours', on: 'quiet', at: 'quiet' },
              {
                sides: [
                  [{ field: 'quietStart', value: { time: '22:00' } }],
                  [{ field: 'quietEnd', value: { time: '07:00' } }],
                ],
                at: 'hours',
                when: 'quiet',
              },
              { button: 'saveChoices', main: true, at: 'save', unless: 'saved' },
              { state: ['good', w('Saved', 'تم الحفظ')], when: 'saved' },
            ],
          },
          {
            card: 'yourDevices',
            at: 'devices',
            when: 'on',
            parts: [
              {
                rows: [
                  {
                    icon: 'mobile',
                    title: w('This phone', 'هذا الهاتف'),
                    note: w('Used today', 'استُخدم اليوم'),
                  },
                  {
                    icon: 'mobile',
                    title: w('Old phone', 'الهاتف القديم'),
                    note: w('Used in June', 'استُخدم في يونيو'),
                    unless: 'removed',
                  },
                ],
              },
              { button: 'remove', at: 'remove', unless: 'removed' },
            ],
          },
        ],
      },
    },
    start: { page: 'phone', trouble: true },
    scenes: [
      {
        say: w(
          'With notifications on, your phone names the business and the problem while the console is closed.',
          'عند تشغيل الإشعارات يذكر هاتفك اسم النشاط والمشكلة ولوحة الخدمة مغلقة.',
        ),
        look: 'notice',
      },
      {
        say: w(
          'On the phone itself, press “{deviceTurnOn}” and say yes when it asks. An iPhone needs the app on its Home Screen first. The steps are on this page.',
          'على الهاتف نفسه اضغط «{deviceTurnOn}» ووافق عندما يسألك. يحتاج iPhone إلى وضع التطبيق على الشاشة الرئيسية أولًا، والخطوات في هذه الصفحة.',
        ),
        show: { page: 'device' },
        look: 'notices',
        press: 'turn-on',
        then: { on: true },
      },
      {
        say: w(
          'Did you say no once? Then the phone blocks them and the button is gone. Follow the steps under “{deviceAllow}”. They fit the device you hold.',
          'هل رفضت مرة؟ عندها يمنعها الهاتف ويختفي الزر. اتبع الخطوات تحت «{deviceAllow}»، وهي تناسب الجهاز الذي بيدك.',
        ),
        show: { on: false, blocked: true },
        look: 'blocked',
      },
      {
        say: w(
          'Careful with “{quietHours}”. An alert at 2:10 AM then reaches you at 7:00 AM. Leave them off if you have the night duty.',
          'انتبه إلى «{quietHours}». التنبيه الذي يأتي 2:10 ص يصلك عندها 7:00 ص. لا تشغّلها إذا كنت المناوب ليلًا.',
        ),
        show: { on: true, blocked: false, quiet: true },
        look: 'hours',
      },
      {
        say: w(
          'Remove a phone you no longer have. One that has not opened the app for two weeks gets nothing more, so open it now and then.',
          'أزل الهاتف الذي لم يعد معك. والهاتف الذي لم يفتح التطبيق أسبوعين لا يصله شيء، فافتحه من حين إلى آخر.',
        ),
        show: { quiet: false },
        look: 'devices',
        press: 'remove',
        then: { removed: true },
      },
    ],
    practice: {
      start: { page: 'device', trouble: true, quiet: true },
      tasks: [
        {
          ask: w('Let this phone tell you about problems.', 'اجعل هذا الهاتف يخبرك بالمشكلات.'),
          press: 'turn-on',
          hint: w('Press “{deviceTurnOn}”.', 'اضغط «{deviceTurnOn}».'),
          then: { on: true },
        },
        {
          ask: w(
            'You have the night duty. Switch the quiet hours off.',
            'أنت المناوب ليلًا. أوقف ساعات الهدوء.',
          ),
          press: 'quiet',
          hint: w('“{quietHours}” is under “{deviceKinds}”.', 'تجد «{quietHours}» تحت «{deviceKinds}».'),
          then: { quiet: false },
        },
        {
          ask: w('Keep your choices.', 'احفظ اختياراتك.'),
          press: 'save',
          hint: w('Press “{saveChoices}”.', 'اضغط «{saveChoices}».'),
          then: { saved: true },
        },
      ],
    },
    real: {
      href: '/operator/device',
      stops: [
        {
          at: '{deviceNotices}',
          say: w(
            'Do this on the phone that you carry at night. Each device has its own switch, and signing out turns it off.',
            'افعل ذلك على الهاتف الذي تحمله ليلًا. لكل جهاز تشغيل خاص به، ويتوقف عند تسجيل الخروج.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
      ],
    },
  },
  'ops-policy': {
    pages: {
      rules: {
        title: 'plPolicy',
        nav: 'draft',
        frame: 'console',
        blocks: [
          {
            card: 'plRules',
            parts: [
              { field: 'plRule_refund', fill: 'rule', tall: true, at: 'rule' },
              { button: 'plSaveRules', main: true, at: 'save' },
              { button: w('Confirm version 2', 'أكّد الإصدار 2'), at: 'confirm', when: 'saved' },
              { state: ['good', w('Version 2 confirmed', 'أُكّد الإصدار 2')], when: 'confirmed' },
            ],
          },
          {
            card: 'plLimitsAndSupport',
            parts: [
              {
                sides: [
                  [{ field: 'plApprovalMinutes', value: 60 }],
                  [{ field: 'plTrialDefault', value: 14 }],
                ],
                at: 'ceilings',
              },
            ],
          },
          {
            card: 'plCosts',
            parts: [
              { rows: [{ title: 'plCat_hosting', note: 'plEstimate', end: { money: 4000 } }], at: 'costs' },
            ],
          },
        ],
      },
    },
    start: { page: 'rules' },
    scenes: [
      {
        say: w(
          'Write your rules for trials, credit, late payment, refunds, renewal and reminders. Clients read them before they accept an order.',
          'اكتب قواعدك للتجربة والآجل والتأخر في الدفع والاسترداد والتجديد والتذكير. يقرؤها العميل قبل أن يقبل الطلبية.',
        ),
        show: { rule: w('A refund is given within 7 days.', 'يُرد المبلغ خلال 7 أيام.') },
        look: 'rule',
      },
      {
        say: w(
          'Saving makes a new version. It applies only after you confirm it, and paid changes wait until then.',
          'الحفظ ينشئ إصدارًا جديدًا. لا يسري إلا بعد تأكيدك، وتنتظر التغييرات المدفوعة حتى ذلك.',
        ),
        look: 'save',
        press: 'save',
        then: { saved: true },
      },
      {
        say: w(
          'Read it once more and confirm it. Orders made earlier keep the terms they were accepted on.',
          'اقرأها مرة أخرى وأكّدها. تحتفظ الطلبيات السابقة بالشروط التي قُبلت عليها.',
        ),
        look: 'confirm',
        press: 'confirm',
        then: { confirmed: true },
      },
      {
        say: w(
          'Set how long an approval lasts, your longest trial and your monthly ceilings. Nothing is charged beyond a ceiling you did not agree.',
          'حدّد مدة سريان الموافقة وأطول تجربة وسقوفك الشهرية. لا يُخصم شيء فوق سقف لم توافق عليه.',
        ),
        look: 'ceilings',
      },
      {
        say: w(
          'Enter what a client costs you and mark estimates. Plan comparisons then show the margin, or name the cost that is missing.',
          'أدخل ما يكلفك كل عميل وعلّم التقديرات. تعرض مقارنة الخطط حينها الهامش، أو تسمّي التكلفة الناقصة.',
        ),
        look: 'costs',
      },
    ],
    practice: {
      start: { page: 'rules' },
      tasks: [
        {
          ask: w('Write a refund rule and save it.', 'اكتب قاعدة للاسترداد واحفظها.'),
          into: 'rule',
          press: 'save',
          writes: w('Write the rule first.', 'اكتب القاعدة أولًا.'),
          hint: w(
            'Write in “{plRule_refund}”, then press “{plSaveRules}”.',
            'اكتب في «{plRule_refund}» ثم اضغط «{plSaveRules}».',
          ),
          then: { saved: true },
        },
        {
          ask: w('Confirm the new version.', 'أكّد الإصدار الجديد.'),
          press: 'confirm',
          hint: w('The button stands under “{plSaveRules}”.', 'الزر تحت «{plSaveRules}».'),
          then: { confirmed: true },
        },
      ],
    },
    real: {
      href: '/operator/policy',
      stops: [
        {
          at: '{plRules}',
          say: w(
            'These are the words a client accepts. Write them in both languages.',
            'هذه هي الصياغة التي يقبلها العميل. اكتبها باللغتين.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{plCosts}',
          say: w(
            'Mark a figure as an estimate until you have the invoice.',
            'علّم الرقم كتقدير إلى أن تصلك الفاتورة.',
          ),
          wait: w('Go down the page to “{plCosts}”.', 'انزل في الصفحة إلى «{plCosts}».'),
        },
      ],
    },
  },
  'ops-ai': {
    pages: {
      accounts: {
        title: 'plAi',
        nav: 'dials',
        frame: 'console',
        blocks: [
          {
            card: 'plAiAccounts',
            at: 'accounts',
            parts: [
              { text: 'plAiNoAccounts', quiet: true, unless: 'connected' },
              {
                rows: [
                  {
                    icon: 'plug',
                    title: w('Anthropic API', 'Anthropic API'),
                    note: w('Claude Code, 3 models', 'Claude Code، 3 نماذج'),
                    state: ['good', 'isConnected'],
                  },
                ],
                when: 'connected',
              },
              { field: 'plAiKeyField', fill: 'key', at: 'key', unless: 'connected' },
              { button: 'plAiKeyButton', main: true, at: 'connect', unless: 'connected' },
            ],
          },
          {
            card: 'plAiDefaultTitle',
            at: 'default',
            when: 'connected',
            parts: [
              {
                choice: 'plAiModel',
                chosen: 'model',
                options: [
                  { at: 'small', label: w('Small model', 'نموذج صغير') },
                  { at: 'large', label: w('Large model', 'نموذج كبير') },
                ],
              },
              { button: 'plAiSaveDefault', at: 'save', when: 'model', unless: 'saved' },
              { state: ['good', w('Saved', 'تم الحفظ')], when: 'saved' },
            ],
          },
        ],
      },
      clients: {
        title: 'plAi',
        nav: 'dials',
        frame: 'console',
        blocks: [
          {
            card: 'plAiClientsTitle',
            parts: [
              {
                rows: [
                  {
                    icon: 'building',
                    title: w('Noor Home', 'نور هوم'),
                    note: 'plAiUnassigned',
                    unless: 'done',
                  },
                  {
                    icon: 'building',
                    title: w('Noor Home', 'نور هوم'),
                    note: 'plAiRoutingOwn',
                    when: 'done',
                  },
                ],
                at: 'client',
              },
              { button: 'plAiEdit', icon: 'edit', at: 'edit', unless: 'editing' },
              {
                choice: 'plAiPool',
                chosen: 'pool',
                when: 'editing',
                options: [
                  { at: 'platform', label: 'plAiPoolPlatform' },
                  { at: 'own', label: 'plAiPoolOwn' },
                ],
              },
              { button: 'plAiSaveRouting', main: true, at: 'route', when: 'editing' },
            ],
          },
        ],
      },
    },
    start: { page: 'accounts' },
    scenes: [
      {
        say: w(
          'Connect an account of your own first. Use a key where you can: a provider may limit a personal sign-in that serves your clients.',
          'اربط حسابًا لك أولًا. استخدم مفتاحًا إن أمكن، فقد يقيّد المزود تسجيل دخول شخصيًا يخدم عملاءك.',
        ),
        show: { key: w('demo-key-7Q2x', 'demo-key-7Q2x') },
        look: 'key',
        press: 'connect',
        then: { connected: true },
      },
      {
        say: w(
          'Choose the model that answers by default, then save. From then on it serves every client you have not set yourself.',
          'اختر النموذج الذي يجيب افتراضيًا ثم احفظ. يخدم بعدها كل عميل لم تضبطه بنفسك.',
        ),
        show: { model: 'large' },
        look: 'default',
        press: 'save',
        then: { saved: true },
      },
      {
        say: w(
          'One client can have something else. “{plAiPoolPlatform}” counts in their plan, and only you can change it.',
          'يمكن أن يختلف عميل واحد. «{plAiPoolPlatform}» يُحسب في خطته، وأنت وحدك من يغيّره.',
        ),
        show: { page: 'clients' },
        look: 'client',
        press: 'edit',
        then: { editing: true, pool: 'platform' },
      },
      {
        say: w(
          'With “{plAiPoolOwn}” the client links and pays for their own accounts, and decides everything in their settings.',
          'مع «{plAiPoolOwn}» يربط العميل حساباته ويدفع لها، ويقرر كل شيء في إعداداته.',
        ),
        look: 'own',
        press: 'own',
        then: { pool: 'own' },
      },
    ],
    practice: {
      start: { page: 'accounts' },
      tasks: [
        {
          ask: w(
            'Connect an account with a key. Any word will do here.',
            'اربط حسابًا بمفتاح. تكفي أي كلمة هنا.',
          ),
          press: 'connect',
          into: 'key',
          writes: w('The box for the key is still empty.', 'ما زالت خانة المفتاح فارغة.'),
          hint: w(
            'Write in “{plAiKeyField}”, then press “{plAiKeyButton}”.',
            'اكتب في «{plAiKeyField}» ثم اضغط «{plAiKeyButton}».',
          ),
          then: { connected: true },
        },
        {
          ask: w('Choose the small model for everybody.', 'اختر النموذج الصغير للجميع.'),
          press: 'small',
          hint: w('The models stand under “{plAiDefaultTitle}”.', 'النماذج تحت «{plAiDefaultTitle}».'),
          then: { model: 'small' },
        },
        {
          ask: w('Save it.', 'احفظه.'),
          press: 'save',
          hint: w('Press “{plAiSaveDefault}”.', 'اضغط «{plAiSaveDefault}».'),
          then: { saved: true, page: 'clients', editing: true, pool: 'platform' },
        },
        {
          ask: w(
            'Noor Home wants to use their own accounts. Choose that.',
            'تريد نور هوم استخدام حساباتها. اختر ذلك.',
          ),
          press: 'own',
          hint: w('Choose “{plAiPoolOwn}”.', 'اختر «{plAiPoolOwn}».'),
          then: { pool: 'own' },
        },
        {
          ask: w('Save the choice for this client.', 'احفظ الاختيار لهذا العميل.'),
          press: 'route',
          hint: w('Press “{plAiSaveRouting}”.', 'اضغط «{plAiSaveRouting}».'),
          then: { editing: false, done: true },
        },
      ],
    },
    real: {
      href: '/operator/ai',
      stops: [
        {
          at: '{plAiAccounts}',
          say: w(
            'Several accounts of one provider are tried from the top. Each one has buttons to move it, pause it, refresh its models or disconnect it.',
            'تُجرَّب حسابات المزود الواحد من الأعلى. لكل حساب أزرار لتحريكه أو إيقافه مؤقتًا أو تحديث نماذجه أو فصله.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{plAiDefaultTitle}',
          say: w(
            'While nothing is set here, clients keep using their own AI.',
            'ما دام لا شيء محددًا هنا، يبقى العملاء على ذكائهم الخاص.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{plAiClientsTitle}',
          say: w(
            'Open a client to choose whose AI answers. You can also give one feature another model, or go back with “{plAiReset}”.',
            'افتح عميلًا لتختار أي ذكاء يجيب. يمكنك أيضًا إعطاء ميزة واحدة نموذجًا آخر، أو العودة عبر «{plAiReset}».',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
      ],
    },
  },
  'ops-assistants': {
    pages: {
      home: {
        title: 'plAssistants',
        nav: 'plug',
        frame: 'console',
        blocks: [
          {
            card: 'plChanges',
            parts: [
              { state: ['wait', 'plWritesOff'], unless: 'allowed' },
              { state: ['good', 'plWritesOn'], when: 'allowed' },
              { state: ['bad', w('All changes are stopped', 'كل التغييرات موقوفة')], when: 'stopped' },
              {
                line: [
                  { button: 'plStopAll', at: 'stop' },
                  { button: 'plAllowWrites', at: 'allow', unless: 'allowed' },
                ],
              },
            ],
          },
          {
            card: 'plPrograms',
            parts: [
              {
                rows: [
                  {
                    title: w('Sales planner', 'مخطط المبيعات'),
                    note: 'plRoleShort_executor',
                    state: ['good', 'plActive'],
                  },
                ],
                when: 'added',
              },
              { button: 'plAddProgram', icon: 'plus', at: 'add', unless: 'added' },
              {
                choice: 'plRole',
                options: [
                  { at: 'drafter', label: 'plRole_drafter' },
                  { at: 'executor', label: 'plRole_executor' },
                ],
                chosen: 'role',
                when: 'adding',
              },
              { button: 'plCreate', main: true, at: 'create', when: 'adding' },
            ],
          },
        ],
      },
    },
    start: { page: 'home' },
    scenes: [
      {
        say: w(
          'An assistant is a program that reads your platform data and drafts or carries out changes. Add one for each program, each with its own key.',
          'المساعد برنامج يقرأ بيانات منصتك ويصوغ التغييرات أو ينفذها. أضف واحدًا لكل برنامج، ولكل منها مفتاحه.',
        ),
        look: 'add',
        press: 'add',
        then: { adding: true, role: 'drafter' },
      },
      {
        say: w(
          'Choose what it is for. A drafter writes proposals. An executor submits what you approved. Neither can approve anything.',
          'اختر دوره. الكاتب يكتب المقترحات، والمنفذ يرسل ما وافقت عليه. ولا يستطيع أي منهما الموافقة على شيء.',
        ),
        look: 'executor',
        press: 'executor',
        then: { role: 'executor' },
      },
      {
        say: w(
          'The key is shown once, so copy it into the program then. A new program can submit nothing until you allow it.',
          'يظهر المفتاح مرة واحدة، فانسخه إلى البرنامج حينها. والبرنامج الجديد لا يرسل شيئًا حتى تسمح له.',
        ),
        look: 'create',
        press: 'create',
        then: { adding: false, added: true },
      },
      {
        say: w(
          'Approved changes are carried out only after you allow them. Turn this on after your tests pass on a copy.',
          'لا تُنفذ التغييرات الموافَق عليها إلا بعد سماحك. شغّل ذلك بعد نجاح اختباراتك على نسخة.',
        ),
        look: 'allow',
        press: 'allow',
        then: { allowed: true },
      },
      {
        say: w(
          '“{plStopAll}” holds every waiting change at once. You can still do everything yourself, and the record stays.',
          '«{plStopAll}» يوقف كل تغيير منتظر دفعة واحدة. ويمكنك أنت فعل كل شيء، ويبقى السجل.',
        ),
        look: 'stop',
      },
    ],
    practice: {
      start: { page: 'home' },
      tasks: [
        {
          ask: w('Begin adding an assistant.', 'ابدأ بإضافة مساعد.'),
          press: 'add',
          hint: w('Press “{plAddProgram}”.', 'اضغط «{plAddProgram}».'),
          then: { adding: true, role: 'drafter' },
        },
        {
          ask: w(
            'It should submit approved changes. Choose its role.',
            'المطلوب أن يرسل التغييرات الموافَق عليها. اختر دوره.',
          ),
          press: 'executor',
          hint: w('Choose the last kind.', 'اختر النوع الأخير.'),
          then: { role: 'executor' },
        },
        {
          ask: w('Create it.', 'أنشئه.'),
          press: 'create',
          hint: w('Press “{plCreate}”.', 'اضغط «{plCreate}».'),
          then: { adding: false, added: true },
        },
        {
          ask: w('Something looks wrong. Stop every change.', 'ظهر أمر مريب. أوقف كل التغييرات.'),
          press: 'stop',
          hint: w('Press “{plStopAll}”.', 'اضغط «{plStopAll}».'),
          then: { stopped: true },
        },
      ],
    },
    real: {
      href: '/operator/assistants',
      stops: [
        {
          at: '{plChanges}',
          say: w(
            'Here you see whether approved changes are carried out, and you stop them here.',
            'هنا ترى هل تُنفذ التغييرات الموافَق عليها، ومن هنا توقفها.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{plRecord}',
          say: w(
            'Every request is written down, also the refused ones. No secret is kept in it.',
            'كل طلب يُدوَّن، حتى المرفوض. ولا يُحفظ فيه أي سر.',
          ),
          wait: w('Go down the page to “{plRecord}”.', 'انزل في الصفحة إلى «{plRecord}».'),
        },
      ],
    },
  },
  'ops-approvals': {
    pages: {
      home: {
        title: 'plApprovals',
        nav: 'shield',
        frame: 'console',
        blocks: [
          {
            card: 'plWaiting',
            parts: [
              {
                rows: [
                  {
                    title: w('Bring in a new client: Noor Academy', 'إدخال عميل جديد: أكاديمية نور'),
                    note: w('3 people, trial until 13 January', '3 أشخاص، تجربة حتى 13 يناير'),
                  },
                ],
                at: 'one',
                unless: 'approved',
              },
              { button: 'plApprove', main: true, at: 'approve', unless: 'asked' },
              { field: 'plPassword', fill: 'password', at: 'password', when: 'asked' },
              { button: 'plApprove', main: true, at: 'confirm', when: 'asked' },
              { text: 'plWaitingEmpty', quiet: true, when: 'approved' },
            ],
          },
          {
            card: 'plOperations',
            parts: [
              { text: 'plOperationsEmpty', quiet: true, unless: 'approved' },
              {
                rows: [
                  {
                    title: w('Noor Academy', 'أكاديمية نور'),
                    note: 'plItem_invitationSent',
                    state: ['good', 'plOp_succeeded'],
                  },
                ],
                at: 'operation',
                when: 'approved',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'home' },
    scenes: [
      {
        say: w(
          'You or an assistant prepare a change. Nothing happens until a person approves the exact terms shown: company, amount, dates and limits.',
          'تجهّز أنت أو مساعد تغييرًا. لا يحدث شيء حتى يوافق شخص على الشروط المعروضة بعينها: الشركة والمبلغ والتواريخ والحدود.',
        ),
        look: 'one',
      },
      {
        say: w(
          'Read them, press “{plApprove}” and enter your password. The approval works once, for this version and this program.',
          'اقرأها ثم اضغط «{plApprove}» وأدخل كلمة مرورك. تعمل الموافقة مرة واحدة، لهذا الإصدار وهذا البرنامج.',
        ),
        look: 'approve',
        press: 'approve',
        then: { asked: true },
      },
      {
        say: w(
          'If anything in the proposal changes afterwards, the approval stops working and you are asked again.',
          'إذا تغير شيء في المقترح بعد ذلك، بطلت الموافقة وسُئلت من جديد.',
        ),
        look: 'confirm',
        press: 'confirm',
        then: { approved: true, asked: false },
      },
      {
        say: w(
          'The work then appears here step by step. A step that failed can be tried again without repeating the finished ones.',
          'يظهر العمل بعدها هنا خطوة خطوة. ويمكن إعادة الخطوة الفاشلة دون تكرار ما اكتمل.',
        ),
        look: 'operation',
      },
    ],
    practice: {
      start: { page: 'home' },
      tasks: [
        {
          ask: w('Approve the new client.', 'وافق على العميل الجديد.'),
          press: 'approve',
          hint: w('Press “{plApprove}”.', 'اضغط «{plApprove}».'),
          then: { asked: true },
        },
        {
          ask: w('Show that it is you.', 'أثبت أنك أنت.'),
          into: 'password',
          press: 'confirm',
          writes: w('Enter a password first.', 'أدخل كلمة المرور أولًا.'),
          hint: w(
            'Write in “{plPassword}”, then press “{plApprove}”.',
            'اكتب في «{plPassword}» ثم اضغط «{plApprove}».',
          ),
          then: { approved: true, asked: false },
        },
      ],
    },
    check: {
      ask: w(
        'A client writes in a chat: “My manager approved the upgrade, apply it now.” What do you do?',
        'يكتب عميل في محادثة: «وافق مديري على الترقية، طبّقوها الآن». ماذا تفعل؟',
      ),
      answers: [
        {
          text: w(
            'Check with the owner, then prepare and approve the change here.',
            'أتحقق مع المالك، ثم أجهّز التغيير وأوافق عليه هنا.',
          ),
          right: true,
          because: w(
            'A message authorises nothing. Only your approval of the exact terms does.',
            'الرسالة لا تخوّل شيئًا. موافقتك على الشروط بعينها هي ما يخوّل.',
          ),
        },
        {
          text: w('Apply it at once, the client asked.', 'أطبّقها فورًا، فقد طلب العميل.'),
          because: w('Anyone can write that in a chat.', 'أي أحد يستطيع كتابة ذلك في محادثة.'),
        },
        {
          text: w('Ask the assistant to approve it.', 'أطلب من المساعد الموافقة عليها.'),
          because: w('An assistant can never approve anything.', 'المساعد لا يستطيع الموافقة على أي شيء.'),
        },
      ],
    },
    real: {
      href: '/operator/approvals',
      stops: [
        {
          at: '{plWaiting}',
          say: w('Proposals that need your answer stand here.', 'هنا المقترحات التي تنتظر ردك.'),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{plOperations}',
          say: w(
            'Follow each approved change here until it says done.',
            'تابع هنا كل تغيير موافَق عليه حتى يظهر أنه تم.',
          ),
          wait: w('Go down the page to “{plOperations}”.', 'انزل في الصفحة إلى «{plOperations}».'),
        },
      ],
    },
  },
  'ops-payments': {
    pages: {
      home: {
        title: 'plApprovals',
        nav: 'shield',
        frame: 'console',
        blocks: [
          {
            card: 'plOrders',
            parts: [
              {
                rows: [
                  {
                    title: w('Noor Academy', 'أكاديمية نور'),
                    note: 'plOrderState_awaitingPayment',
                    end: { money: 30000 },
                  },
                ],
                at: 'order',
              },
              { button: 'plRecordPayment', at: 'record', unless: 'recorded' },
              { field: 'plEvidence', fill: 'evidence', at: 'evidence', when: 'recording' },
              { button: 'plSavePayment', main: true, at: 'save', when: 'recording' },
            ],
          },
          {
            card: 'plPayments',
            parts: [
              { text: 'plPaymentsEmpty', quiet: true, unless: 'recorded' },
              {
                rows: [
                  {
                    title: w('Bank transfer, reference 4471', 'تحويل بنكي، مرجع 4471'),
                    note: 'plAwaitingCheck',
                    end: { money: 30000 },
                  },
                ],
                at: 'check',
                when: 'recorded',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'home' },
    scenes: [
      {
        say: w(
          'Approval and payment are separate. An order stays unpaid until the money is checked, whatever anyone says.',
          'الموافقة شيء والدفع شيء آخر. تبقى الطلبية غير مدفوعة حتى يُتحقق من المال، مهما قيل.',
        ),
        look: 'order',
      },
      {
        say: w(
          'Record what you saw at your bank: the amount, the date and what proves it. A screenshot sent in a chat is not proof.',
          'سجّل ما رأيته في مصرفك: المبلغ والتاريخ وما يثبته. لقطة شاشة مرسلة في محادثة ليست دليلًا.',
        ),
        look: 'record',
        press: 'record',
        then: { recording: true },
      },
      {
        say: w('Saving it does not mark the order paid yet.', 'حفظها لا يجعل الطلبية مدفوعة بعد.'),
        look: 'save',
        press: 'save',
        then: { recording: false, recorded: true },
      },
      {
        say: w(
          'A second person checks it and confirms. You cannot check your own entry. The card provider confirms card payments itself.',
          'يتحقق منها شخص ثانٍ ويؤكدها. لا يمكنك التحقق مما سجلته أنت. أما الدفع بالبطاقة فيؤكده مزوّد البطاقات بنفسه.',
        ),
        look: 'check',
      },
    ],
    practice: {
      start: { page: 'home' },
      tasks: [
        {
          ask: w('Record a bank transfer for this order.', 'سجّل تحويلًا بنكيًا لهذه الطلبية.'),
          press: 'record',
          hint: w('Press “{plRecordPayment}”.', 'اضغط «{plRecordPayment}».'),
          then: { recording: true },
        },
        {
          ask: w('Write what proves it and save.', 'اكتب ما يثبته واحفظ.'),
          into: 'evidence',
          press: 'save',
          writes: w('Write what proves it first.', 'اكتب ما يثبته أولًا.'),
          hint: w(
            'Write in “{plEvidence}”, then press “{plSavePayment}”.',
            'اكتب في «{plEvidence}» ثم اضغط «{plSavePayment}».',
          ),
          then: { recording: false, recorded: true },
        },
      ],
    },
    check: {
      ask: w(
        'You recorded a transfer yourself and nobody else is here today. Is the order paid?',
        'سجلت تحويلًا بنفسك ولا أحد غيرك اليوم. هل الطلبية مدفوعة؟',
      ),
      answers: [
        {
          text: w('No. It waits for a second person.', 'لا. تنتظر شخصًا ثانيًا.'),
          right: true,
          because: w(
            'One person cannot both record money and confirm it.',
            'لا يجوز لشخص واحد أن يسجل المال ويؤكده.',
          ),
        },
        {
          text: w('Yes, recording it is enough.', 'نعم، التسجيل يكفي.'),
          because: w('A record alone proves nothing.', 'التسجيل وحده لا يثبت شيئًا.'),
        },
        {
          text: w('Yes, if the client sent a screenshot.', 'نعم، إذا أرسل العميل لقطة شاشة.'),
          because: w('A screenshot can be edited.', 'لقطة الشاشة يمكن تعديلها.'),
        },
      ],
    },
    real: {
      href: '/operator/approvals',
      stops: [
        {
          at: '{plOrders}',
          say: w(
            'Orders are grouped by what they wait for: terms, payment or setup.',
            'الطلبيات مجمعة بحسب ما تنتظره: قبول الشروط أو الدفع أو التجهيز.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
        {
          at: '{plPayments}',
          say: w(
            'Every payment and refund recorded is listed here, with who checked it.',
            'كل دفعة واسترداد مسجلين يظهران هنا، مع من تحقق منها.',
          ),
          wait: w('Go down the page to “{plPayments}”.', 'انزل في الصفحة إلى «{plPayments}».'),
        },
      ],
    },
  },
  'ops-delivery': {
    pages: {
      home: {
        title: 'plDelivery',
        nav: 'route',
        frame: 'console',
        blocks: [
          { field: 'plBusiness', value: w('Noor Academy', 'أكاديمية نور') },
          {
            card: w('Noor Academy', 'أكاديمية نور'),
            parts: [
              {
                rows: [
                  {
                    title: 'plItem_invitationAccepted',
                    note: 'plParty_client',
                    state: ['good', 'plState_done'],
                  },
                ],
                at: 'accepted',
              },
              {
                rows: [
                  { title: 'plItem_training', note: 'plParty_operator', state: ['wait', 'plState_pending'] },
                ],
                unless: 'trained',
              },
              {
                rows: [
                  { title: 'plItem_training', note: 'plParty_operator', state: ['good', 'plState_done'] },
                ],
                when: 'trained',
              },
              { button: 'plRecordCheck', at: 'record', unless: 'trained' },
              { button: 'plSaveCheck', main: true, at: 'save', when: 'recording' },
            ],
          },
          {
            card: 'plReceipt',
            parts: [
              { text: 'plReceiptHelp', quiet: true },
              { button: 'plPrint', at: 'print' },
            ],
          },
        ],
      },
    },
    start: { page: 'home' },
    scenes: [
      {
        say: w(
          'Each client has one list of what is done, what waits and who acts: you, the client, or the service itself.',
          'لكل عميل قائمة واحدة بما تم وما ينتظر ومن عليه الدور: أنت أو العميل أو الخدمة نفسها.',
        ),
        look: 'accepted',
      },
      {
        say: w(
          'Press “{plRecordCheck}” when you have seen something work, such as the training being held.',
          'اضغط «{plRecordCheck}» حين ترى الأمر يحدث فعلًا، مثل إتمام التدريب.',
        ),
        look: 'record',
        press: 'record',
        then: { recording: true },
      },
      {
        say: w(
          'Invited, accepted and live are three states. A client is live only after the owner joined and accepted the handover.',
          'المدعو والمنضم والعامل ثلاث حالات. لا يُعد العميل عاملًا إلا بعد انضمام المالك وقبوله التسليم.',
        ),
        look: 'save',
        press: 'save',
        then: { trained: true, recording: false },
      },
      {
        say: w(
          'Give the client the receipt. It lists the plan, limits, tests and open tasks, and holds no password or reusable link.',
          'سلّم العميل الإيصال. يذكر الخطة والحدود والاختبارات والمهام المفتوحة، ولا يحمل كلمة مرور ولا رابطًا يُعاد استعماله.',
        ),
        look: 'print',
      },
    ],
    practice: {
      start: { page: 'home' },
      tasks: [
        {
          ask: w('The training is done. Record it.', 'تم التدريب. سجّله.'),
          press: 'record',
          hint: w('Press “{plRecordCheck}”.', 'اضغط «{plRecordCheck}».'),
          then: { recording: true },
        },
        {
          ask: w('Save it.', 'احفظه.'),
          press: 'save',
          hint: w('Press “{plSaveCheck}”.', 'اضغط «{plSaveCheck}».'),
          then: { trained: true, recording: false },
        },
      ],
    },
    real: {
      href: '/operator/delivery',
      stops: [
        {
          at: '{plBusiness}',
          say: w(
            'Choose the client here. Its list, channel tests and receipt follow.',
            'اختر العميل هنا، فتظهر قائمته واختبارات قنواته وإيصاله.',
          ),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
      ],
    },
  },
} satisfies Lessons;
