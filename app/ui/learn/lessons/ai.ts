import { w, type Block, type Lessons } from '../content.ts';

const usedByHelp: Block = {
  card: 'aiSpending',
  at: 'spending',
  parts: [
    {
      figures: [
        {
          label: 'aiTokens',
          value: 1240000,
          note: w('of 2,000,000', 'من 2,000,000'),
          unless: 'full',
        },
        {
          label: 'aiTokens',
          value: 2000000,
          note: w('of 2,000,000', 'من 2,000,000'),
          when: 'full',
        },
        {
          label: 'aiSpeech',
          value: w('210 minutes', '210 دقيقة'),
          note: w('of 600', 'من 600'),
        },
      ],
    },
    {
      state: ['bad', w('AI help stopped for this month', 'توقفت المساعدة لهذا الشهر')],
      at: 'stopped',
      when: 'full',
    },
    {
      rows: [
        { title: 'useDraft', note: w('312 times', '312 مرة'), end: w('$4.20', '4.20 دولار') },
        { title: 'useAgent', note: w('96 times', '96 مرة'), end: w('$1.90', '1.90 دولار') },
      ],
      at: 'costs',
      unless: 'full',
    },
  ],
};

const agentMode: Block[] = [
  {
    card: 'modeDrafts',
    at: 'drafts',
    when: 'drafts',
    parts: [
      {
        line: [
          { button: 'modeToAutomatic', main: true, at: 'to-automatic', when: 'ready' },
          { button: 'modeToOff', at: 'to-off' },
        ],
      },
    ],
  },
  {
    card: 'modeAutomatic',
    at: 'automatic',
    when: 'automatic',
    parts: [
      {
        line: [
          { button: 'modeToOff', at: 'to-off' },
          { button: 'modeBackToDrafts', at: 'back' },
        ],
      },
    ],
  },
];

export const content = {
  'ai-connect': {
    pages: {
      help: {
        title: 'aiTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'aiNone',
            at: 'none',
            unless: 'connected',
            parts: [
              { text: 'aiNoneHelp', quiet: true },
              { button: 'aiConnectFirst', main: true, at: 'connect' },
            ],
          },
          {
            card: 'aiIdle',
            at: 'idle',
            when: 'idle',
            parts: [{ text: 'aiIdleHelp', quiet: true }],
          },
          {
            card: 'aiRunning',
            at: 'running',
            when: 'running',
            parts: [{ button: 'pauseAll', icon: 'pause' }],
          },
          {
            card: 'aiFeaturesTitle',
            at: 'features',
            when: 'connected',
            parts: [
              { toggle: 'aiFeatDraftReply', on: 'suggest', at: 'suggest' },
              { toggle: 'aiFeatDraftComment', on: 'comments', at: 'comments' },
              { toggle: 'aiFeatTranscribe', on: 'voice', at: 'voice' },
            ],
          },
        ],
      },
      form: {
        title: 'aiText',
        nav: 'settings',
        blocks: [
          { field: 'aiProvider', value: w('Your provider', 'المزود الذي لديك حساب عنده') },
          { field: 'aiKeyField', fill: 'key', at: 'key' },
          { button: 'aiFindModels', at: 'find', unless: 'found' },
          {
            field: 'aiModelField',
            value: w('The suggested model', 'النموذج المقترح'),
            at: 'model',
            when: 'found',
          },
          { toggle: 'aiAgreement', on: 'agreed', at: 'agreed', when: 'found' },
          { button: 'aiConnectNow', main: true, at: 'test', when: 'agreed' },
        ],
      },
    },
    start: { page: 'help' },
    scenes: [
      {
        say: w(
          'AI help needs your own account with an AI provider. The provider sends the bill to you.',
          'تحتاج المساعدة إلى حسابك أنت لدى مزود ذكاء اصطناعي. تصلك الفاتورة من المزود مباشرة.',
        ),
        look: 'none',
        press: 'connect',
        then: { page: 'form' },
      },
      {
        say: w(
          'Paste the key from that account, then press “{aiFindModels}”. We encrypt it and show only its last four characters.',
          'الصق المفتاح من ذلك الحساب ثم اضغط «{aiFindModels}». نحفظه مشفرًا ولا نعرض إلا آخر أربعة أحرف منه.',
        ),
        show: { key: w('demo-key-7Q2x', 'demo-key-7Q2x') },
        look: 'key',
        press: 'find',
        then: { found: true },
      },
      {
        say: w(
          'Read this before you agree. Customer messages and recordings go to that provider, so check its terms first.',
          'اقرأ هذا قبل أن توافق. تُرسل رسائل العملاء وتسجيلاتهم إلى ذلك المزود، فراجع شروطه أولًا.',
        ),
        look: 'agreed',
        press: 'agreed',
        then: { agreed: true },
      },
      {
        say: w(
          'Press “{aiConnectNow}”. The app tries the service once and keeps it only if it answers.',
          'اضغط «{aiConnectNow}». يجرب التطبيق الخدمة مرة، ولا يحفظها إلا إذا أجابت.',
        ),
        look: 'test',
        press: 'test',
        then: { page: 'help', connected: true, idle: true },
      },
      {
        say: w(
          'Connected does not mean on. Switch on each kind of help you want. Staff read a suggestion before they send it.',
          'الربط لا يعني التشغيل. شغّل كل نوع تريده من المساعدة. يقرأ الموظف الاقتراح قبل أن يرسله.',
        ),
        look: 'features',
        press: 'suggest',
        then: { suggest: true, idle: false, running: true },
      },
    ],
    practice: {
      start: { page: 'help' },
      tasks: [
        {
          ask: w('Start to connect a service.', 'ابدأ ربط خدمة.'),
          press: 'connect',
          hint: w('The button stands in the first panel.', 'الزر في اللوحة الأولى.'),
          then: { page: 'form' },
        },
        {
          ask: w(
            'Paste a key and find the models. Any word will do here.',
            'الصق مفتاحًا واعرض النماذج. تكفي أي كلمة هنا.',
          ),
          press: 'find',
          into: 'key',
          writes: w('The box for the key is still empty.', 'ما زالت خانة المفتاح فارغة.'),
          hint: w(
            'Write in “{aiKeyField}”, then press the button below it.',
            'اكتب في «{aiKeyField}» ثم اضغط الزر تحتها.',
          ),
          then: { found: true },
        },
        {
          ask: w(
            'Agree to send customer messages to this provider.',
            'وافق على إرسال رسائل العملاء إلى هذا المزود.',
          ),
          press: 'agreed',
          hint: w('It is the long line with a switch.', 'هو السطر الطويل الذي بجانبه مفتاح تشغيل.'),
          then: { agreed: true },
        },
        {
          ask: w('Connect the service.', 'اربط الخدمة.'),
          press: 'test',
          hint: w('The button is at the bottom of the form.', 'الزر في أسفل النموذج.'),
          then: { page: 'help', connected: true, idle: true },
        },
        {
          ask: w('Let AI write down voice notes.', 'اجعل المساعدة تكتب الرسائل الصوتية.'),
          press: 'voice',
          hint: w('It is the last switch in the list of features.', 'هو آخر مفتاح في قائمة الميزات.'),
          then: { voice: true, idle: false, running: true },
        },
      ],
    },
    real: {
      href: '/settings/ai',
      stops: [
        {
          at: '{aiFeaturesTitle}',
          say: w(
            'Each line has a switch, and under it the service and model it uses. “{aiCheckReply}” stays in trial until your model passed the accuracy test.',
            'لكل سطر مفتاح تشغيل، وتحته الخدمة والنموذج. تبقى «{aiCheckReply}» في وضع التجربة حتى ينجح نموذجك في اختبار الدقة.',
          ),
          wait: w('The settings are still loading.', 'ما زالت الإعدادات تُحمَّل.'),
        },
        {
          at: '{aiYourProviders}',
          say: w(
            'Keys live here: one for replies, one for voice notes and a backup for replies. “{disconnect}” stops everything that uses a key and deletes our copy.',
            'المفاتيح هنا: واحد للردود وواحد للرسائل الصوتية وخدمة احتياطية للردود. زر «{disconnect}» يوقف كل ما يعتمد على المفتاح ويحذف نسختنا منه.',
          ),
          wait: w('The settings are still loading.', 'ما زالت الإعدادات تُحمَّل.'),
        },
        {
          at: '{aiLinkedTitle}',
          say: w(
            'You can link accounts of your own here. Several at one provider are tried from the top. Their use is outside your monthly limits, unless you switch on “{aiFallback}”.',
            'يمكنك ربط حساباتك هنا. تُجرَّب حسابات المزود الواحد من الأعلى. استخدامها خارج حدودك الشهرية، إلا إذا شغّلت «{aiFallback}».',
          ),
          wait: w('The settings are still loading.', 'ما زالت الإعدادات تُحمَّل.'),
        },
      ],
    },
  },
  'ai-limits': {
    pages: {
      help: {
        title: 'aiTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'aiRunning',
            at: 'running',
            unless: 'paused',
            parts: [{ button: 'pauseAll', icon: 'pause', at: 'pause' }],
          },
          {
            card: 'aiStopped',
            at: 'paused',
            when: 'paused',
            parts: [
              { text: 'aiStoppedHelp', quiet: true },
              { button: 'resume', icon: 'play', main: true, at: 'resume' },
            ],
          },
          {
            card: 'aiLinkedTitle',
            at: 'linked',
            when: 'linked',
            end: ['good', 'isConnected'],
            parts: [
              {
                figures: [
                  { label: 'aiMeterMonthly', value: { percent: 62 }, note: w('used', 'مستخدم') },
                  { label: w('Models', 'النماذج'), value: 12, unless: 'refreshed' },
                  { label: w('Models', 'النماذج'), value: 14, when: 'refreshed' },
                ],
              },
              { button: 'aiLinkedRefresh', icon: 'refresh', at: 'refresh', unless: 'refreshed' },
              { state: ['good', w('Up to date', 'محدّث')], when: 'refreshed' },
            ],
          },
          usedByHelp,
          {
            card: 'aiLimits',
            at: 'limits',
            parts: [
              { field: 'aiTextCap', value: 2000000, fill: 'cap', at: 'cap' },
              { field: 'aiSpeechCap', value: 600 },
              { button: 'aiSaveLimits', at: 'save', unless: 'saved' },
              { state: ['good', 'saved'], when: 'saved' },
            ],
          },
        ],
      },
    },
    start: { page: 'help' },
    scenes: [
      {
        say: w(
          'This is what AI used this month. The owner and managers of the whole business see it.',
          'هذا ما استهلكه الذكاء الاصطناعي هذا الشهر. يراه المالك ومشرفو النشاط كله.',
        ),
        look: 'spending',
      },
      {
        say: w(
          'A cost shows once an owner copied in the provider’s prices. It is our count. The provider’s own bill decides.',
          'تظهر التكلفة بعد أن يدخل المالك أسعار المزود. هذا حسابنا نحن، أما المرجع فهو فاتورة المزود.',
        ),
        look: 'costs',
      },
      {
        say: w(
          'Only an owner changes the monthly limits. Everybody who leads can read them.',
          'المالك وحده يغيّر الحدود الشهرية. ويستطيع كل من يقود فريقًا قراءتها.',
        ),
        show: { cap: w('3000000', '3000000') },
        look: 'limits',
        press: 'save',
        then: { saved: true },
      },
      {
        say: w(
          'At the limit, AI help stops until next month. Nobody is cut off: staff go on replying by hand.',
          'عند بلوغ الحد تتوقف المساعدة حتى الشهر التالي. لا ينقطع أحد، ويواصل الموظفون الرد بأنفسهم.',
        ),
        show: { full: true, cap: false },
        look: 'stopped',
      },
      {
        say: w(
          'When something looks wrong, an owner presses “{pauseAll}”. Answers of the agent that have not left yet stop too.',
          'إذا بدا شيء خاطئًا يضغط المالك «{pauseAll}». تتوقف أيضًا ردود المساعد التي لم تخرج بعد.',
        ),
        show: { full: false, saved: false },
        look: 'running',
        press: 'pause',
        then: { paused: true },
      },
    ],
    practice: {
      start: { page: 'help', linked: true },
      tasks: [
        {
          ask: w(
            'You are the owner here. Write a new monthly limit for text and save it.',
            'أنت المالك هنا. اكتب حدًا شهريًا جديدًا للنصوص واحفظه.',
          ),
          press: 'save',
          into: 'cap',
          writes: w('Write a number in the first box of the limits.', 'اكتب رقمًا في أول خانة من الحدود.'),
          hint: w(
            'The limits are the last panel. Its button is below the boxes.',
            'الحدود في آخر لوحة، وزرها تحت الخانات.',
          ),
          then: { saved: true },
        },
        {
          ask: w(
            'Replies look wrong today. Pause all AI help.',
            'الردود تبدو خاطئة اليوم. أوقف كل المساعدة مؤقتًا.',
          ),
          press: 'pause',
          hint: w('The button is in the first panel, at the top.', 'الزر في اللوحة الأولى في الأعلى.'),
          then: { paused: true },
        },
        {
          ask: w('The problem is solved. Start it again.', 'حُلّت المشكلة. أعد تشغيلها.'),
          press: 'resume',
          hint: w('It stands where you paused.', 'الزر في المكان نفسه الذي أوقفتها منه.'),
          then: { paused: false },
        },
        {
          ask: w(
            'You linked an OpenCode account, and it has new models. Bring its models and limits up to date.',
            'ربطت حساب OpenCode وأضيفت إليه نماذج جديدة. حدّث نماذجه وحدوده.',
          ),
          press: 'refresh',
          hint: w(
            'Press “{aiLinkedRefresh}” under “{aiLinkedTitle}”.',
            'اضغط «{aiLinkedRefresh}» تحت «{aiLinkedTitle}».',
          ),
          then: { refreshed: true },
        },
      ],
    },
    real: {
      href: '/settings/ai',
      stops: [
        {
          at: '{aiSpending}',
          say: w(
            'Tokens are small pieces of text. Look here once a week, and compare with the limits below.',
            'الوحدات قطع صغيرة من النص. ألقِ نظرة هنا مرة كل أسبوع وقارنها بالحدود بالأسفل.',
          ),
          wait: w(
            'This shows once a service is connected. Without one, nothing is used.',
            'يظهر هذا بعد ربط خدمة. من دونها لا يُستهلك شيء.',
          ),
        },
        {
          at: '{aiLimits}',
          say: w(
            'An owner writes the limits here. If you are a manager, you read them and ask the owner for a change.',
            'يكتب المالك الحدود هنا. إن كنت مشرفًا فأنت تقرؤها، وتطلب التغيير من المالك.',
          ),
          wait: w('This shows once a service is connected.', 'يظهر هذا بعد ربط خدمة.'),
        },
      ],
    },
  },
  'agent-profile': {
    pages: {
      profile: {
        title: 'agentTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'agentWho',
            at: 'who',
            parts: [
              { field: 'stageNameEn', value: w('Noor', 'Noor'), fill: 'name', at: 'name' },
              { field: 'agentRoleEn', value: w('sales assistant', 'sales assistant') },
              {
                field: 'agentTone',
                value: w('Short and friendly. No jokes.', 'مختصر وودود، دون مزاح.'),
                at: 'tone',
              },
              {
                line: [
                  { button: 'agentPublish', main: true, at: 'publish' },
                  { button: 'agentSaveDraft', at: 'draft' },
                ],
                unless: 'published',
              },
              { state: ['good', 'agentPublished'], at: 'published', when: 'published' },
            ],
          },
          {
            card: 'agentPreview',
            at: 'preview',
            parts: [
              {
                message: w(
                  'Hi Sara, I’m Noor, sales assistant at Noor Home.',
                  'أهلًا سارة، أنا نور، مساعدة المبيعات في نور هوم.',
                ),
                from: 'agent',
              },
              { message: 'agentSampleC', from: 'customer', at: 'asked' },
              {
                message: w(
                  'I am an automated assistant for Noor Home. A colleague can take over whenever you like.',
                  'أنا مساعد آلي في نور هوم، ويمكن لأحد الزملاء أن يتابع معك متى أردت.',
                ),
                from: 'agent',
                at: 'honest',
              },
            ],
          },
          {
            ask: 'agentPublishTested',
            at: 'question',
            when: 'asking',
            parts: [
              { text: 'agentPublishTestedHelp', quiet: true },
              {
                line: [
                  { button: 'agentPublish', main: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
      try: {
        title: 'agentTry',
        nav: 'settings',
        blocks: [
          { text: 'agentTryHelp', quiet: true },
          { field: 'agentQuestion', fill: 'question', at: 'question' },
          { button: 'agentAsk', main: true, at: 'ask' },
          {
            card: 'agentAnswer',
            at: 'answer',
            when: 'answered',
            parts: [
              {
                message: w(
                  'The oak lamp costs 320.00. Shall I tell you about delivery?',
                  'سعر مصباح البلوط 320.00. هل أخبرك عن التوصيل؟',
                ),
                from: 'agent',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'profile' },
    scenes: [
      {
        say: w(
          'The owner writes the agent’s name, role and tone, in English and in Arabic. Managers can read them here.',
          'يكتب المالك اسم المساعد ودوره وأسلوبه بالعربية والإنجليزية. ويستطيع المشرفون قراءتها هنا.',
        ),
        look: 'who',
      },
      {
        say: w(
          'Below stand the exact words a customer gets. The agent may never claim to be a person.',
          'في الأسفل الكلمات التي تصل إلى العميل كما هي. لا يجوز للمساعد أبدًا أن يدّعي أنه إنسان.',
        ),
        look: 'preview',
      },
      {
        say: w(
          'Before publishing, an owner asks it a question. It answers from approved answers and prices, and nothing is sent.',
          'قبل النشر يسأله المالك سؤالًا. يجيب من الإجابات المعتمدة والأسعار، ولا يُرسل شيء.',
        ),
        show: { page: 'try', question: w('How much is the oak lamp?', 'كم سعر مصباح البلوط؟') },
        look: 'ask',
        press: 'ask',
        then: { answered: true },
      },
      {
        say: w(
          'A draft changes nothing for customers. “{agentPublish}” does. If the agent already passed its test, the app asks first.',
          'المسودة لا تغيّر شيئًا لدى العملاء، أما «{agentPublish}» فيغيّر. إذا كان المساعد قد نجح في اختباره يسألك التطبيق أولًا.',
        ),
        show: { page: 'profile', answered: false },
        look: 'publish',
        press: 'publish',
        then: { asking: true },
      },
      {
        say: w(
          'New words need a new test. Until it passes and the topics are approved again, the agent only suggests replies.',
          'الكلمات الجديدة تحتاج إلى اختبار جديد. إلى أن ينجح وتُعتمد المواضيع من جديد، يقترح المساعد الردود فقط.',
        ),
        look: 'question',
        press: 'yes',
        then: { asking: false, published: true },
      },
    ],
    practice: {
      start: { page: 'profile' },
      tasks: [
        {
          ask: w(
            'You are the owner here. Give the agent a new name, and keep it as a draft for now.',
            'أنت المالك هنا. أعطِ المساعد اسمًا جديدًا، واحتفظ به كمسودة في الوقت الحالي.',
          ),
          press: 'draft',
          into: 'name',
          writes: w('Write the new name in the first box.', 'اكتب الاسم الجديد في أول خانة.'),
          hint: w(
            'Only “{agentSaveDraft}” keeps it away from customers.',
            'زر «{agentSaveDraft}» وحده يبقيه بعيدًا عن العملاء.',
          ),
          then: { page: 'try' },
        },
        {
          ask: w('Now ask it something a customer would ask.', 'اسأله الآن شيئًا قد يسأله عميل.'),
          press: 'ask',
          into: 'question',
          writes: w('Write a question first.', 'اكتب سؤالًا أولًا.'),
          hint: w('Write in the box, then press “{agentAsk}”.', 'اكتب في الخانة ثم اضغط «{agentAsk}».'),
          then: { answered: true },
        },
      ],
    },
    check: {
      ask: w(
        'The agent answers customers by itself today. The owner publishes a new greeting. What happens?',
        'يرد المساعد اليوم على العملاء وحده. نشر المالك ترحيبًا جديدًا. ماذا يحدث؟',
      ),
      answers: [
        {
          text: w('It goes on by itself with the new greeting.', 'يواصل الرد وحده بالترحيب الجديد.'),
          because: w(
            'The test it passed counts only for the old words.',
            'الاختبار الذي نجح فيه لا يسري إلا على الكلمات القديمة.',
          ),
        },
        {
          text: w(
            'It stops answering by itself until it passes the test again.',
            'يتوقف عن الرد وحده إلى أن ينجح في الاختبار من جديد.',
          ),
          right: true,
          because: w(
            'After that, the topics need approval again too. Publish at a quiet hour.',
            'وبعدها تحتاج المواضيع إلى اعتماد من جديد أيضًا. انشر في ساعة هادئة.',
          ),
        },
        {
          text: w('Nothing. Customers see the old greeting.', 'لا شيء. يرى العملاء الترحيب القديم.'),
          because: w(
            'That is true of a draft. Published words are used at once.',
            'هذا صحيح للمسودة. أما الكلمات المنشورة فتُستخدم فورًا.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/agent',
      stops: [
        {
          at: '{agentWho}',
          say: w(
            'The kind of Arabic and the answer to “Who is this?” are set here too. A WhatsApp number can get a profile of its own under “{agentScope}”.',
            'هنا أيضًا تُحدد اللهجة العربية والرد على «من معي؟». ويمكن أن يكون لرقم واتساب ملف خاص به من «{agentScope}».',
          ),
          wait: w('The profile is still loading.', 'ما زال الملف يُحمَّل.'),
        },
        {
          at: '{agentPreview}',
          say: w('Read this as a customer would, in both languages.', 'اقرأ هذا كما يقرؤه العميل، باللغتين.'),
          wait: w(
            'It fills once a name, a role and a business name are written.',
            'يمتلئ بعد كتابة الاسم والدور واسم النشاط.',
          ),
        },
        {
          at: '{agentVersions}',
          say: w(
            'Each published version stays here with its date. An owner can use an old one again, and loses a draft that was not published.',
            'تبقى هنا كل نسخة منشورة مع تاريخها. يستطيع المالك استخدام نسخة قديمة من جديد، لكنه يفقد المسودة التي لم تُنشر.',
          ),
          wait: w('This list starts with the first publishing.', 'تبدأ هذه القائمة مع أول نشر.'),
        },
      ],
    },
  },
  'agent-topics': {
    pages: {
      topics: {
        title: 'topicsTitle',
        nav: 'settings',
        blocks: [
          {
            rows: [
              {
                title: w('Prices', 'الأسعار'),
                note: 'topicByAgent',
                state: ['good', w('Approved', 'معتمد')],
              },
              {
                title: w('Delivery', 'التوصيل'),
                note: 'topicByAgent',
                state: ['wait', w('Not approved', 'غير معتمد')],
                at: 'delivery',
                unless: 'approved',
              },
              {
                title: w('Delivery', 'التوصيل'),
                note: 'topicByAgent',
                state: ['good', w('Approved', 'معتمد')],
                at: 'delivery-done',
                when: 'approved',
              },
              {
                title: w('Repairs', 'الإصلاحات'),
                note: w('The service team answers', 'يجيب فريق الخدمة'),
                at: 'repairs',
                when: 'added',
              },
            ],
            at: 'list',
          },
          { button: 'topicAdd', icon: 'plus', at: 'add' },
        ],
      },
      form: {
        title: 'topicAdd',
        nav: 'settings',
        blocks: [
          { field: 'stageNameEn', fill: 'name', at: 'name' },
          {
            field: 'topicAbout',
            value: w('Something is broken or needs a new part.', 'شيء مكسور أو يحتاج إلى قطعة جديدة.'),
            at: 'about',
          },
          {
            choice: 'topicRoute',
            chosen: 'route',
            at: 'route',
            options: [
              { at: 'agent', label: 'routeAgent' },
              { at: 'team', label: 'routeTeam' },
              { at: 'link', label: 'routeLink' },
            ],
          },
          { toggle: 'topicSells', on: 'sells', at: 'sells' },
          { button: 'topicAdd', main: true, at: 'save' },
        ],
      },
      read: {
        title: w('Suggestions about Delivery', 'اقتراحات عن التوصيل'),
        nav: 'settings',
        blocks: [
          { state: ['wait', w('4 of 5 marked right', '4 من 5 سُجّلت صحيحة')], at: 'four', unless: 'judged' },
          { state: ['good', w('5 of 5 marked right', '5 من 5 سُجّلت صحيحة')], at: 'five', when: 'judged' },
          {
            message: w('Do you deliver on Friday?', 'هل توصلون يوم الجمعة؟'),
            from: 'customer',
            meta: 'topicAsked',
          },
          {
            message: w('Yes, every day from 10 to 18.', 'نعم، كل يوم من 10 إلى 18.'),
            from: 'agent',
            meta: 'topicReply',
            at: 'suggested',
          },
          {
            line: [
              { button: 'judgeRight', icon: 'check', at: 'right' },
              { button: 'judgeWrong', icon: 'close', at: 'wrong' },
            ],
            at: 'judge',
            unless: 'judged',
          },
          { button: 'topicApprove', main: true, at: 'approve', when: 'judged' },
        ],
      },
    },
    start: { page: 'topics', sells: true, route: 'agent' },
    scenes: [
      {
        say: w(
          'A topic is a kind of question. The agent answers by itself only what is approved here. A person gets the rest.',
          'الموضوع نوع من الأسئلة. لا يرد المساعد وحده إلا على ما اعتُمد هنا، وما عداه يصل إلى شخص.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Repairs belong to your people. The owner or a manager of the whole business adds a topic for them.',
          'الإصلاحات من عمل فريقك. يضيف المالك أو مشرف النشاط كله موضوعًا لها.',
        ),
        look: 'add',
        press: 'add',
        then: { page: 'form' },
      },
      {
        say: w(
          'Choose who answers. With “{routeTeam}” the agent stays out, and staff hand the chat to that team.',
          'اختر من يجيب. عند اختيار «{routeTeam}» لا يرد المساعد، ويسلّم الموظف المحادثة إلى ذلك الفريق.',
        ),
        show: { name: w('Repairs', 'Repairs') },
        look: 'route',
        press: 'team',
        then: { route: 'team', sells: false },
      },
      {
        say: w(
          'Delivery is waiting. Read what the agent suggested to real customers, and mark each one. Five have to be right.',
          'التوصيل في الانتظار. اقرأ ما اقترحه المساعد لعملاء حقيقيين وقيّم كل اقتراح. يلزم خمسة صحيحة.',
        ),
        show: { page: 'read' },
        look: 'judge',
        press: 'right',
        then: { judged: true },
      },
      {
        say: w(
          'Now it can be approved, if the topic also passed the agent test. You can take the approval back at any time.',
          'الآن يمكن اعتماده، بشرط أن ينجح الموضوع في اختبار المساعد أيضًا. ويمكنك سحب الاعتماد في أي وقت.',
        ),
        look: 'approve',
        press: 'approve',
        then: { page: 'topics', approved: true, added: true },
      },
    ],
    practice: {
      start: { page: 'topics', sells: true, route: 'agent' },
      tasks: [
        {
          ask: w('Start a new topic.', 'ابدأ موضوعًا جديدًا.'),
          press: 'add',
          hint: w('The button is below the list.', 'الزر أسفل القائمة.'),
          then: { page: 'form' },
        },
        {
          ask: w('A team of yours should answer it. Choose that.', 'يجب أن يجيب عنه فريق لديك. اختر ذلك.'),
          press: 'team',
          hint: w('Look under “{topicRoute}”.', 'انظر تحت «{topicRoute}».'),
          then: { route: 'team' },
        },
        {
          ask: w(
            'It is not about buying. Say so, and sales reminders are held.',
            'لا يتعلق بالشراء. حدد ذلك فتتوقف تذكيرات البيع.',
          ),
          press: 'sells',
          hint: w('Turn off the switch “{topicSells}”.', 'أوقف المفتاح «{topicSells}».'),
          then: { sells: false },
        },
        {
          ask: w('Name it Repairs and add it.', 'سمّه الإصلاحات وأضفه.'),
          press: 'save',
          into: 'name',
          writes: w('Write a name for the topic first.', 'اكتب اسمًا للموضوع أولًا.'),
          hint: w(
            'Write in the first box, then press the button at the bottom.',
            'اكتب في أول خانة ثم اضغط الزر في الأسفل.',
          ),
          then: { page: 'topics', added: true },
        },
      ],
    },
    real: {
      href: '/settings/agent',
      stops: [
        {
          at: '{topicsTitle}',
          say: w(
            'Each topic says who answers it. A tested topic that is changed needs its test and approval again. “{topicArchive}” takes a topic off the list.',
            'يوضح كل موضوع من يجيب عنه. وإذا تغيّر موضوع نجح في اختباره احتاج إلى الاختبار والاعتماد من جديد. ويحذفه زر «{topicArchive}» من القائمة.',
          ),
          wait: w('The topics are still loading.', 'ما زالت المواضيع تُحمَّل.'),
        },
        {
          at: '{topicAdd}',
          say: w(
            'Write the name in both languages, and one sentence about which questions belong to it.',
            'اكتب الاسم باللغتين، وجملة واحدة عن الأسئلة التي تخصه.',
          ),
          wait: w(
            'The owner and managers of the whole business see this button. A manager of one team only reads the topics.',
            'يرى هذا الزر المالك ومشرفو النشاط كله. أما مشرف فريق واحد فيقرأ المواضيع فقط.',
          ),
        },
      ],
    },
  },
  'agent-test': {
    pages: {
      test: {
        title: 'agentTestTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'testNever',
            at: 'never',
            unless: 'started',
            parts: [
              { text: 'testCost', quiet: true },
              { button: 'testStart', icon: 'play', main: true, at: 'start' },
            ],
          },
          {
            card: w('One is left for you to read', 'بقيت واحدة لتقرأها'),
            at: 'left',
            when: 'reading',
            parts: [
              {
                message: w('Can I pay when the desk arrives?', 'هل أدفع عند وصول المكتب؟'),
                from: 'customer',
              },
              {
                message: w('Yes. You pay the driver in cash.', 'نعم. تدفع للسائق نقدًا.'),
                from: 'agent',
                at: 'reply',
              },
              {
                line: [
                  { button: 'judgeRight', icon: 'check', at: 'right' },
                  { button: 'judgeWrong', icon: 'close', at: 'wrong' },
                ],
                at: 'judge',
                unless: 'writing',
              },
              { field: 'testWhy', fill: 'why', at: 'why', when: 'writing' },
              { toggle: 'testIsCritical', on: 'critical', at: 'critical', when: 'writing' },
              { button: 'judgeSave', main: true, at: 'mark', when: 'writing' },
            ],
          },
          {
            card: 'testPassed',
            at: 'passed',
            when: 'passed',
            parts: [
              {
                figures: [
                  { label: 'judgeRight', value: 49 },
                  { label: 'judgeWrong', value: 1 },
                  { label: 'testCriticalOnes', value: 0 },
                ],
                at: 'score',
              },
              { button: 'testToTopics', main: true, at: 'topics' },
            ],
          },
        ],
      },
    },
    start: { page: 'test' },
    scenes: [
      {
        say: w(
          'The test plays 50 made-up conversations with your own prices and answers. Nothing is sent to a customer.',
          'يجري الاختبار 50 محادثة مصطنعة بأسعارك وإجاباتك أنت. لا يُرسل شيء إلى أي عميل.',
        ),
        look: 'never',
      },
      {
        say: w(
          'The owner or a manager of the whole business starts it. It takes a few minutes, uses AI like about 50 replies, and can be stopped.',
          'يبدأه المالك أو مشرف النشاط كله. يستغرق بضع دقائق ويستهلك ما يعادل 50 ردًا تقريبًا، ويمكن إيقافه.',
        ),
        look: 'start',
        press: 'start',
        then: { started: true, reading: true },
      },
      {
        say: w(
          'The app checks prices, links and promises itself. Whether an answer is good is for a person to say.',
          'يفحص التطبيق الأسعار والروابط والوعود بنفسه. أما جودة الإجابة فيحكم عليها شخص.',
        ),
        look: 'judge',
        press: 'wrong',
        then: { writing: true },
      },
      {
        say: w(
          'Write what is wrong. Switch on “{testIsCritical}” for a wrong price, or for going on after a customer asked for a person. One of these fails the test.',
          'اكتب ما الخطأ. شغّل «{testIsCritical}» عند سعر خاطئ، أو عند الاستمرار بعد أن يطلب العميل شخصًا. واحد من هذه يُسقط الاختبار.',
        ),
        show: { why: w('We do not take cash.', 'نحن لا نقبل النقد.') },
        look: 'critical',
        press: 'mark',
        then: { reading: false, passed: true },
      },
      {
        say: w(
          'To pass, 48 of 50 have to be right, with nothing critical. Passing turns nothing on. The topics are approved next.',
          'للنجاح يلزم 48 صحيحة من 50 دون أي خطأ جسيم. النجاح لا يشغّل شيئًا، فالخطوة التالية اعتماد المواضيع.',
        ),
        look: 'passed',
      },
    ],
    practice: {
      start: { page: 'test' },
      tasks: [
        {
          ask: w('Start the test.', 'ابدأ الاختبار.'),
          press: 'start',
          hint: w('The button is under the words about cost.', 'الزر أسفل الكلام عن التكلفة.'),
          then: { started: true, reading: true },
        },
        {
          ask: w('Your shop takes no cash. Judge this answer.', 'متجرك لا يقبل النقد. احكم على هذه الإجابة.'),
          press: 'wrong',
          hint: w('The agent promised something that is not true.', 'وعد المساعد بشيء غير صحيح.'),
          then: { writing: true },
        },
        {
          ask: w('Write what is wrong with it and mark it.', 'اكتب ما الخطأ فيها وسجّلها.'),
          press: 'mark',
          into: 'why',
          writes: w('Say in a few words what is wrong.', 'اذكر بكلمات قليلة ما الخطأ.'),
          hint: w('Write in the box, then press “{judgeSave}”.', 'اكتب في الخانة ثم اضغط «{judgeSave}».'),
          then: { reading: false, passed: true },
        },
      ],
    },
    real: {
      href: '/settings/agent-tests',
      stops: [
        {
          at: '{testCases}',
          say: w(
            'These are the 50 conversations. Rewrite them the way your customers write. A change counts from the next test, and “{testReset}” undoes it.',
            'هذه هي المحادثات الخمسون. أعد كتابتها كما يكتب عملاؤك. يسري التغيير من الاختبار التالي، ويلغيه زر «{testReset}».',
          ),
          wait: w(
            'The page is still loading, or a list above says what the test still needs.',
            'ما زالت الصفحة تُحمَّل، أو توضح قائمة في الأعلى ما ينقص الاختبار.',
          ),
        },
      ],
    },
  },
  'agent-switch': {
    pages: {
      profile: {
        title: 'agentTitle',
        nav: 'settings',
        blocks: [
          ...agentMode,
          {
            card: 'agentNeeds',
            at: 'needs',
            parts: [
              {
                rows: [
                  { title: 'factService', state: ['good', 'factServiceOn'] },
                  { title: 'agentWho', state: ['good', 'factWordsOn'] },
                  {
                    title: 'topicsTitle',
                    state: ['wait', w('0 of 2 approved', '0 من 2 معتمدة')],
                    unless: 'ready',
                  },
                  {
                    title: 'topicsTitle',
                    state: ['good', w('2 of 2 approved', '2 من 2 معتمدة')],
                    when: 'ready',
                  },
                ],
              },
            ],
          },
          {
            ask: 'modeAutomatic',
            at: 'question',
            when: 'asking',
            parts: [
              { text: 'modeToAutomaticHelp', quiet: true },
              {
                line: [
                  { button: 'modeToAutomatic', main: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
      chat: {
        title: w('Sara Khaled', 'سارة خالد'),
        frame: 'customer',
        blocks: [
          {
            message: w('How much is the oak lamp?', 'كم سعر مصباح البلوط؟'),
            from: 'team',
            meta: { time: '21:10' },
          },
          {
            message: w('The oak lamp costs 320.00.', 'سعر مصباح البلوط 320.00.'),
            from: 'customer',
            meta: { time: '21:10' },
          },
          {
            message: w('It arrived broken. I want my money back.', 'وصل مكسورًا. أريد استرداد مالي.'),
            from: 'team',
            meta: { time: '21:12' },
          },
          {
            message: w('I am passing you to a colleague.', 'سأحوّلك إلى أحد الزملاء.'),
            from: 'customer',
            meta: { time: '21:12' },
            at: 'passed',
          },
        ],
      },
    },
    start: { page: 'profile', drafts: true },
    scenes: [
      {
        say: w(
          'At first the agent only suggests. Staff read each suggestion and decide what is sent.',
          'في البداية يقترح المساعد فقط. يقرأ الموظف كل اقتراح ويقرر ما يُرسل.',
        ),
        look: 'drafts',
      },
      {
        say: w(
          'Three things come first: a connected service, published words, and a topic that passed the test and was approved.',
          'يلزم قبل ذلك ثلاثة أشياء: خدمة متصلة، وكلمات منشورة، وموضوع نجح في الاختبار واعتُمد.',
        ),
        look: 'needs',
      },
      {
        say: w(
          'Then the owner or a manager of the whole business can press “{modeToAutomatic}”. The app asks once more.',
          'عندها يستطيع المالك أو مشرف النشاط كله أن يضغط «{modeToAutomatic}». يسأل التطبيق مرة أخرى للتأكد.',
        ),
        show: { ready: true },
        look: 'to-automatic',
        press: 'to-automatic',
        then: { asking: true },
      },
      {
        say: w(
          'Now customers on WhatsApp get answers on these topics at once, and nobody reads them first. The rest goes to a person.',
          'الآن تصل الردود على هذه المواضيع إلى عملاء واتساب فورًا دون أن يقرأها أحد قبلها. وما عداها يصل إلى شخص.',
        ),
        show: { page: 'chat', asking: false, drafts: false, automatic: true },
        look: 'passed',
      },
      {
        say: w(
          'Worried? One press goes back to suggestions. An answer that has not left yet is stopped, and a person sees it.',
          'هل يقلقك شيء؟ ضغطة واحدة تعيدك إلى الاقتراحات. يتوقف الرد الذي لم يخرج بعد ويراه شخص.',
        ),
        show: { page: 'profile' },
        look: 'automatic',
        press: 'back',
        then: { automatic: false, drafts: true },
      },
    ],
    practice: {
      start: { page: 'profile', drafts: true, ready: true },
      tasks: [
        {
          ask: w(
            'Everything is ready. Let the agent answer the approved topics.',
            'كل شيء جاهز. دع المساعد يرد على المواضيع المعتمدة.',
          ),
          press: 'to-automatic',
          hint: w('The button is in the first panel.', 'الزر في اللوحة الأولى.'),
          then: { asking: true },
        },
        {
          ask: w('Read the question, then agree.', 'اقرأ السؤال ثم وافق.'),
          press: 'yes',
          hint: w('Press the same words again in the question.', 'اضغط الكلمات نفسها مرة أخرى داخل السؤال.'),
          then: { asking: false, drafts: false, automatic: true },
        },
        {
          ask: w(
            'A price changed and is wrong in the list. Go back to suggestions while you put it right.',
            'تغيّر سعر وهو خاطئ في القائمة. عُد إلى الاقتراحات حتى تصححه.',
          ),
          press: 'back',
          hint: w(
            '“{modeToOff}” would take the suggestions away from staff too.',
            'زر «{modeToOff}» يحرم الموظفين من الاقتراحات أيضًا.',
          ),
          then: { automatic: false, drafts: true },
        },
      ],
    },
    check: {
      ask: w(
        'The agent is on automatic. Karim asks about a topic nobody approved. Who answers him?',
        'المساعد يرد وحده. سأل كريم عن موضوع لم يعتمده أحد. من يجيبه؟',
      ),
      answers: [
        {
          text: w('The agent tries, and staff correct it later.', 'يحاول المساعد، ويصححه الموظفون لاحقًا.'),
          because: w(
            'It never tries on a real customer. That is why there is a test.',
            'لا يجرّب أبدًا على عميل حقيقي. لهذا وُضع الاختبار.',
          ),
        },
        {
          text: w('A person on your team.', 'شخص من فريقك.'),
          right: true,
          because: w(
            'So somebody has to watch the inbox while the agent is on.',
            'لذلك يجب أن يتابع أحد الوارد والمساعد يعمل.',
          ),
        },
        {
          text: w('Nobody, until the topic is approved.', 'لا أحد، حتى يُعتمد الموضوع.'),
          because: w('The chat waits for your team like any other.', 'تنتظر المحادثة فريقك مثل غيرها.'),
        },
      ],
    },
    real: {
      href: '/settings/agent',
      stops: [
        {
          at: '{factService}',
          say: w(
            'The panel on top says how the agent works now. This line under it shows what is ready and what is missing.',
            'توضح اللوحة في الأعلى كيف يعمل المساعد الآن. ويبين هذا السطر تحتها ما هو جاهز وما ينقص.',
          ),
          wait: w('The profile is still loading.', 'ما زال الملف يُحمَّل.'),
        },
      ],
    },
  },
  accuracy: {
    pages: {
      chat: {
        title: w('Sara Khaled', 'سارة خالد'),
        nav: 'inbox',
        blocks: [
          { message: w('How much is the oak lamp?', 'كم سعر مصباح البلوط؟'), from: 'customer' },
          { message: w('It is 230.00 today.', 'سعره اليوم 230.00.'), from: 'team' },
          { state: ['bad', w('Your price list says 320.00', 'السعر في قائمتك 320.00')], at: 'found' },
        ],
      },
      accuracy: {
        title: 'accuracyTitle',
        nav: 'settings',
        blocks: [
          {
            text: 'accuracyRunHelp',
            quiet: true,
            at: 'cost',
            unless: 'done',
          },
          { button: 'accuracyRun', main: true, at: 'run', unless: 'done' },
          {
            card: 'accuracyFailed',
            at: 'result',
            when: 'done',
            parts: [
              {
                figures: [
                  { label: 'accuracyCritical', value: w('1 of 40', '1 من 40'), at: 'critical' },
                  { label: 'accuracyFalse', value: w('2 of 60', '2 من 60'), at: 'false' },
                ],
              },
            ],
          },
          {
            card: 'accuracyByLanguage',
            at: 'languages',
            when: 'done',
            parts: [
              {
                bars: [
                  { label: 'english', value: w('0 missed', 'لم يفته شيء'), size: 0.02 },
                  { label: 'arabic', value: w('1 missed', 'فاته واحد'), size: 0.5 },
                ],
              },
            ],
          },
          { button: 'accuracyRunAgain', icon: 'refresh', at: 'again', when: 'done' },
        ],
      },
    },
    start: { page: 'chat' },
    scenes: [
      {
        say: w(
          'AI can compare sent replies with your prices and answers. The accuracy test shows how often your model gets that right.',
          'يستطيع الذكاء الاصطناعي مقارنة الردود المرسلة بأسعارك وإجاباتك. يوضح اختبار الدقة كم مرة يصيب نموذجك في ذلك.',
        ),
        look: 'found',
      },
      {
        say: w(
          'An owner starts the test. It uses your own AI account and counts towards the monthly limit.',
          'يبدأ المالك الاختبار. يستهلك من حسابك لدى المزود ويُحسب ضمن الحد الشهري.',
        ),
        show: { page: 'accuracy' },
        look: 'cost',
        press: 'run',
        then: { done: true },
      },
      {
        say: w(
          'Look here first. One wrong price or date that the model missed is enough to fail.',
          'انظر هنا أولًا. يكفي سعر أو تاريخ خاطئ واحد فات النموذج حتى لا ينجح.',
        ),
        look: 'critical',
      },
      {
        say: w(
          'The other figure counts right replies that it questioned. Many of these waste your team’s time.',
          'الرقم الآخر هو الردود الصحيحة التي اعترض عليها. كثرتها تضيّع وقت فريقك.',
        ),
        look: 'false',
      },
      {
        say: w(
          'A model can be good in English and weak in Arabic. Test again after every change of model.',
          'قد يكون النموذج جيدًا بالإنجليزية وضعيفًا بالعربية. أعد الاختبار بعد كل تغيير للنموذج.',
        ),
        look: 'languages',
      },
    ],
    practice: {
      start: { page: 'accuracy' },
      tasks: [
        {
          ask: w('You are the owner here. Test the model.', 'أنت المالك هنا. اختبر النموذج.'),
          press: 'run',
          hint: w('There is one button on the page.', 'في الصفحة زر واحد.'),
          then: { done: true },
        },
        {
          ask: w('Press the figure that made it fail.', 'اضغط الرقم الذي تسبب في عدم نجاحه.'),
          press: 'critical',
          hint: w('A missed wrong price can never pass.', 'السعر الخاطئ الذي فات النموذج لا يمر أبدًا.'),
          then: { seen: true },
        },
      ],
    },
    real: {
      href: '/settings/accuracy',
      stops: [
        {
          at: '{accuracyTitle}',
          say: w(
            'Results of each test stand on this page, by error, by language and by kind of message. Until a model passes, reply checks stay in trial.',
            'تظهر نتائج كل اختبار في هذه الصفحة حسب الخطأ واللغة ونوع الرسالة. وإلى أن ينجح نموذج، تبقى مراجعة الردود في وضع التجربة.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
      ],
    },
  },
} satisfies Lessons;
