import { w, type Block, type Lessons, type Row, type Words } from '../content.ts';

const lamp = w('Oak lamp', 'مصباح بلوط');
const desk = w('Desk', 'مكتب');
const bookcase = w('Bookcase', 'خزانة كتب');
const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const lina = w('Lina', 'لينا');
const question = w('Is the oak lamp still there?', 'هل مصباح البلوط ما زال متوفرًا؟');

const step = (title: Row['title'], done: string): Row[] => [
  { title, state: ['good', 'stepDone'], when: done },
  { title, state: ['plain', 'stepLater'], unless: done },
];
const onStep = (now: string) => ({ item: false, sale: false, chat: false, people: false, [now]: true });
const savedLine: Block = { state: ['good', 'saved'], icon: 'check', when: 'saved', at: 'saved' };

const addresses = {
  name: w('noor-home', 'noor-home'),
  domain: w('team.example.com', 'team.example.com'),
};
const importWords = {
  title: w('Import catalogue CSV', 'استيراد كتالوج CSV'),
  choose: w('Choose a CSV file', 'اختر ملف CSV'),
  match: w('Match columns', 'مطابقة الأعمدة'),
  preview: w('Preview', 'معاينة'),
  save: w('Import products', 'استيراد المنتجات'),
  add: w('Add', 'إضافة'),
  update: w('Update', 'تحديث'),
  same: w('Unchanged', 'بلا تغيير'),
};
const label = {
  wholesale: w('Wholesale', 'جملة'),
  parts: w('Waiting for parts', 'بانتظار قطع'),
  old: w('Spring fair', 'معرض الربيع'),
  gift: w('Gift buyer', 'يشتري هدايا'),
};
const firstCall = w('First call', 'مكالمة أولى');
const damaged = w('Damaged on arrival', 'وصل تالفًا');
const wrongItem = w('Wrong item sent', 'أُرسل عنصر خاطئ');
const euro = (rate: string): Words => w(`1 EUR = ${rate} USD`, `\u200f\u20681 EUR = ${rate} USD\u2069`);

const menu: Block[] = [
  { field: 'settingsFind', fill: 'find', at: 'find' },
  {
    rows: [
      { title: 'catalogue', icon: 'box', unless: 'find' },
      { title: 'webAddress', icon: 'globe', unless: 'find' },
      { title: 'look', icon: 'palette', at: 'look' },
    ],
  },
];

export const content = {
  'open-workspace': {
    pages: {
      create: {
        title: 'setup',
        frame: 'phone',
        blocks: [
          { field: 'business', value: w('Noor Home', 'نور هوم'), at: 'name' },
          {
            choice: 'template',
            chosen: 'template',
            at: 'template',
            options: [
              { at: 'blank', label: 'blank' },
              { at: 'education', label: 'education' },
              { at: 'retail', label: 'retail' },
            ],
          },
          { field: 'currency', value: w('USD', 'USD') },
          { button: 'create', main: true, at: 'create' },
        ],
      },
      guide: {
        title: w('Get Noor Home ready', 'تجهيز نور هوم'),
        nav: 'today',
        blocks: [
          {
            card: 'stepCatalogue',
            when: 'item',
            at: 'item-form',
            parts: [
              { field: 'name', fill: 'product', at: 'product' },
              { field: 'fieldAmount', value: { money: 32000 } },
              { line: [{ button: 'saveProduct', main: true, at: 'save-item' }, { button: 'skipStep' }] },
            ],
          },
          {
            card: 'stepPipeline',
            when: 'sale',
            at: 'sale-form',
            parts: [
              {
                choice: 'pipelineQuestion',
                chosen: 'ends',
                options: [
                  { at: 'delivery', label: 'pipelineDelivery' },
                  { at: 'access', label: 'pipelineAccess' },
                ],
              },
              { text: 'pipelineDeliveryHelp', quiet: true, when: 'delivered' },
              { button: 'savePipeline', main: true, at: 'save-sale', when: 'ends' },
            ],
          },
          {
            card: 'stepChannel',
            when: 'chat',
            at: 'chat-form',
            parts: [
              { text: 'practiceHelp', quiet: true },
              {
                line: [
                  { button: 'addPractice', main: true, at: 'practice' },
                  { button: 'connectReal', at: 'real' },
                ],
              },
            ],
          },
          {
            card: 'stepReply',
            when: 'practised',
            at: 'practised',
            parts: [
              { message: question, from: 'customer' },
              { text: 'practiceReplyHelp', quiet: true },
            ],
          },
          {
            card: 'stepTeam',
            when: 'people',
            at: 'people-form',
            parts: [
              { field: 'email', value: w('omar@example.com', 'omar@example.com') },
              {
                line: [
                  { button: 'invite', main: true, at: 'invite' },
                  { button: 'skipStep', at: 'skip' },
                ],
              },
            ],
          },
          {
            card: null,
            at: 'steps',
            parts: [
              {
                rows: [
                  { title: 'stepBusiness', state: ['good', 'stepDone'] },
                  ...step('stepCatalogue', 'itemDone'),
                  ...step('stepPipeline', 'saleDone'),
                  ...step('stepChannel', 'chatDone'),
                  { title: 'stepTeam', state: ['plain', 'stepSkipped'], when: 'peopleSkipped' },
                  { title: 'stepTeam', state: ['plain', 'stepLater'], unless: 'peopleSkipped' },
                  { title: 'stepReply', state: ['plain', 'stepLater'] },
                ],
              },
              { button: 'finishLater', at: 'later' },
            ],
          },
        ],
      },
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            card: 'finishSetup',
            at: 'reminder',
            parts: [
              { text: w('Next: Invite your team', 'التالي: ادعُ فريقك') },
              { button: 'settingsContinue', main: true },
            ],
          },
        ],
      },
    },
    start: { page: 'create', template: 'blank' },
    scenes: [
      {
        say: w(
          'Name your business. An example adds one item and one made-up customer. “{blank}” adds nothing.',
          'سمِّ نشاطك. يضيف المثال عنصرًا واحدًا وعميلًا وهميًا. أما «{blank}» فلا تضيف شيئًا.',
        ),
        look: 'create',
        press: 'create',
        then: { page: 'guide', ...onStep('item') },
      },
      {
        say: w(
          'Add one thing you sell. A name, a code and a price are enough. Each step is saved as you finish it.',
          'أضف شيئًا واحدًا تبيعه. يكفي الاسم والرمز والسعر. وتُحفظ كل خطوة عند إتمامها.',
        ),
        look: 'item-form',
        show: { product: lamp },
        press: 'save-item',
        then: { itemDone: true, ...onStep('sale') },
      },
      {
        say: w(
          'Say what a customer gets after paying. This decides when a sale counts as complete.',
          'حدد ما يحصل عليه العميل بعد الدفع. بهذا يعرف التطبيق متى تكتمل البيعة.',
        ),
        look: 'sale-form',
        press: 'delivery',
        then: { ends: 'delivery', delivered: true },
      },
      {
        say: w(
          'Add a made-up customer and answer her. Nothing you write there leaves the app.',
          'أضف عميلة وهمية ورد عليها. لا يخرج من التطبيق شيء مما تكتبه هناك.',
        ),
        look: 'chat-form',
        show: { saleDone: true, ...onStep('chat') },
        press: 'practice',
        then: { chatDone: true, practised: true, ...onStep('none') },
      },
      {
        say: w(
          'No time now? Press “{finishLater}”. Today reminds you, and the guide opens where you stopped.',
          'لا وقت لديك الآن؟ اضغط «{finishLater}». تذكّرك صفحة اليوم، ويفتح الدليل حيث توقفت.',
        ),
        look: 'later',
        show: { practised: false },
        press: 'later',
        then: { page: 'today' },
      },
    ],
    practice: {
      start: { page: 'guide', ...onStep('item') },
      tasks: [
        {
          ask: w('Write something you sell and save it.', 'اكتب شيئًا تبيعه واحفظه.'),
          press: 'save-item',
          into: 'product',
          writes: w('Write a name first, such as Oak lamp.', 'اكتب اسمًا أولًا، مثل مصباح بلوط.'),
          hint: w('The button stands under the price.', 'الزر موجود تحت السعر.'),
          then: { itemDone: true, ...onStep('sale') },
        },
        {
          ask: w(
            'You send lamps to your customers. Choose what they get after paying.',
            'أنت ترسل المصابيح إلى عملائك. اختر ما يحصلون عليه بعد الدفع.',
          ),
          press: 'delivery',
          hint: w('A lamp is something you deliver.', 'المصباح شيء تسلّمه للعميل.'),
          then: { ends: 'delivery', delivered: true },
        },
        {
          ask: w('Save this choice.', 'احفظ هذا الاختيار.'),
          press: 'save-sale',
          hint: w('The button stands under your choice.', 'الزر موجود تحت اختيارك.'),
          then: { saleDone: true, ...onStep('chat') },
        },
        {
          ask: w('Add the made-up customer.', 'أضف العميلة الوهمية.'),
          press: 'practice',
          hint: w(
            'A real channel can wait. Look for the practice conversation.',
            'القناة الحقيقية يمكن أن تنتظر. ابحث عن محادثة التدريب.',
          ),
          then: { chatDone: true, ...onStep('people') },
        },
        {
          ask: w('You work alone for now. Skip the team.', 'أنت تعمل وحدك الآن. تخطَّ خطوة الفريق.'),
          press: 'skip',
          hint: w('The button stands beside the invitation.', 'الزر موجود بجانب زر الدعوة.'),
          then: { peopleSkipped: true, practised: true, ...onStep('none') },
        },
      ],
    },
    real: {
      href: '/setup',
      stops: [
        {
          at: '{stepCatalogue}',
          say: w('Start here, with one item.', 'ابدأ من هنا بعنصر واحد.'),
          wait: w('The guide is still loading.', 'ما زال الدليل يُحمَّل.'),
        },
        {
          at: '{finishLater}',
          say: w('Leave whenever you want. What you did is saved.', 'اخرج متى شئت. كل ما أنجزته محفوظ.'),
          wait: w(
            'It is there until every step is done or skipped.',
            'يظهر هذا الزر إلى أن تُتم كل الخطوات أو تتخطاها.',
          ),
        },
      ],
    },
  },
  'set-up-state': {
    pages: {
      overview: {
        title: 'settingsOverview',
        nav: 'settings',
        blocks: [
          {
            card: 'trouble_channel',
            end: ['bad', 'settingsAttention'],
            at: 'trouble',
            unless: 'fixed',
            parts: [
              { text: 'trouble_channel_help', quiet: true },
              { button: 'alertsGo', main: true, at: 'fix', unless: 'lead' },
              { text: 'troubleOwner', when: 'lead', at: 'owner-only' },
            ],
          },
          {
            card: w('Not set up yet: 1', 'لم يُعدّ بعد: 1'),
            at: 'next',
            when: 'fixed',
            parts: [{ button: w('Set up: Catalogue', 'إعداد: الكتالوج'), main: true, at: 'go-next' }],
          },
          {
            card: 'groupBusiness',
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: 'channelsTitle',
                    state: ['bad', 'settingsAttention'],
                    icon: 'chat',
                    unless: 'fixed',
                  },
                  { title: 'channelsTitle', state: ['good', 'settingsReady'], icon: 'chat', when: 'fixed' },
                  { title: 'catalogue', state: ['wait', 'settingsMissing'], icon: 'box', at: 'catalogue' },
                  { title: 'webAddress', state: ['plain', 'settingsUnused'], icon: 'globe', at: 'unused' },
                  { title: 'look', state: ['good', 'settingsReady'], icon: 'palette', at: 'look' },
                ],
              },
            ],
          },
        ],
      },
      find: { title: 'settings', nav: 'settings', blocks: menu },
      items: { title: 'catalogue', nav: 'settings', blocks: menu },
      channel: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'groupWhatsapp',
            end: ['bad', 'settingsAttention'],
            at: 'whatsapp',
            parts: [{ text: 'trouble_channel_help' }],
          },
        ],
      },
      look: {
        title: 'look',
        nav: 'settings',
        blocks: [
          { state: ['good', 'factLogo'], icon: 'image' },
          { text: 'lookHelp', quiet: true },
        ],
      },
    },
    start: { page: 'overview' },
    scenes: [
      {
        say: w(
          'Each setting has a line with its state. The page reads what is saved at this moment.',
          'لكل إعداد سطر يبيّن حالته. تقرأ الصفحة ما هو محفوظ في هذه اللحظة.',
        ),
        look: 'list',
      },
      {
        say: w(
          '“{settingsMissing}” asks for work. “{settingsUnused}” is fine, the business runs without it.',
          '«{settingsMissing}» يحتاج إلى عمل. أما «{settingsUnused}» فلا بأس به، فالنشاط يعمل بدونه.',
        ),
        look: 'unused',
      },
      {
        say: w(
          'The panel on top names the first thing to do. Trouble comes before anything unfinished.',
          'اللوحة في الأعلى تذكر أول ما عليك فعله. الأعطال تأتي قبل أي خطوة ناقصة.',
        ),
        look: 'trouble',
        press: 'fix',
        then: { page: 'channel' },
      },
      {
        say: w(
          'Some pages belong to the owner. A manager reads who can help, and no button appears.',
          'بعض الصفحات تخص المالك. يقرأ المدير من يستطيع الإصلاح، ولا يظهر له زر.',
        ),
        look: 'owner-only',
        show: { page: 'overview', lead: true },
      },
      {
        say: w(
          'Looking for a page? Write a word in “{settingsFind}”. English and Arabic names both work.',
          'هل تبحث عن صفحة؟ اكتب كلمة في «{settingsFind}». تصلح الأسماء العربية والإنجليزية.',
        ),
        look: 'find',
        show: { page: 'find', find: w('logo', 'شعار') },
        press: 'look',
        then: { page: 'look' },
      },
    ],
    practice: {
      start: { page: 'overview' },
      tasks: [
        {
          ask: w('Go to what is broken.', 'انتقل إلى ما تعطّل.'),
          press: 'fix',
          hint: w('The panel on top has a button for it.', 'في اللوحة العلوية زر لذلك.'),
          then: { page: 'overview', fixed: true },
        },
        {
          ask: w(
            'The channel works again. Go on to the next thing.',
            'عادت القناة إلى العمل. انتقل إلى الخطوة التالية.',
          ),
          press: 'go-next',
          hint: w('The top panel changed. Look there again.', 'تغيّرت اللوحة العلوية. انظر إليها مرة أخرى.'),
          then: { page: 'items' },
        },
        {
          ask: w('Write “logo”, then open the page you find.', 'اكتب «شعار»، ثم افتح الصفحة التي تجدها.'),
          press: 'look',
          into: 'find',
          writes: w('Write a word in the search box first.', 'اكتب كلمة في مربع البحث أولًا.'),
          hint: w('The page is called “{look}”.', 'اسم الصفحة «{look}».'),
          then: { page: 'look' },
        },
      ],
    },
    real: {
      href: '/settings/overview',
      stops: [
        {
          at: '{settingsOverview}',
          say: w('This page is the first one in Settings.', 'هذه أول صفحة في الإعدادات.'),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{catalogue}',
          say: w('A line opens the page it is about.', 'يفتح كل سطر الصفحة التي يتحدث عنها.'),
          wait: w('The list is still loading.', 'ما زالت القائمة تُحمَّل.'),
        },
      ],
    },
  },
  'business-details': {
    pages: {
      details: {
        title: 'businessDetails',
        nav: 'settings',
        blocks: [
          {
            card: null,
            parts: [
              {
                sides: [
                  [{ field: 'business', value: w('Noor Home', 'نور هوم'), at: 'name' }],
                  [{ field: 'senderName', fill: 'sender', at: 'sender' }],
                ],
              },
              {
                choice: 'currency',
                chosen: 'currency',
                at: 'currency',
                options: [
                  { at: 'usd', label: w('USD', 'USD') },
                  { at: 'eur', label: w('EUR', 'EUR') },
                ],
              },
              {
                rows: [
                  {
                    title: lamp,
                    end: w('320.00 USD', '320.00 USD'),
                    note: w('Keeps its currency', 'يحتفظ بعملته'),
                    icon: 'box',
                    at: 'old-price',
                  },
                ],
                when: 'changed',
              },
              {
                sides: [
                  [{ field: 'timeZone', value: w('Cairo', 'القاهرة'), at: 'zone' }],
                  [{ field: 'businessLanguage', value: w('Arabic', 'العربية') }],
                ],
              },
              { button: 'saveBusiness', main: true, at: 'save' },
              savedLine,
            ],
          },
          {
            card: 'namesTitle',
            at: 'names-card',
            parts: [
              { toggle: 'namesOn', on: 'names', at: 'names', note: 'namesHelp' },
              {
                state: ['plain', w('Noor Home: new message', 'نور هوم: رسالة جديدة')],
                icon: 'bell',
                unless: 'names',
              },
              {
                state: [
                  'wait',
                  w('Sara Khaled: Is the oak lamp still…', 'سارة خالد: هل مصباح البلوط ما زال…'),
                ],
                icon: 'bell',
                when: 'names',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'details', currency: 'usd' },
    scenes: [
      {
        say: w(
          'Customers read this name on the page where they pay. Your team sees it on every page.',
          'يقرأ العملاء هذا الاسم في صفحة الدفع، ويراه فريقك في كل صفحة.',
        ),
        look: 'name',
      },
      {
        say: w(
          'Choose the currency before you add prices. A change does not convert the prices you already have.',
          'اختر العملة قبل أن تضيف الأسعار. تغييرها لا يحوّل الأسعار الموجودة لديك.',
        ),
        look: 'currency',
        press: 'eur',
        then: { currency: 'eur', changed: true },
      },
      {
        say: w(
          'Working hours, shifts and reports use this time zone, wherever your people sit. Then save.',
          'تعتمد ساعات العمل والورديات والتقارير على هذه المنطقة الزمنية أينما كان فريقك. ثم احفظ.',
        ),
        look: 'zone',
        press: 'save',
        then: { saved: true },
      },
      {
        say: w(
          'Invitations by email arrive under “{senderName}”. Left empty, they carry the business name.',
          'تصل دعوات البريد باسم «{senderName}». إذا تركته فارغًا، تحمل اسم النشاط.',
        ),
        look: 'sender',
        show: { sender: w('Noor Home team', 'فريق نور هوم') },
      },
      {
        say: w(
          'This saves at once. Phones then show who wrote and the first words, also on a locked screen.',
          'يُحفظ هذا فورًا. عندها تعرض الهواتف اسم المرسل وأول كلامه، حتى والشاشة مقفلة.',
        ),
        look: 'names-card',
        press: 'names',
        then: { names: true },
      },
    ],
    practice: {
      start: { page: 'details', currency: 'usd', names: true },
      tasks: [
        {
          ask: w(
            'Noor Home now sells in euros. Choose the currency.',
            'تبيع نور هوم الآن باليورو. اختر العملة.',
          ),
          press: 'eur',
          hint: w('The two currencies stand beside each other.', 'العملتان موجودتان جنبًا إلى جنب.'),
          then: { currency: 'eur', changed: true },
        },
        {
          ask: w(
            'Write the name that invitations carry, then save.',
            'اكتب الاسم الذي تحمله الدعوات، ثم احفظ.',
          ),
          press: 'save',
          into: 'sender',
          writes: w('Write in “{senderName}” first.', 'اكتب في «{senderName}» أولًا.'),
          hint: w('The button stands under the details.', 'الزر موجود تحت البيانات.'),
          then: { saved: true },
        },
        {
          ask: w(
            'Your phones lie on the shop counter. Keep customers’ words off the locked screen.',
            'هواتفكم موضوعة على طاولة المتجر. أخفِ كلام العملاء عن الشاشة المقفلة.',
          ),
          press: 'names',
          hint: w('The switch stands under “{namesTitle}”.', 'المفتاح موجود تحت «{namesTitle}».'),
          then: { names: false },
        },
      ],
    },
    check: {
      ask: w(
        'The oak lamp costs 320 dollars. You change the currency to euros. What does the lamp cost now?',
        'سعر مصباح البلوط 320 دولارًا. غيّرت العملة إلى اليورو. كم سعر المصباح الآن؟',
      ),
      answers: [
        {
          text: w('Still 320 dollars', 'ما زال 320 دولارًا'),
          right: true,
          because: w(
            'Right. Open each item and save its price again, or import the list again.',
            'صحيح. افتح كل عنصر واحفظ سعره من جديد، أو استورد القائمة مرة أخرى.',
          ),
        },
        {
          text: w('The same worth in euros', 'القيمة نفسها باليورو'),
          because: w(
            'The app does not convert prices. The lamp stays at 320 dollars until you save it again.',
            'لا يحوّل التطبيق الأسعار. يبقى المصباح بسعر 320 دولارًا حتى تحفظه من جديد.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/workspace',
      stops: [
        {
          at: '{regionTitle}',
          say: w(
            'Check the currency here before you write your first price.',
            'راجع العملة هنا قبل أن تكتب أول سعر.',
          ),
          wait: w('The details are still loading.', 'ما زالت البيانات تُحمَّل.'),
        },
        {
          at: '{saveBusiness}',
          say: w(
            'This changes the details for everyone. Visitors at your own web address first see the language you chose above.',
            'يغيّر هذا البيانات للجميع. ويرى زوار عنوانك الخاص أولًا اللغة التي اخترتها أعلاه.',
          ),
          wait: w('The button stands under the details.', 'الزر موجود تحت البيانات.'),
        },
        {
          at: '{namesOn}',
          say: w(
            'This one is saved as soon as you press it. Think of who can see the phones.',
            'يُحفظ هذا فور الضغط عليه. فكّر فيمن يستطيع رؤية الهواتف.',
          ),
          wait: w('It stands at the end of the page.', 'يوجد في آخر الصفحة.'),
        },
      ],
    },
  },
  look: {
    pages: {
      look: {
        title: 'look',
        nav: 'settings',
        blocks: [
          {
            card: 'lightPreview',
            at: 'preview',
            parts: [
              {
                line: [
                  { state: ['plain', w('Product name', 'اسم المنتج')], unless: 'logo' },
                  { state: ['plain', w('Noor Home', 'نور هوم')], icon: 'image', when: 'logo' },
                  { state: ['plain', w('Violet', 'بنفسجي')], icon: 'palette', unless: 'green' },
                  { state: ['good', w('Green', 'أخضر')], icon: 'palette', when: 'green' },
                ],
              },
              { message: 'previewAsk', from: 'customer' },
              { message: 'previewAnswer', from: 'team', unless: 'colouring' },
            ],
          },
          {
            card: 'logo',
            at: 'logo-card',
            unless: 'colouring',
            parts: [
              { drop: 'logoHint', icon: 'image', unless: 'logo' },
              { button: 'chooseLogo', at: 'choose', unless: 'logo' },
              { state: ['good', 'saved'], icon: 'check', when: 'logo' },
              { line: [{ button: 'replaceLogo' }, { button: 'removeLogo', at: 'remove' }], when: 'logo' },
            ],
          },
          {
            card: 'brandColour',
            at: 'colour',
            parts: [
              {
                choice: 'pickColour',
                chosen: 'colour',
                options: [
                  { at: 'violet', label: w('Violet', 'بنفسجي') },
                  { at: 'pick-green', label: w('Green', 'أخضر') },
                ],
              },
              {
                line: [
                  { button: 'saveColour', main: true, at: 'save' },
                  { button: 'standardColour', at: 'standard' },
                ],
              },
              savedLine,
            ],
          },
        ],
      },
      pay: {
        title: w('Your order from Noor Home', 'طلبك من نور هوم'),
        frame: 'customer',
        blocks: [
          {
            line: [
              { state: ['plain', w('Noor Home', 'نور هوم')], icon: 'image' },
              { state: ['good', w('Green', 'أخضر')], icon: 'palette' },
            ],
            at: 'brand',
          },
          {
            card: null,
            parts: [
              {
                rows: [
                  { title: lamp, end: { money: 32000 } },
                  { title: 'payTotal', end: { money: 32000 } },
                ],
              },
              { button: 'payNow', main: true },
            ],
          },
        ],
      },
    },
    start: { page: 'look', colour: 'violet' },
    scenes: [
      {
        say: w(
          'The previews show your workspace on light and on dark screens. They change while you choose.',
          'تعرض المعاينة مساحة عملك على الشاشات الفاتحة والداكنة، وتتغير أثناء اختيارك.',
        ),
        look: 'preview',
      },
      {
        say: w(
          'Choose the picture of your logo. It is saved at once and always stands on white.',
          'اختر صورة شعارك. تُحفظ فورًا وتظهر دائمًا على خلفية بيضاء.',
        ),
        look: 'logo-card',
        press: 'choose',
        then: { logo: true },
      },
      {
        say: w(
          'Pick your colour. If words would be hard to read on it, the app uses a shade close to it.',
          'اختر لونك. إذا صعبت قراءة الكلام عليه، يستخدم التطبيق درجة قريبة منه.',
        ),
        look: 'colour',
        show: { colouring: true },
        press: 'pick-green',
        then: { colour: 'pick-green', green: true },
      },
      {
        say: w(
          'The colour needs “{saveColour}”. Until then only you see it, in the preview.',
          'يحتاج اللون إلى «{saveColour}». قبل ذلك تراه أنت وحدك في المعاينة.',
        ),
        look: 'save',
        press: 'save',
        then: { saved: true },
      },
      {
        say: w(
          'This is your customer’s view. The page where they pay carries your logo and your colour.',
          'هذا ما يراه عميلك. تحمل صفحة الدفع شعارك ولونك.',
        ),
        look: 'brand',
        show: { page: 'pay' },
      },
    ],
    practice: {
      start: { page: 'look', colour: 'violet' },
      tasks: [
        {
          ask: w('Give Noor Home its logo.', 'ضع شعار نور هوم.'),
          press: 'choose',
          hint: w('Look in the panel called “{logo}”.', 'انظر في اللوحة التي اسمها «{logo}».'),
          then: { logo: true, colouring: true },
        },
        {
          ask: w('Make the workspace green.', 'اجعل مساحة العمل خضراء.'),
          press: 'pick-green',
          hint: w('The colours stand under “{brandColour}”.', 'الألوان موجودة تحت «{brandColour}».'),
          then: { colour: 'pick-green', green: true },
        },
        {
          ask: w('Let everybody see the new colour.', 'اجعل الجميع يرون اللون الجديد.'),
          press: 'save',
          hint: w('A colour counts after you save it.', 'يُعتمد اللون بعد أن تحفظه.'),
          then: { saved: true, page: 'pay' },
        },
      ],
    },
    real: {
      href: '/settings/look',
      stops: [
        {
          at: '{logo}',
          say: w(
            'A new picture here replaces the old one at once. PNG, JPEG or WebP, up to 512 KB.',
            'الصورة الجديدة هنا تحل محل القديمة فورًا. PNG أو JPEG أو WebP حتى 512 كيلوبايت.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{brandColour}',
          say: w('Try a colour and watch the two previews.', 'جرّب لونًا وتابع المعاينتين.'),
          wait: w('It stands under the logo.', 'يوجد تحت الشعار.'),
        },
        {
          at: '{saveColour}',
          say: w(
            'This shows the colour to your team and to customers who pay.',
            'يُظهر هذا اللون لفريقك وللعملاء عند الدفع.',
          ),
          wait: w('It stands beside the colour.', 'يوجد بجانب اللون.'),
        },
      ],
    },
  },
  address: {
    pages: {
      address: {
        title: 'webAddress',
        nav: 'settings',
        blocks: [
          {
            card: 'serviceAddress',
            at: 'service',
            parts: [
              { field: 'addressName', fill: 'name', at: 'name', unless: 'used' },
              { button: 'useAddress', main: true, at: 'use', unless: 'used' },
              {
                rows: [
                  {
                    title: w('noor-home.example.com', 'noor-home.example.com'),
                    note: 'wayReady',
                    icon: 'globe',
                    at: 'open',
                  },
                ],
                when: 'used',
              },
              { button: 'removeAddress', when: 'used' },
            ],
          },
          {
            card: 'ownDomain',
            at: 'own',
            parts: [
              { field: 'domainName', fill: 'domain', at: 'domain', unless: 'added' },
              { button: 'addDomain', at: 'add', unless: 'added' },
              { state: ['wait', 'wayAdded'], icon: 'globe', when: 'waiting' },
              { state: ['good', 'wayReady'], icon: 'check', when: 'ready', at: 'ready' },
              {
                rows: [
                  {
                    title: w('TXT record', 'سجل TXT'),
                    note: w('Proves it is yours', 'يثبت أنه لك'),
                    icon: 'shield',
                    at: 'txt',
                  },
                  {
                    title: w('CNAME record', 'سجل CNAME'),
                    note: w('Brings visitors here', 'يوجّه الزوار إلى هنا'),
                    icon: 'link',
                  },
                ],
                when: 'added',
                at: 'records',
              },
              { button: 'checkNow', main: true, at: 'check', when: 'waiting' },
            ],
          },
        ],
      },
      door: {
        title: 'signIn',
        frame: 'phone',
        blocks: [
          {
            state: ['plain', w('noor-home.example.com', 'noor-home.example.com')],
            icon: 'globe',
            at: 'where',
          },
          {
            card: w('Noor Home', 'نور هوم'),
            parts: [{ field: 'email' }, { button: 'signIn', main: true, at: 'sign-in' }],
          },
        ],
      },
    },
    start: { page: 'address' },
    scenes: [
      {
        say: w(
          'Choose a short name in English letters. The address works as soon as you press the button.',
          'اختر اسمًا قصيرًا بحروف إنجليزية. يعمل العنوان فور ضغط الزر.',
        ),
        look: 'service',
        show: { name: addresses.name },
        press: 'use',
        then: { used: true },
      },
      {
        say: w(
          'Open the new address once and sign in there. From then on, invitation links use it.',
          'افتح العنوان الجديد مرة وسجّل الدخول منه. بعدها تستخدمه روابط الدعوة.',
        ),
        look: 'where',
        show: { page: 'door' },
      },
      {
        say: w(
          'Do you own a domain? Write it here. You then get two records to copy.',
          'هل تملك نطاقًا؟ اكتبه هنا. ستحصل بعدها على سجلين لتنسخهما.',
        ),
        look: 'own',
        show: { page: 'address', domain: addresses.domain },
        press: 'add',
        then: { added: true, waiting: true },
      },
      {
        say: w(
          'Put both records where you manage the domain. The app looks for them for three days.',
          'ضع السجلين حيث تدير نطاقك. يبحث التطبيق عنهما ثلاثة أيام.',
        ),
        look: 'records',
        press: 'check',
        then: { waiting: false, ready: true },
      },
      {
        say: w(
          'Leave the TXT record there for good. Seven days without it, and this address stops working.',
          'اترك سجل TXT في مكانه دائمًا. إذا غاب سبعة أيام، توقف هذا العنوان عن العمل.',
        ),
        look: 'txt',
      },
    ],
    practice: {
      start: { page: 'address' },
      tasks: [
        {
          ask: w('Write a name for your address and use it.', 'اكتب اسمًا لعنوانك واستخدمه.'),
          press: 'use',
          into: 'name',
          writes: w('Write a name such as noor-home.', 'اكتب اسمًا مثل noor-home.'),
          hint: w('Start in the panel on top.', 'ابدأ من اللوحة العلوية.'),
          then: { used: true },
        },
        {
          ask: w(
            'Now add team.example.com, a domain of your own.',
            'أضف الآن team.example.com، وهو نطاقك الخاص.',
          ),
          press: 'add',
          into: 'domain',
          writes: w('Write the domain first.', 'اكتب النطاق أولًا.'),
          hint: w('Look under “{ownDomain}”.', 'انظر تحت «{ownDomain}».'),
          then: { added: true, waiting: true },
        },
        {
          ask: w(
            'You have put both records in place. Let the app look for them.',
            'وضعت السجلين في مكانهما. اجعل التطبيق يبحث عنهما.',
          ),
          press: 'check',
          hint: w('The button stands under the records.', 'الزر موجود تحت السجلين.'),
          then: { waiting: false, ready: true },
        },
      ],
    },
    real: {
      href: '/settings/address',
      stops: [
        {
          at: '{webAddress}',
          say: w(
            'Only your business opens at an address from this page.',
            'لا يفتح العنوان الذي تضيفه هنا سوى نشاطك.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{serviceAddress}',
          say: w(
            'A new name replaces the old one, so tell your team before you change it.',
            'يحل الاسم الجديد محل القديم، فأخبر فريقك قبل تغييره.',
          ),
          wait: w(
            'It is not there if this service has no separate addresses.',
            'لا يظهر إذا كانت هذه الخدمة بلا عناوين مستقلة.',
          ),
        },
      ],
    },
  },
  catalogue: {
    pages: {
      list: {
        title: 'catalogue',
        nav: 'settings',
        blocks: [
          { field: 'itemFind', fill: 'find', at: 'find', when: 'searching' },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: lamp,
                    note: w('In stock: 8', 'المتاح: 8'),
                    end: { money: 32000 },
                    icon: 'box',
                    at: 'lamp',
                    unless: 'raised',
                  },
                  {
                    title: lamp,
                    note: w('In stock: 8', 'المتاح: 8'),
                    end: { money: 35000 },
                    icon: 'box',
                    at: 'lamp',
                    when: 'raised',
                  },
                  { title: desk, note: 'linkEn', end: { money: 150000 }, icon: 'box', at: 'desk' },
                  {
                    title: bookcase,
                    note: w('Price ended', 'انتهى السعر'),
                    state: ['bad', w('Not for offers', 'لا يدخل العروض')],
                    icon: 'box',
                    at: 'ended',
                  },
                ],
              },
              { button: w('Change Oak lamp', 'تعديل مصباح بلوط'), icon: 'edit', at: 'change', when: 'owner' },
            ],
          },
        ],
      },
      edit: {
        title: w('Change Oak lamp', 'تعديل مصباح بلوط'),
        nav: 'settings',
        blocks: [
          {
            card: null,
            parts: [
              { field: 'fieldAmount', fill: 'price', at: 'price' },
              { button: 'moreAboutItem', icon: 'plus', at: 'more', unless: 'open' },
              {
                rows: [
                  { title: 'priceUntil', icon: 'clock' },
                  { title: 'inclusionsField', icon: 'box' },
                ],
                when: 'open',
                at: 'extra',
              },
              { button: 'saveProduct', main: true, at: 'save' },
            ],
          },
        ],
      },
      offers: {
        title: 'offers',
        nav: 'sales',
        blocks: [
          {
            card: sara,
            end: ['good', 'offered'],
            at: 'sent',
            parts: [
              {
                rows: [
                  { title: lamp, end: { money: 32000 }, note: w('Keeps this price', 'يبقى بهذا السعر') },
                ],
              },
            ],
          },
          {
            card: karim,
            at: 'ready',
            parts: [
              {
                rows: [
                  { title: lamp, end: { money: 32000 }, unless: 'again' },
                  { title: lamp, end: { money: 35000 }, when: 'again' },
                ],
              },
              { text: 'priceChanged', unless: 'again', quiet: true },
              { button: 'prepareOffer', main: true, at: 'again', unless: 'again' },
              { state: ['good', w('Ready to send', 'جاهز للإرسال')], icon: 'check', when: 'again' },
            ],
          },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'Everyone may read what you sell. The owner or an admin adds items and sets the prices.',
          'يستطيع الجميع قراءة ما تبيعونه. يضيف المالك أو نائبه العناصر ويحدد الأسعار.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Read the line under a name. An item whose price has ended cannot go into an offer.',
          'اقرأ السطر تحت الاسم. لا يدخل العنصر في عرض بعد انتهاء سعره.',
        ),
        look: 'ended',
      },
      {
        say: w(
          'The owner opens an item for a new price. The item code stays the same for good.',
          'يفتح المالك العنصر ليضع سعرًا جديدًا. أما رمز العنصر فلا يتغير أبدًا.',
        ),
        look: 'change',
        show: { owner: true },
        press: 'change',
        then: { page: 'edit' },
      },
      {
        say: w(
          'Everybody sees the new price as soon as it is saved. New offers take it from here.',
          'يرى الجميع السعر الجديد فور حفظه، وتأخذه العروض الجديدة من هنا.',
        ),
        look: 'price',
        show: { price: w('350.00', '350.00') },
        press: 'save',
        then: { page: 'list', raised: true, owner: false },
      },
      {
        say: w(
          'An offer that was sent keeps its price. One that was not sent has to be prepared again.',
          'العرض المُرسل يحتفظ بسعره. أما الذي لم يُرسل فيجب تجهيزه من جديد.',
        ),
        look: 'ready',
        show: { page: 'offers' },
        press: 'again',
        then: { again: true },
      },
    ],
    practice: {
      start: { page: 'list', searching: true },
      tasks: [
        {
          ask: w(
            'Be the owner for a moment. Search for the oak lamp and open it.',
            'كن المالك للحظة. ابحث عن مصباح البلوط وافتحه.',
          ),
          press: 'lamp',
          into: 'find',
          writes: w('Write the name in the search box first.', 'اكتب الاسم في مربع البحث أولًا.'),
          hint: w('Press the line of the oak lamp.', 'اضغط سطر مصباح البلوط.'),
          then: { page: 'edit' },
        },
        {
          ask: w('Write a new price for the lamp and save it.', 'اكتب سعرًا جديدًا للمصباح واحفظه.'),
          press: 'save',
          into: 'price',
          writes: w('Write a price first, such as 350.', 'اكتب سعرًا أولًا، مثل 350.'),
          hint: w('The button stands at the end of the form.', 'الزر موجود في آخر النموذج.'),
          then: { page: 'offers', raised: true },
        },
        {
          ask: w('Mend the offer that was not sent yet.', 'أصلح العرض الذي لم يُرسل بعد.'),
          press: 'again',
          hint: w('Karim has not received his offer.', 'لم يصل العرض إلى كريم بعد.'),
          then: { again: true },
        },
      ],
    },
    check: {
      ask: w(
        'Sara has an offer for 320. An hour later the price goes up to 350. What does she pay?',
        'لدى سارة عرض بمبلغ 320. بعد ساعة ارتفع السعر إلى 350. كم تدفع؟',
      ),
      answers: [
        {
          text: w('320, as in her offer', '320، كما في عرضها'),
          right: true,
          because: w(
            'Right. She pays what she saw, for as long as the offer runs.',
            'صحيح. تدفع المبلغ الذي رأته ما دام العرض ساريًا.',
          ),
        },
        {
          text: w('350, the new price', '350، السعر الجديد'),
          because: w(
            'A sent offer keeps its price until it ends. Only new offers take the new price.',
            'يحتفظ العرض المُرسل بسعره حتى ينتهي. العروض الجديدة وحدها تأخذ السعر الجديد.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/catalogue',
      stops: [
        {
          at: '{catalogue}',
          say: w(
            'Read a price here before you promise it. Each line also has the approved links.',
            'اقرأ السعر هنا قبل أن تعد به. وفي كل سطر الروابط المعتمدة أيضًا.',
          ),
          wait: w('The catalogue is still loading.', 'ما زال الكتالوج يُحمَّل.'),
        },
        {
          at: '{addProduct}',
          say: w(
            'A code that exists already changes that item. Use a new code for a new item.',
            'الرمز الموجود من قبل يعدّل عنصره. استخدم رمزًا جديدًا للعنصر الجديد.',
          ),
          wait: w(
            'Only the owner and an admin have this button. You can read everything here.',
            'هذا الزر للمالك ونائبه فقط. يمكنك قراءة كل شيء هنا.',
          ),
        },
      ],
    },
  },
  'import-items': {
    pages: {
      file: {
        title: 'catalogue',
        nav: 'settings',
        blocks: [
          {
            card: importWords.title,
            at: 'file',
            parts: [
              { drop: w('items.csv', 'items.csv'), icon: 'file', when: 'chosen' },
              {
                text: w('Up to 100 products and 24 KB.', 'حتى 100 منتج و24 كيلوبايت.'),
                quiet: true,
                unless: 'chosen',
              },
              { button: importWords.choose, icon: 'upload', main: true, at: 'choose', unless: 'chosen' },
            ],
          },
          {
            card: importWords.match,
            when: 'chosen',
            at: 'match',
            parts: [
              {
                rows: [
                  { title: w('SKU', 'الرمز'), end: w('code', 'code') },
                  { title: 'name', end: w('item', 'item') },
                  { title: 'fieldAmount', end: w('price', 'price') },
                ],
              },
              { button: importWords.preview, main: true, at: 'preview' },
            ],
          },
        ],
      },
      preview: {
        title: w('Preview of product changes', 'معاينة تغييرات المنتجات'),
        nav: 'settings',
        blocks: [
          {
            state: [
              'bad',
              w('CSV record 4, Price: This field is invalid.', 'سجل CSV 4، السعر: هذا الحقل غير صالح.'),
            ],
            icon: 'alert',
            when: 'fault',
            at: 'fault',
          },
          { button: importWords.choose, icon: 'upload', at: 'choose', when: 'fault' },
          {
            rows: [
              { title: bookcase, end: { money: 92000 }, state: ['good', importWords.add], at: 'add' },
              {
                title: lamp,
                note: w('Now 320.00', 'الآن 320.00'),
                end: { money: 3500 },
                state: ['wait', importWords.update],
                at: 'update',
                unless: 'mended',
              },
              {
                title: lamp,
                note: w('Now 320.00', 'الآن 320.00'),
                end: { money: 35000 },
                state: ['wait', importWords.update],
                at: 'update',
                when: 'mended',
              },
              { title: desk, end: { money: 150000 }, state: ['plain', importWords.same] },
            ],
            unless: 'fault',
          },
          { button: importWords.save, main: true, at: 'save', unless: 'fault' },
          { button: importWords.choose, icon: 'upload', at: 'back', when: 'wrong' },
        ],
      },
      done: {
        title: 'catalogue',
        nav: 'settings',
        blocks: [
          { state: ['good', w('Products changed: 2', 'عدد المنتجات المعدّلة: 2')], icon: 'check', at: 'done' },
          {
            rows: [
              { title: bookcase, end: { money: 92000 }, icon: 'box' },
              { title: lamp, end: { money: 35000 }, icon: 'box' },
              { title: desk, end: { money: 150000 }, icon: 'box' },
              {
                title: w('Chair', 'كرسي'),
                end: { money: 45000 },
                note: w('Not in the file', 'ليس في الملف'),
                icon: 'box',
                at: 'stays',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'file', mended: true },
    scenes: [
      {
        say: w(
          'Save your list as a CSV file. Each row needs a code, a name and a price. Up to 100 rows fit.',
          'احفظ قائمتك ملف CSV. يحتاج كل صف إلى رمز واسم وسعر. ويتسع الملف لمئة صف.',
        ),
        look: 'file',
        press: 'choose',
        then: { chosen: true },
      },
      {
        say: w(
          'Check that each field stands beside the right column. The preview saves nothing.',
          'تأكد من أن كل حقل بجانب عموده الصحيح. لا تحفظ المعاينة شيئًا.',
        ),
        look: 'match',
        press: 'preview',
        then: { page: 'preview' },
      },
      {
        say: w(
          '“Update” means that you have this code already. The file writes over its name and price.',
          '«تحديث» تعني أن هذا الرمز موجود لديك. يكتب الملف فوق اسمه وسعره.',
        ),
        look: 'update',
      },
      {
        say: w(
          'One faulty row stops the whole file, and nothing is saved. Mend the row and choose the file again.',
          'صف واحد فيه خطأ يوقف الملف كله، ولا يُحفظ شيء. أصلح الصف واختر الملف من جديد.',
        ),
        look: 'fault',
        show: { fault: true },
        press: 'choose',
        then: { fault: false },
      },
      {
        say: w(
          'Import the products. Items that are not in the file stay as they are.',
          'استورد المنتجات. تبقى العناصر غير الموجودة في الملف كما هي.',
        ),
        look: 'save',
        press: 'save',
        then: { page: 'done' },
      },
    ],
    practice: {
      start: { page: 'file', wrong: true },
      tasks: [
        {
          ask: w('Choose your file.', 'اختر ملفك.'),
          press: 'choose',
          hint: w('The button stands under the size of the file.', 'الزر موجود تحت حجم الملف.'),
          then: { chosen: true },
        },
        {
          ask: w(
            'The columns fit. Look at the changes before you save.',
            'الأعمدة صحيحة. اطّلع على التغييرات قبل الحفظ.',
          ),
          press: 'preview',
          hint: w('The button stands under the columns.', 'الزر موجود تحت الأعمدة.'),
          then: { page: 'preview' },
        },
        {
          ask: w(
            'The lamp should cost 350.00. One price here is wrong. Go back to the file.',
            'يجب أن يكون سعر المصباح 350.00. أحد الأسعار هنا خاطئ. ارجع إلى الملف.',
          ),
          press: 'back',
          hint: w('Do not import yet. Choose the mended file instead.', 'لا تستورد بعد. اختر الملف المصحح.'),
          then: { mended: true, wrong: false },
        },
        {
          ask: w('The price is right now. Bring the items in.', 'السعر صحيح الآن. أدخل العناصر.'),
          press: 'save',
          hint: w('The button stands under the list.', 'الزر موجود تحت القائمة.'),
          then: { page: 'done' },
        },
      ],
    },
    check: {
      ask: w(
        'A row has the code of your oak lamp, but a lower price. You import it. What happens?',
        'في الملف صف يحمل رمز مصباح البلوط وسعرًا أقل. ماذا يحدث عند استيراده؟',
      ),
      answers: [
        {
          text: w('The lamp gets the lower price', 'يأخذ المصباح السعر الأقل'),
          right: true,
          because: w(
            'Right. The same code means the same item. There is no undo, so read each “Update” in the preview.',
            'صحيح. الرمز نفسه يعني العنصر نفسه. ولا يمكن التراجع، فاقرأ كل «تحديث» في المعاينة.',
          ),
        },
        {
          text: w('A second lamp is added', 'يُضاف مصباح ثانٍ'),
          because: w(
            'A code belongs to one item. The row writes over the name and price of the lamp you have.',
            'الرمز لعنصر واحد. يكتب الصف فوق اسم المصباح الموجود وسعره.',
          ),
        },
        {
          text: w('The app leaves the row out', 'يتجاهل التطبيق الصف'),
          because: w(
            'It does not. A known code changes its item, and new offers use the new price.',
            'لا يتجاهله. الرمز المعروف يعدّل عنصره، وتأخذ العروض الجديدة السعر الجديد.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/catalogue',
      stops: [
        {
          at: '{addProduct}',
          say: w(
            'The import of a CSV file stands beside this button. Open it there.',
            'استيراد ملف CSV موجود بجانب هذا الزر. افتحه من هناك.',
          ),
          wait: w('The catalogue is still loading.', 'ما زال الكتالوج يُحمَّل.'),
        },
      ],
    },
  },
  stock: {
    pages: {
      list: {
        title: 'catalogue',
        nav: 'settings',
        blocks: [
          {
            card: null,
            parts: [
              {
                rows: [
                  {
                    title: lamp,
                    note: 'notCounted',
                    end: { money: 32000 },
                    icon: 'box',
                    at: 'uncounted',
                    unless: 'counted',
                  },
                  {
                    title: lamp,
                    note: w('In stock: 1', 'المتاح: 1'),
                    end: { money: 32000 },
                    icon: 'box',
                    at: 'lamp',
                    when: 'counted',
                  },
                  { title: desk, note: w('In stock: 4', 'المتاح: 4'), end: { money: 150000 }, icon: 'box' },
                ],
              },
              { button: w('Change Oak lamp', 'تعديل مصباح بلوط'), icon: 'edit', at: 'change' },
            ],
          },
        ],
      },
      count: {
        title: w('Change Oak lamp', 'تعديل مصباح بلوط'),
        nav: 'settings',
        blocks: [
          {
            card: null,
            parts: [
              { field: 'stockLeft', fill: 'left', at: 'left' },
              { text: 'stockEmpty', quiet: true },
              { button: 'saveStock', main: true, at: 'save' },
              { state: ['good', 'stockSaved'], icon: 'check', when: 'saved' },
            ],
          },
        ],
      },
      sold: {
        title: lamp,
        nav: 'sales',
        blocks: [
          {
            figures: [
              { label: 'stockLeft', value: 1, unless: 'paid', at: 'before' },
              { label: 'stockLeft', value: 0, when: 'paid', at: 'after' },
            ],
          },
          { thread: 'Offer sent', unless: 'paid' },
          { thread: 'Paid', when: 'paid' },
          {
            rows: [
              { title: sara, person: true, state: ['wait', 'offered'], at: 'sara', unless: 'paid' },
              { title: sara, person: true, state: ['good', 'payAlready'], at: 'sara', when: 'paid' },
            ],
          },
        ],
      },
      offer: {
        title: 'prepareOffer',
        nav: 'inbox',
        blocks: [
          {
            card: 'chooseItem',
            parts: [
              {
                rows: [
                  { title: lamp, end: { money: 32000 }, state: ['bad', 'blockedStock'], at: 'none' },
                  { title: desk, end: { money: 150000 }, note: w('In stock: 4', 'المتاح: 4'), at: 'desk' },
                ],
              },
              {
                state: ['good', w('The desk is in the offer', 'المكتب في العرض')],
                icon: 'check',
                when: 'picked',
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
          'Nobody counts this lamp yet, so the app lets your team offer it without end.',
          'لا يُحسب مخزون هذا المصباح بعد، فيسمح التطبيق لفريقك بعرضه بلا حد.',
        ),
        look: 'uncounted',
        press: 'change',
        then: { page: 'count' },
      },
      {
        say: w(
          'Write how many are left and save. An empty box means that you stop counting. It is not zero.',
          'اكتب العدد المتبقي واحفظ. المربع الفارغ يعني إيقاف الحساب، ولا يعني صفرًا.',
        ),
        look: 'left',
        show: { left: w('1', '1') },
        press: 'save',
        then: { page: 'list', counted: true },
      },
      {
        say: w(
          'An offer keeps nothing aside. The number goes down when the customer has paid.',
          'العرض لا يحجز شيئًا. ينقص العدد عندما يدفع العميل.',
        ),
        look: 'sara',
        show: { page: 'sold' },
        press: 'sara',
        then: { paid: true },
      },
      {
        say: w(
          'At zero nobody can put the item into an offer. Count again when new ones arrive.',
          'عند الصفر لا يستطيع أحد إضافة العنصر إلى عرض. احسبه من جديد عند وصول كمية جديدة.',
        ),
        look: 'none',
        show: { page: 'offer' },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w('Start counting the oak lamp.', 'ابدأ حساب مخزون مصباح البلوط.'),
          press: 'change',
          hint: w('The button stands under the list.', 'الزر موجود تحت القائمة.'),
          then: { page: 'count' },
        },
        {
          ask: w('The last lamp is gone. Write 0 and save.', 'نفد آخر مصباح. اكتب 0 واحفظ.'),
          press: 'save',
          into: 'left',
          writes: w('Write 0. An empty box would stop the count.', 'اكتب 0. المربع الفارغ يوقف الحساب.'),
          hint: w('The button stands under the box.', 'الزر موجود تحت المربع.'),
          then: { page: 'offer' },
        },
        {
          ask: w(
            'Now prepare an offer. Take the item you can sell.',
            'جهّز الآن عرضًا. اختر العنصر الذي يمكنك بيعه.',
          ),
          press: 'desk',
          hint: w('One of them is out of stock.', 'أحدهما نفد من المخزون.'),
          then: { picked: true },
        },
      ],
    },
    check: {
      ask: w(
        'One lamp is left. Sara and Karim both have an offer, and both pay. What now?',
        'بقي مصباح واحد. لدى كل من سارة وكريم عرض، وقد دفعا كلاهما. ماذا الآن؟',
      ),
      answers: [
        {
          text: w('Both payments stand, and I have to act', 'الدفعتان قائمتان وعليّ أن أتصرف'),
          right: true,
          because: w(
            'Right. The app reports it for review. Find a second lamp or give one of them the money back.',
            'صحيح. يضعها التطبيق للمراجعة. وفّر مصباحًا ثانيًا أو أعد المبلغ إلى أحدهما.',
          ),
        },
        {
          text: w('The app refuses the second payment', 'يرفض التطبيق الدفعة الثانية'),
          because: w(
            'It cannot, the money has arrived. With one left, send one offer at a time.',
            'لا يستطيع، فقد وصل المال. إذا بقي عنصر واحد، فأرسل عرضًا واحدًا في كل مرة.',
          ),
        },
      ],
    },
    real: {
      href: '/settings/catalogue',
      stops: [
        {
          at: '{change}',
          say: w(
            'Open an item to count it. Each count is written in the activity log with your name.',
            'افتح عنصرًا لتحسب مخزونه. يُكتب كل تعديل في سجل النشاط باسمك.',
          ),
          wait: w(
            'It stands at the end of each line. Items from your website are counted there.',
            'يوجد في آخر كل سطر. أما عناصر موقعك فيُحسب مخزونها هناك.',
          ),
        },
        {
          at: '{stockLeft}',
          say: w('Write the number you have in your hands.', 'اكتب العدد الموجود لديك فعلًا.'),
          wait: w(
            'Open an item first. An owner finds the stock in the form of the item.',
            'افتح عنصرًا أولًا. يجد المالك المخزون داخل نموذج العنصر.',
          ),
        },
      ],
    },
  },
  attributes: {
    pages: {
      list: {
        title: 'attributes',
        nav: 'settings',
        blocks: [
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  { title: w('Made for', 'مناسب لـ'), note: 'attributeChoice', icon: 'tasks' },
                  {
                    title: w('Width in cm', 'العرض بالسنتيمتر'),
                    note: 'fieldNumber',
                    state: ['good', 'attributeDecides'],
                    icon: 'dials',
                    when: 'made',
                    at: 'width',
                  },
                  {
                    title: w('Old shelf code', 'رمز الرف القديم'),
                    note: 'fieldText',
                    icon: 'note',
                    unless: 'archived',
                    at: 'old',
                  },
                ],
              },
              { button: 'attributeAdd', icon: 'plus', main: true, at: 'add', unless: 'made' },
              {
                button: w('Archive Old shelf code', 'أرشفة رمز الرف القديم'),
                icon: 'archive',
                at: 'archive',
                when: 'made',
                unless: 'archived',
              },
            ],
          },
          {
            card: 'attributesArchived',
            when: 'archived',
            at: 'archived',
            parts: [
              { rows: [{ title: w('Old shelf code', 'رمز الرف القديم'), icon: 'archive' }] },
              { button: 'fieldRestore' },
            ],
          },
          {
            card: 'coverTitle',
            at: 'cover',
            when: 'cover',
            parts: [
              { field: 'coverField', value: w('Moving date', 'تاريخ الانتقال') },
              { button: 'coverSave' },
            ],
          },
        ],
      },
      form: {
        title: 'attributeAdd',
        nav: 'settings',
        blocks: [
          {
            sides: [
              [{ field: 'fieldNameEn', value: w('Width in cm', 'Width in cm') }],
              [{ field: 'fieldNameAr', value: w('العرض بالسنتيمتر', 'العرض بالسنتيمتر') }],
            ],
          },
          {
            choice: 'fieldKind',
            chosen: 'kind',
            at: 'kind',
            options: [
              { at: 'words', label: 'fieldText' },
              { at: 'number', label: 'fieldNumber' },
              { at: 'day', label: 'fieldDate' },
              { at: 'choices', label: 'attributeChoice' },
            ],
          },
          { text: 'fieldKindHelp', quiet: true, unless: 'kind' },
          {
            card: null,
            when: 'kind',
            at: 'match',
            parts: [
              { field: 'attributeMatch', value: w('Free wall in cm', 'الجدار المتاح بالسنتيمتر') },
              {
                choice: 'attributeRule',
                chosen: 'rule',
                options: [
                  { at: 'less', label: 'ruleLess' },
                  { at: 'more', label: 'ruleMore' },
                ],
              },
              { toggle: 'attributeMatters', on: 'matters', at: 'matters' },
              { button: 'attributeSave', main: true, at: 'save' },
            ],
          },
        ],
      },
      offer: {
        title: 'prepareOffer',
        nav: 'inbox',
        blocks: [
          {
            state: ['plain', w('Sara Khaled, free wall: 150 cm', 'سارة خالد، الجدار المتاح: 150 سم')],
            icon: 'user',
          },
          {
            card: 'fitSuits',
            at: 'suits',
            parts: [
              { rows: [{ title: desk, note: w('Width 120 cm', 'العرض 120 سم'), end: { money: 150000 } }] },
            ],
          },
          {
            card: 'fitOut',
            at: 'out',
            parts: [
              { rows: [{ title: bookcase, note: w('Width 180 cm', 'العرض 180 سم'), end: { money: 92000 } }] },
            ],
          },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'An attribute is a fact about your items, such as the width. The owner or a manager of every team adds them.',
          'الخاصية معلومة عن عناصرك، مثل العرض. يضيفها المالك أو من يدير كل الفرق.',
        ),
        look: 'list',
        press: 'add',
        then: { page: 'form' },
      },
      {
        say: w(
          'Name it in both languages and choose what goes in it. You cannot change the kind later.',
          'اكتب اسمها باللغتين واختر ما يُكتب فيها. لا يمكنك تغيير النوع لاحقًا.',
        ),
        look: 'kind',
        press: 'number',
        then: { kind: 'number' },
      },
      {
        say: w(
          'Compare it with a customer field of the same kind. Here an item may be as wide as the wall, or less.',
          'قارنها بحقل عميل من النوع نفسه. هنا يكون عرض العنصر بعرض الجدار أو أقل.',
        ),
        look: 'match',
        press: 'less',
        then: { rule: 'less' },
      },
      {
        say: w(
          'Your team sees at once what fits Sara’s wall. The bookcase is too wide, and the offer says so.',
          'يرى فريقك فورًا ما يناسب جدار سارة. الخزانة أعرض منه، ويوضح العرض ذلك.',
        ),
        look: 'suits',
        show: { page: 'offer' },
      },
      {
        say: w(
          'Do your items run out after a while? Choose the customer date that a purchase has to reach.',
          'هل تنتهي عناصرك بعد مدة؟ اختر تاريخ العميل الذي يجب أن يصل إليه ما يشتريه.',
        ),
        look: 'cover',
        show: { page: 'list', made: true, cover: true },
      },
    ],
    practice: {
      start: { page: 'form' },
      tasks: [
        {
          ask: w('You want to compare widths. Choose the kind.', 'تريد مقارنة العرض. اختر النوع.'),
          press: 'number',
          hint: w('The app can compare a number with a number.', 'يستطيع التطبيق مقارنة رقم برقم.'),
          then: { kind: 'number' },
        },
        {
          ask: w(
            'The furniture must not be wider than the wall. Choose the rule.',
            'يجب ألا يكون الأثاث أعرض من الجدار. اختر القاعدة.',
          ),
          press: 'less',
          hint: w('The customer’s number is the width of the wall.', 'رقم العميل هو عرض الجدار.'),
          then: { rule: 'less' },
        },
        {
          ask: w(
            'An item that is too wide should not suit. Turn that on.',
            'العنصر الأعرض لا يناسب العميل. شغّل ذلك.',
          ),
          press: 'matters',
          hint: w('The switch stands under the rule.', 'المفتاح موجود تحت القاعدة.'),
          then: { matters: true },
        },
        {
          ask: w('Save the attribute.', 'احفظ الخاصية.'),
          press: 'save',
          hint: w('The button stands at the end.', 'الزر موجود في الآخر.'),
          then: { page: 'list', made: true },
        },
        {
          ask: w('Nobody needs the old shelf code. Archive it.', 'لا أحد يحتاج رمز الرف القديم. أرشفه.'),
          press: 'archive',
          hint: w(
            'The values stay safe. The button stands under the list.',
            'تبقى القيم محفوظة. الزر موجود تحت القائمة.',
          ),
          then: { archived: true },
        },
      ],
    },
    real: {
      href: '/settings/attributes',
      stops: [
        {
          at: '{attributes}',
          say: w(
            'The arrows set the order in which your team sees them.',
            'تحدد الأسهم الترتيب الذي يراها به فريقك.',
          ),
          wait: w('The attributes are still loading.', 'ما زالت الخصائص تُحمَّل.'),
        },
        {
          at: '{attributeAdd}',
          say: w('Start with what customers ask about most.', 'ابدأ بأكثر ما يسأل عنه العملاء.'),
          wait: w(
            'You see this button if you manage every team. Others can read the list.',
            'يظهر هذا الزر لمن يدير كل الفرق. ويستطيع غيره قراءة القائمة.',
          ),
        },
        {
          at: '{coverTitle}',
          say: w(
            'Leave this as it is if your items do not run out.',
            'اترك هذا كما هو إذا كانت عناصرك لا تنتهي.',
          ),
          wait: w(
            'It stands under the list, for those who may change it.',
            'يوجد تحت القائمة لمن يحق له التغيير.',
          ),
        },
      ],
    },
  },
  'customer-fields': {
    pages: {
      list: {
        title: 'customerFields',
        nav: 'settings',
        blocks: [
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('Free wall in cm', 'الجدار المتاح بالسنتيمتر'),
                    note: 'fieldNumber',
                    icon: 'dials',
                  },
                  {
                    title: w('Moving date', 'تاريخ الانتقال'),
                    note: 'fieldDate',
                    icon: 'calendar',
                    when: 'made',
                    at: 'moving',
                  },
                  {
                    title: w('Fax number', 'رقم الفاكس'),
                    note: 'fieldText',
                    icon: 'note',
                    unless: 'archived',
                  },
                ],
              },
              {
                line: [
                  { button: 'fieldAdd', icon: 'plus', main: true, at: 'add', unless: 'made' },
                  {
                    button: w('Archive Fax number', 'أرشفة رقم الفاكس'),
                    icon: 'archive',
                    at: 'archive',
                    unless: 'archived',
                  },
                ],
              },
            ],
          },
          {
            card: 'fieldsArchived',
            at: 'archived',
            when: 'archived',
            parts: [
              {
                rows: [
                  {
                    title: w('Fax number', 'رقم الفاكس'),
                    note: w('Customers with a value: 12', 'عملاء لديهم قيمة: 12'),
                    icon: 'archive',
                  },
                ],
              },
              { button: 'fieldRestore', icon: 'undo', at: 'restore' },
            ],
          },
        ],
      },
      form: {
        title: 'fieldAdd',
        nav: 'settings',
        blocks: [
          {
            choice: 'fieldKind',
            chosen: 'kind',
            at: 'kind',
            options: [
              { at: 'words', label: 'fieldText' },
              { at: 'number', label: 'fieldNumber' },
              { at: 'day', label: 'fieldDate' },
              { at: 'choices', label: 'fieldChoice' },
            ],
          },
          { field: 'fieldNameEn', fill: 'name', at: 'name' },
          { toggle: 'fieldMust', on: 'must', note: 'fieldMustHelp', at: 'must' },
          { button: 'fieldSave', main: true, at: 'save' },
        ],
      },
      customer: {
        title: sara,
        nav: 'customers',
        blocks: [
          { message: question, from: 'customer' },
          {
            card: 'customerFields',
            at: 'beside',
            parts: [
              {
                rows: [
                  { title: w('Free wall in cm', 'الجدار المتاح بالسنتيمتر'), end: 150 },
                  { title: w('Moving date', 'تاريخ الانتقال'), end: { date: '2027-03-01' }, at: 'date' },
                ],
              },
            ],
          },
        ],
      },
      file: {
        title: 'importTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'importChanges',
            at: 'changes',
            unless: 'filled',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Free wall: 140 becomes 150', 'الجدار المتاح: من 140 إلى 150'),
                  },
                  {
                    title: karim,
                    person: true,
                    note: w('Free wall: empty becomes 90', 'الجدار المتاح: من فارغ إلى 90'),
                  },
                ],
              },
              { button: 'importSave', main: true, at: 'import' },
            ],
          },
          {
            state: ['good', w('Customers changed: 2', 'عملاء تغيرت بياناتهم: 2')],
            icon: 'check',
            when: 'filled',
            at: 'filled',
          },
        ],
      },
    },
    start: { page: 'customer' },
    scenes: [
      {
        say: w(
          'What one person asked, everyone can read. These answers stand beside every chat with the customer.',
          'ما سأل عنه واحد يقرؤه الجميع. تظهر هذه الإجابات بجانب كل محادثة مع العميل.',
        ),
        look: 'beside',
      },
      {
        say: w(
          'The owner or a manager of every team adds a field. Its kind stays fixed, so choose it with care.',
          'يضيف الحقل المالك أو من يدير كل الفرق. ولا يتغير نوعه بعد ذلك، فاختره بعناية.',
        ),
        look: 'kind',
        show: { page: 'form', name: w('Moving date', 'Moving date') },
        press: 'day',
        then: { kind: 'day' },
      },
      {
        say: w(
          'While a required field is empty, nobody can save that customer’s details. Require few of them.',
          'لا يستطيع أحد حفظ بيانات العميل وفيها حقل مطلوب فارغ. اجعل الحقول المطلوبة قليلة.',
        ),
        look: 'must',
        press: 'must',
        then: { must: true },
      },
      {
        say: w(
          'Archive a field you no longer use. The answers are kept, and restoring brings them back.',
          'أرشف الحقل الذي لم تعد تستخدمه. تبقى الإجابات محفوظة وتعود عند استعادته.',
        ),
        look: 'archive',
        show: { page: 'list', made: true },
        press: 'archive',
        then: { archived: true },
      },
      {
        say: w(
          'The owner can fill many customers from a file. A filled cell writes over what is there now.',
          'يستطيع المالك ملء بيانات عملاء كثيرين من ملف. الخلية المملوءة تكتب فوق الموجود الآن.',
        ),
        look: 'changes',
        show: { page: 'file' },
        press: 'import',
        then: { filled: true },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Customers tell you when they move house. Make a place for that.',
            'يخبرك العملاء بموعد انتقالهم إلى بيت جديد. خصص مكانًا لذلك.',
          ),
          press: 'add',
          hint: w('You need one more field.', 'تحتاج إلى حقل آخر.'),
          then: { page: 'form' },
        },
        {
          ask: w('Choose what goes in it.', 'اختر ما يُكتب فيه.'),
          press: 'day',
          hint: w('They move on a certain day.', 'ينتقلون في يوم محدد.'),
          then: { kind: 'day' },
        },
        {
          ask: w('Give the field a name and save it.', 'أعطِ الحقل اسمًا واحفظه.'),
          press: 'save',
          into: 'name',
          writes: w('Write a name first, such as Moving date.', 'اكتب اسمًا أولًا، مثل Moving date.'),
          hint: w('The button stands at the end.', 'الزر موجود في الآخر.'),
          then: { page: 'list', made: true, archived: true },
        },
        {
          ask: w('Somebody archived the fax numbers. Bring them back.', 'أرشف أحدهم أرقام الفاكس. أعدها.'),
          press: 'restore',
          hint: w('Look under “{fieldsArchived}”.', 'انظر تحت «{fieldsArchived}».'),
          then: { archived: false },
        },
      ],
    },
    real: {
      href: '/settings/fields',
      stops: [
        {
          at: '{customerFields}',
          say: w(
            'Your team fills these in for each customer. The arrows on a field change the order.',
            'يملأ فريقك هذه الحقول لكل عميل. تغيّر الأسهم على الحقل ترتيبه.',
          ),
          wait: w('The fields are still loading.', 'ما زالت الحقول تُحمَّل.'),
        },
        {
          at: '{fieldAdd}',
          say: w('Add what your team keeps asking for.', 'أضف ما يتكرر سؤال فريقك عنه.'),
          wait: w(
            'You see this button if you manage every team. Others can read the list.',
            'يظهر هذا الزر لمن يدير كل الفرق. ويستطيع غيره قراءة القائمة.',
          ),
        },
        {
          at: '{importTitle}',
          say: w(
            'Up to 500 customers who are here already. Labels in the file replace the ones they have.',
            'حتى 500 عميل موجودين هنا بالفعل. تحل تصنيفات الملف محل تصنيفاتهم.',
          ),
          wait: w('Only the owner and an admin have this.', 'هذا للمالك ونائبه فقط.'),
        },
      ],
    },
  },
  'set-labels': {
    pages: {
      list: {
        title: 'labels',
        nav: 'settings',
        blocks: [
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: label.wholesale,
                    note: w('Customers with it: 24', 'عملاء لديهم هذا التصنيف: 24'),
                    icon: 'tag',
                  },
                  {
                    title: label.parts,
                    note: w('Customers with it: 7', 'عملاء لديهم هذا التصنيف: 7'),
                    icon: 'tag',
                  },
                  {
                    title: label.gift,
                    note: w('Customers with it: 0', 'عملاء لديهم هذا التصنيف: 0'),
                    icon: 'tag',
                    when: 'made',
                    at: 'new',
                  },
                  {
                    title: label.old,
                    note: w('Customers with it: 2', 'عملاء لديهم هذا التصنيف: 2'),
                    icon: 'tag',
                    unless: 'archived',
                    at: 'old',
                  },
                ],
              },
              {
                line: [
                  { button: 'labelAdd', icon: 'plus', main: true, at: 'add', unless: 'made' },
                  {
                    button: w('Archive Spring fair', 'أرشفة معرض الربيع'),
                    icon: 'archive',
                    at: 'archive',
                    unless: 'archived',
                  },
                ],
              },
            ],
          },
          {
            card: 'labelsArchived',
            when: 'archived',
            at: 'archived',
            parts: [
              { rows: [{ title: label.old, icon: 'archive' }] },
              { button: 'fieldRestore', icon: 'undo', at: 'restore' },
            ],
          },
        ],
      },
      form: {
        title: 'labelAdd',
        nav: 'settings',
        blocks: [
          { field: 'name', fill: 'name', at: 'name' },
          {
            choice: 'labelSuggested',
            chosen: 'colour',
            at: 'colours',
            options: [
              { at: 'green', label: w('Green', 'أخضر') },
              { at: 'red', label: w('Red', 'أحمر') },
              { at: 'grey', label: w('Grey', 'رمادي') },
            ],
          },
          {
            card: 'lightPreview',
            at: 'preview',
            parts: [
              { state: ['plain', { from: 'name' }], icon: 'tag', unless: 'tinted' },
              { state: ['good', { from: 'name' }], icon: 'tag', when: 'tinted' },
            ],
          },
          { button: 'labelSave', main: true, at: 'save' },
        ],
      },
      customer: {
        title: karim,
        nav: 'customers',
        blocks: [
          {
            card: 'labels',
            at: 'on-customer',
            parts: [
              {
                line: [
                  { state: ['plain', label.wholesale], icon: 'tag' },
                  { state: ['good', label.gift], icon: 'tag', when: 'put' },
                ],
              },
              { button: label.gift, icon: 'plus', at: 'put', unless: 'put' },
            ],
          },
          { rows: [{ title: lamp, note: 'offered', end: { money: 32000 } }] },
        ],
      },
    },
    start: { page: 'list' },
    scenes: [
      {
        say: w(
          'A label is a short name on a customer, so that you find them again. It changes no offer and no payment.',
          'التصنيف اسم قصير يوضع على العميل لتجده من جديد. لا يغيّر عرضًا ولا دفعة.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Each line says how many customers have it. Archive a label that nobody needs now.',
          'يبيّن كل سطر عدد العملاء الذين لديهم التصنيف. أرشف ما لم يعد يحتاج إليه أحد.',
        ),
        look: 'old',
        press: 'archive',
        then: { archived: true },
      },
      {
        say: w(
          'It is gone from every customer, but not lost. Restore it, and the same customers have it again.',
          'اختفى عن كل العملاء لكنه لم يُفقد. استعده، فيعود إلى العملاء أنفسهم.',
        ),
        look: 'archived',
        press: 'restore',
        then: { archived: false },
      },
      {
        say: w(
          'The owner or a manager of every team adds a label. Choose a colour that your team knows at a glance.',
          'يضيف التصنيف المالك أو من يدير كل الفرق. اختر لونًا يعرفه فريقك من نظرة.',
        ),
        look: 'colours',
        show: { page: 'form', name: label.gift },
        press: 'green',
        then: { colour: 'green', tinted: true },
      },
      {
        say: w(
          'Your team puts it on a customer with one press. Then you can filter the list by it.',
          'يضعه فريقك على العميل بضغطة واحدة. بعدها يمكنك تصفية القائمة به.',
        ),
        look: 'on-customer',
        show: { page: 'customer' },
        press: 'put',
        then: { put: true },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'The spring fair is over. Take its label out of the list.',
            'انتهى معرض الربيع. أزل تصنيفه من القائمة.',
          ),
          press: 'archive',
          hint: w('Archiving keeps it for later.', 'الأرشفة تحفظه لوقت لاحق.'),
          then: { archived: true },
        },
        {
          ask: w('Make a label for people who buy gifts.', 'أنشئ تصنيفًا لمن يشترون الهدايا.'),
          press: 'add',
          hint: w('The button stands under the list.', 'الزر موجود تحت القائمة.'),
          then: { page: 'form' },
        },
        {
          ask: w('Make it green.', 'اجعله أخضر.'),
          press: 'green',
          hint: w('Look under “{labelSuggested}”.', 'انظر تحت «{labelSuggested}».'),
          then: { colour: 'green', tinted: true },
        },
        {
          ask: w('Write a short name and save.', 'اكتب اسمًا قصيرًا واحفظ.'),
          press: 'save',
          into: 'name',
          writes: w('Write a name first, such as Gift buyer.', 'اكتب اسمًا أولًا، مثل يشتري هدايا.'),
          hint: w('The button stands at the end.', 'الزر موجود في الآخر.'),
          then: { page: 'list', made: true },
        },
      ],
    },
    real: {
      href: '/settings/labels',
      stops: [
        {
          at: '{labels}',
          say: w(
            'Read the numbers first. Two labels for the same thing split your customers.',
            'اقرأ الأعداد أولًا. وجود تصنيفين للشيء نفسه يفرّق عملاءك بينهما.',
          ),
          wait: w('The labels are still loading.', 'ما زالت التصنيفات تُحمَّل.'),
        },
        {
          at: '{labelAdd}',
          say: w('Everybody can use the new label at once.', 'يستطيع الجميع استخدام التصنيف الجديد فورًا.'),
          wait: w(
            'You see this button if you manage every team. Others can read the list.',
            'يظهر هذا الزر لمن يدير كل الفرق. ويستطيع غيره قراءة القائمة.',
          ),
        },
      ],
    },
  },
  'set-stages': {
    pages: {
      stages: {
        title: 'stagesTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'stagesOpen',
            at: 'open',
            parts: [
              {
                rows: [
                  { title: 'new', icon: 'steps' },
                  {
                    title: firstCall,
                    note: w('Next step: Call within a day', 'الخطوة التالية: اتصل خلال يوم'),
                    icon: 'steps',
                    when: 'early',
                    at: 'call',
                  },
                  { title: 'interested', icon: 'steps', unless: 'hidden', at: 'interested' },
                  {
                    title: firstCall,
                    note: w('Next step: Call within a day', 'الخطوة التالية: اتصل خلال يوم'),
                    icon: 'steps',
                    when: 'late',
                    at: 'call',
                  },
                  { title: 'offered', icon: 'steps' },
                ],
              },
              {
                line: [
                  { button: 'stageAdd', icon: 'plus', at: 'add', unless: 'made' },
                  { button: w('Up: First call', 'لأعلى: مكالمة أولى'), icon: 'up', at: 'up', when: 'late' },
                  {
                    button: w('Hide: Interested', 'إخفاء: مهتم'),
                    at: 'hide',
                    when: 'early',
                    unless: 'hidden',
                  },
                ],
              },
            ],
          },
          {
            card: 'stagesHidden',
            when: 'hidden',
            at: 'hidden',
            parts: [{ rows: [{ title: 'interested', icon: 'steps' }] }, { button: 'stageShow' }],
          },
          {
            ask: w('Hide Interested', 'إخفاء مهتم'),
            when: 'asking',
            at: 'asking',
            parts: [
              {
                text: w(
                  'Opportunities in this stage now: 6. Choose where they go.',
                  'الفرص في هذه المرحلة الآن: 6. اختر إلى أين تنتقل.',
                ),
              },
              {
                choice: 'stageGoesTo',
                chosen: 'to',
                options: [
                  { at: 'to-new', label: 'new' },
                  { at: 'to-call', label: firstCall },
                ],
              },
              { button: 'stageHide', danger: true, at: 'hide-now', when: 'to' },
            ],
          },
        ],
      },
      form: {
        title: 'stageAdd',
        nav: 'settings',
        blocks: [
          {
            choice: 'stageAddKind',
            chosen: 'kind',
            at: 'kind',
            options: [
              { at: 'like-new', label: 'new' },
              { at: 'like-interested', label: 'interested' },
              { at: 'like-offered', label: 'offered' },
            ],
          },
          { field: 'stageNameEn', fill: 'name', at: 'name' },
          { field: 'stageNextEn', value: w('Call within a day', 'Call within a day') },
          { button: 'stageAdd', main: true, at: 'save' },
        ],
      },
      board: {
        title: 'sales',
        nav: 'sales',
        blocks: [
          {
            at: 'board',
            board: [
              { title: 'new', cards: [{ title: karim, person: true, at: 'karim', unless: 'moved' }] },
              {
                title: firstCall,
                cards: [
                  { title: sara, person: true },
                  { title: karim, person: true, when: 'moved' },
                ],
              },
            ],
          },
          {
            card: 'paidStage',
            parts: [
              { rows: [{ title: w('Mona Samir', 'منى سمير'), person: true, state: ['good', 'payAlready'] }] },
            ],
          },
        ],
      },
    },
    start: { page: 'form', name: w('First call', 'First call') },
    scenes: [
      {
        say: w(
          'The owner or a manager of every team shapes the stages. “{stageAddKind}” cannot change later.',
          'يرتب المراحل المالك أو من يدير كل الفرق. لا يمكن تغيير «{stageAddKind}» لاحقًا.',
        ),
        look: 'kind',
        press: 'like-interested',
        then: { kind: 'like-interested' },
      },
      {
        say: w(
          'Use the words your team says. Whoever handles the sale also reads the next step you write.',
          'استخدم كلمات فريقك. ومن يتولى البيعة يقرأ أيضًا الخطوة التالية التي تكتبها.',
        ),
        look: 'name',
        press: 'save',
        then: { page: 'stages', made: true, late: true },
      },
      {
        say: w(
          'Move the new stage to its place. The board of the whole team changes with it.',
          'انقل المرحلة الجديدة إلى مكانها. تتغير لوحة الفريق كله معها.',
        ),
        look: 'call',
        press: 'up',
        then: { late: false, early: true },
      },
      {
        say: w(
          'Your team moves sales between open stages. Only a confirmed payment brings one to “{paidStage}”.',
          'ينقل فريقك الفرص بين المراحل المفتوحة. ولا يصل بها إلى «{paidStage}» إلا دفع مؤكد.',
        ),
        look: 'board',
        show: { page: 'board' },
        press: 'karim',
        then: { moved: true },
      },
      {
        say: w(
          'You can hide an open stage. First say where its sales go. They do not come back when you show it again.',
          'يمكنك إخفاء مرحلة مفتوحة. حدد أولًا إلى أين تنتقل فرصها. ولن ترجع إليها عند إظهارها.',
        ),
        look: 'hide',
        show: { page: 'stages' },
        press: 'hide',
        then: { asking: true },
      },
    ],
    practice: {
      start: { page: 'form', kind: 'like-interested' },
      tasks: [
        {
          ask: w('Name the new stage and add it.', 'سمِّ المرحلة الجديدة وأضفها.'),
          press: 'save',
          into: 'name',
          writes: w('Write a name first, such as First call.', 'اكتب اسمًا أولًا، مثل First call.'),
          hint: w('The button stands at the end.', 'الزر موجود في الآخر.'),
          then: { page: 'stages', made: true, late: true },
        },
        {
          ask: w(
            'You call before a customer is interested. Move the call up.',
            'أنت تتصل قبل أن يهتم العميل. انقل المكالمة لأعلى.',
          ),
          press: 'up',
          hint: w('The button has an arrow.', 'على الزر سهم.'),
          then: { late: false, early: true },
        },
        {
          ask: w('Your team does not use “{interested}”. Hide it.', 'لا يستخدم فريقك «{interested}». أخفها.'),
          press: 'hide',
          hint: w('The button stands under the stages.', 'الزر موجود تحت المراحل.'),
          then: { asking: true },
        },
        {
          ask: w('Send its six sales to the first call.', 'انقل فرصها الست إلى المكالمة الأولى.'),
          press: 'to-call',
          hint: w('Look under “{stageGoesTo}”.', 'انظر تحت «{stageGoesTo}».'),
          then: { to: 'to-call' },
        },
        {
          ask: w('Now hide the stage.', 'أخفِ المرحلة الآن.'),
          press: 'hide-now',
          hint: w('The button stands under your choice.', 'الزر موجود تحت اختيارك.'),
          then: { asking: false, hidden: true },
        },
      ],
    },
    real: {
      href: '/settings/stages',
      stops: [
        {
          at: '{stagesOpen}',
          say: w(
            'Your team chooses among these. Saved filters and broadcasts find nothing in a hidden stage.',
            'يختار فريقك من هذه المراحل. لا تجد الفلاتر المحفوظة والرسائل الجماعية شيئًا في مرحلة مخفية.',
          ),
          wait: w('The stages are still loading.', 'ما زالت المراحل تُحمَّل.'),
        },
        {
          at: '{stageAdd}',
          say: w(
            'Add a stage only where somebody has to do something new.',
            'أضف مرحلة فقط حيث يبدأ عمل جديد.',
          ),
          wait: w(
            'You see this button if you manage every team. Others can read the stages.',
            'يظهر هذا الزر لمن يدير كل الفرق. ويستطيع غيره قراءة المراحل.',
          ),
        },
        {
          at: '{stagesClosed}',
          say: w('Here you can change the words, not the order.', 'يمكنك هنا تغيير الكلمات دون الترتيب.'),
          wait: w('They stand under the open stages.', 'توجد تحت المراحل المفتوحة.'),
        },
      ],
    },
  },
  'case-categories': {
    pages: {
      list: {
        title: 'categoriesTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'categoriesUsed',
            at: 'list',
            parts: [
              {
                rows: [
                  { title: damaged, icon: 'flag', at: 'damaged' },
                  { title: wrongItem, icon: 'flag', when: 'made', at: 'new' },
                  { title: w('Delivery', 'التسليم'), note: 'categoriesLate', icon: 'clock', at: 'late' },
                  { title: w('Sign-in', 'تسجيل الدخول'), icon: 'flag', unless: 'hidden', at: 'sign-in' },
                ],
              },
              {
                line: [
                  { button: 'categoryAdd', icon: 'plus', at: 'add', unless: 'made' },
                  { button: w('Hide: Sign-in', 'إخفاء: تسجيل الدخول'), at: 'hide', unless: 'hidden' },
                ],
              },
            ],
          },
          {
            card: 'categoriesHidden',
            when: 'hidden',
            at: 'hidden',
            parts: [
              { rows: [{ title: w('Sign-in', 'تسجيل الدخول'), icon: 'flag' }] },
              { button: 'stageShow', at: 'show' },
            ],
          },
        ],
      },
      form: {
        title: 'categoryAdd',
        nav: 'settings',
        blocks: [
          { field: 'stageNameEn', fill: 'name', at: 'name' },
          { field: 'stageNameAr', value: w('أُرسل عنصر خاطئ', 'أُرسل عنصر خاطئ') },
          { button: 'categoryAdd', main: true, at: 'save' },
        ],
      },
      open: {
        title: 'caseOpen',
        nav: 'inbox',
        blocks: [
          {
            message: w('The lamp came with a broken foot.', 'وصل المصباح وقاعدته مكسورة.'),
            from: 'customer',
          },
          {
            choice: 'caseAbout',
            chosen: 'about',
            at: 'about',
            options: [
              { at: 'pick-damaged', label: damaged },
              { at: 'pick-delivery', label: w('Delivery', 'التسليم') },
              { at: 'pick-sign-in', label: w('Sign-in', 'تسجيل الدخول') },
            ],
          },
        ],
      },
      cases: {
        title: 'cases',
        nav: 'tasks',
        blocks: [
          {
            card: 'casesOpen',
            at: 'cases',
            parts: [
              {
                rows: [
                  { title: damaged, note: sara, icon: 'flag' },
                  { title: damaged, note: karim, icon: 'flag' },
                  { title: w('Delivery', 'التسليم'), note: w('Mona Samir', 'منى سمير'), icon: 'clock' },
                  { title: damaged, note: w('Hana Nabil', 'هناء نبيل'), icon: 'flag' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'open' },
    scenes: [
      {
        say: w(
          'Whoever opens a case picks what the customer needs help with. These choices come from Settings.',
          'من يفتح حالة يختار ما يحتاج العميل إلى المساعدة فيه. تأتي هذه الاختيارات من الإعدادات.',
        ),
        look: 'about',
        press: 'pick-damaged',
        then: { about: 'pick-damaged' },
      },
      {
        say: w(
          'Each open case carries its category. The same words three times show you what to mend.',
          'تحمل كل حالة مفتوحة فئتها. إذا تكررت الكلمات نفسها ثلاث مرات، عرفت ما يجب إصلاحه.',
        ),
        look: 'cases',
        show: { page: 'cases' },
      },
      {
        say: w(
          'The owner or a manager of every team adds a category, with a name in both languages.',
          'يضيف الفئة المالك أو من يدير كل الفرق، ولها اسم باللغتين.',
        ),
        look: 'name',
        show: { page: 'form', name: w('Wrong item sent', 'Wrong item sent') },
        press: 'save',
        then: { page: 'list', made: true },
      },
      {
        say: w(
          'One category fills by itself. When a paid order is late, the app opens a case there.',
          'هناك فئة تمتلئ وحدها. عندما يتأخر طلب مدفوع، يفتح التطبيق حالة فيها.',
        ),
        look: 'late',
      },
      {
        say: w(
          'Hide a category you no longer need. Older cases keep it. At least one has to stay.',
          'أخفِ الفئة التي لم تعد تحتاج إليها. تحتفظ بها الحالات القديمة. ويجب أن تبقى فئة واحدة على الأقل.',
        ),
        look: 'hide',
        press: 'hide',
        then: { hidden: true },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Customers keep getting the wrong item. Make a category for it.',
            'يتكرر وصول عنصر خاطئ إلى العملاء. أنشئ فئة لذلك.',
          ),
          press: 'add',
          hint: w('The button stands under the list.', 'الزر موجود تحت القائمة.'),
          then: { page: 'form' },
        },
        {
          ask: w('Write its name and add it.', 'اكتب اسمها وأضفها.'),
          press: 'save',
          into: 'name',
          writes: w('Write a name first, such as Wrong item.', 'اكتب اسمًا أولًا، مثل Wrong item.'),
          hint: w('The button stands under the names.', 'الزر موجود تحت الأسماء.'),
          then: { page: 'list', made: true },
        },
        {
          ask: w('Noor Home has no accounts. Hide “Sign-in”.', 'ليس لدى نور هوم حسابات. أخفِ «تسجيل الدخول».'),
          press: 'hide',
          hint: w('The button names the category.', 'اسم الفئة مكتوب على الزر.'),
          then: { hidden: true },
        },
      ],
    },
    real: {
      href: '/settings/cases',
      stops: [
        {
          at: '{categoriesUsed}',
          say: w(
            'Your team chooses among these. “{stageHide}” works at once. “{stageShow}” brings a category back.',
            'يختار فريقك من هذه الفئات. يعمل «{stageHide}» فورًا، ويعيد «{stageShow}» الفئة إلى مكانها.',
          ),
          wait: w('The categories are still loading.', 'ما زالت الفئات تُحمَّل.'),
        },
        {
          at: '{categoryAdd}',
          say: w('Add the problem you heard twice this week.', 'أضف المشكلة التي سمعتها مرتين هذا الأسبوع.'),
          wait: w(
            'You see this button if you manage every team. Others can read the list.',
            'يظهر هذا الزر لمن يدير كل الفرق. ويستطيع غيره قراءة القائمة.',
          ),
        },
      ],
    },
  },
  rates: {
    pages: {
      overview: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            card: w('All currencies in USD', 'كل العملات محسوبة بـ USD'),
            at: 'total',
            parts: [
              {
                figures: [
                  { label: 'repReceipts', value: w('1,000.00 USD', '1,000.00 USD'), when: 'none' },
                  { label: 'repReceipts', value: w('1,540.00 USD', '1,540.00 USD'), unless: 'none' },
                ],
              },
              { text: 'repNoRateHelp', quiet: true, when: 'none' },
            ],
          },
          {
            bars: [
              {
                label: w('Paid in dollars', 'مدفوع بالدولار'),
                value: w('1,000.00 USD', '1,000.00 USD'),
                size: 1,
              },
              {
                label: w('Paid in euros', 'مدفوع باليورو'),
                value: w('500.00 EUR', '500.00 EUR'),
                size: 0.54,
                at: 'euros',
              },
            ],
          },
        ],
      },
      rates: {
        title: 'ratesTitle',
        nav: 'settings',
        blocks: [
          {
            card: w('EUR', 'EUR'),
            at: 'list',
            parts: [
              {
                text: w(
                  'Set a rate for EUR. Combined totals leave it out until then.',
                  'حدد سعرًا لليورو. لا يشمله الإجمالي الموحد حتى ذلك الحين.',
                ),
                when: 'none',
              },
              {
                rows: [
                  {
                    title: euro('11.0'),
                    note: w('From 5 March, set by Huda', 'من 5 مارس، حددته هدى'),
                    state: ['good', 'ratesNow'],
                    when: 'slip',
                    at: 'slip',
                  },
                  {
                    title: euro('1.10'),
                    note: w('From 1 March, set by Huda', 'من 1 مارس، حددته هدى'),
                    when: 'slip',
                  },
                  {
                    title: euro('1.10'),
                    note: w('From 1 March, set by Huda', 'من 1 مارس، حددته هدى'),
                    state: ['good', 'ratesNow'],
                    when: 'rate',
                    at: 'now',
                  },
                  {
                    title: euro('1.08'),
                    note: w('From 1 January, set by Huda', 'من 1 يناير، حددته هدى'),
                    state: ['good', 'ratesNow'],
                    when: 'first',
                  },
                  {
                    title: euro('1.08'),
                    note: w('From 1 January, set by Huda', 'من 1 يناير، حددته هدى'),
                    when: 'past',
                    at: 'older',
                  },
                ],
              },
              {
                line: [
                  { button: 'ratesAdd', icon: 'plus', main: true, at: 'add', unless: 'slip' },
                  {
                    button: w('Remove: 1 EUR = 11.0 USD', 'إزالة: \u20681 EUR = 11.0 USD\u2069'),
                    icon: 'trash',
                    at: 'remove',
                    when: 'slip',
                  },
                ],
              },
            ],
          },
          {
            ask: euro('11.0'),
            when: 'asking',
            at: 'asking',
            parts: [
              {
                line: [
                  { button: 'remove', danger: true, at: 'remove-now' },
                  { button: 'cancel', at: 'cancel' },
                ],
              },
            ],
          },
        ],
      },
      form: {
        title: 'ratesAdd',
        nav: 'settings',
        blocks: [
          {
            choice: 'repCurrency',
            chosen: 'currency',
            at: 'currency',
            options: [
              { at: 'gbp', label: w('GBP', 'GBP') },
              { at: 'eur', label: w('EUR', 'EUR') },
            ],
          },
          { field: 'ratesFrom', value: { date: '2027-01-01' }, when: 'none' },
          { field: 'ratesFrom', value: { date: '2027-03-01' }, unless: 'none' },
          { field: w('Worth of 1 in USD', 'قيمة الوحدة بـ USD'), fill: 'worth', at: 'worth' },
          { button: 'ratesSave', main: true, at: 'save' },
        ],
      },
    },
    start: { page: 'overview', none: true },
    scenes: [
      {
        say: w(
          'You were paid in dollars and in euros. Without a rate, the combined total leaves the euros out.',
          'وصلتك مدفوعات بالدولار واليورو. بلا سعر صرف لا يشمل الإجمالي الموحد اليورو.',
        ),
        look: 'total',
      },
      {
        say: w(
          'The owner sets the rate. A manager can read it here and tell the owner when one is missing.',
          'يحدد المالك السعر. ويستطيع المدير قراءته هنا وإخبار المالك إذا كان ناقصًا.',
        ),
        look: 'list',
        show: { page: 'rates' },
        press: 'add',
        then: { page: 'form', currency: 'eur' },
      },
      {
        say: w(
          'Write what 1 euro is worth in your own currency, and the day it starts.',
          'اكتب قيمة اليورو الواحد بعملتك واليوم الذي يبدأ فيه السعر.',
        ),
        look: 'worth',
        show: { worth: w('1.08', '1.08') },
        press: 'save',
        then: { page: 'rates', none: false, first: true },
      },
      {
        say: w(
          'Now the euros are in the total. The app never fetches a rate, so set a new one when it moves.',
          'صار اليورو ضمن الإجمالي. لا يجلب التطبيق الأسعار بنفسه، فحدد سعرًا جديدًا عندما يتغير.',
        ),
        look: 'total',
        show: { page: 'overview' },
      },
      {
        say: w(
          'A rate counts from its day until the next one. Sales from January keep the rate of January.',
          'يسري السعر من يومه حتى السعر التالي. تبقى مبيعات يناير بسعر يناير.',
        ),
        look: 'older',
        show: { page: 'rates', first: false, past: true, rate: true },
      },
    ],
    practice: {
      start: { page: 'rates', first: true },
      tasks: [
        {
          ask: w('Take the place of the owner. Start a new rate.', 'تصرّف كأنك المالك. ابدأ سعرًا جديدًا.'),
          press: 'add',
          hint: w('The button stands under the rates.', 'الزر موجود تحت الأسعار.'),
          then: { page: 'form' },
        },
        {
          ask: w('Your customers paid in euros. Choose the currency.', 'دفع عملاؤك باليورو. اختر العملة.'),
          press: 'eur',
          hint: w('The short name of the euro is EUR.', 'الاسم المختصر لليورو هو EUR.'),
          then: { currency: 'eur' },
        },
        {
          ask: w(
            'One euro is worth 1.10 dollars. Write it and save.',
            'اليورو الواحد يساوي 1.10 دولار. اكتبه واحفظ.',
          ),
          press: 'save',
          into: 'worth',
          writes: w('Write 1.10 first.', 'اكتب 1.10 أولًا.'),
          hint: w('The button stands at the end.', 'الزر موجود في الآخر.'),
          then: { page: 'rates', first: false, past: true, slip: true },
        },
        {
          ask: w(
            'Huda once typed 11.0 by mistake. Remove that rate.',
            'كتبت هدى 11.0 بالخطأ. أزل هذا السعر.',
          ),
          press: 'remove',
          hint: w('The button names the rate.', 'السعر مكتوب على الزر.'),
          then: { asking: true },
        },
        {
          ask: w('Answer the question.', 'أجب عن السؤال.'),
          press: 'remove-now',
          hint: w('Yes, this rate has to go.', 'نعم، يجب أن يُزال هذا السعر.'),
          then: { asking: false, slip: false, rate: true },
        },
      ],
    },
    real: {
      href: '/settings/rates',
      stops: [
        {
          at: '{ratesTitle}',
          say: w(
            'If all your money is in one currency, you need nothing here.',
            'إذا كانت كل مبالغك بعملة واحدة، فلا تحتاج إلى شيء هنا.',
          ),
          wait: w('The rates are still loading.', 'ما زالت الأسعار تُحمَّل.'),
        },
        {
          at: '{ratesAdd}',
          say: w(
            'A new rate changes the combined totals from its day on.',
            'يغيّر السعر الجديد الإجمالي الموحد ابتداءً من يومه.',
          ),
          wait: w(
            'Only the owner and an admin have this button. You can read the rates.',
            'هذا الزر للمالك ونائبه فقط. يمكنك قراءة الأسعار.',
          ),
        },
      ],
    },
  },
  alerts: {
    pages: {
      alerts: {
        title: 'alertsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'alertsWatched',
            at: 'watched',
            parts: [
              {
                rows: [
                  { title: 'trouble_channel', state: ['bad', 'alertsOpen'], when: 'broken', at: 'broken' },
                  { title: 'trouble_channel', state: ['good', 'alertsFine'], unless: 'broken' },
                  { title: 'trouble_sending', state: ['good', 'alertsFine'] },
                  { title: 'trouble_ai', state: ['good', 'alertsFine'] },
                ],
              },
              { button: 'alertsGo', main: true, at: 'go', when: 'broken' },
            ],
          },
          {
            card: null,
            at: 'who',
            parts: [
              {
                choice: 'alertsContact',
                chosen: 'who',
                at: 'contact',
                options: [
                  { at: 'owners', label: 'alertsOwners' },
                  { at: 'lina', label: lina },
                ],
              },
              { toggle: 'alertsLate', on: 'late', at: 'late' },
              { field: 'alertsLateCount', value: 20, when: 'late', at: 'count' },
              { button: 'alertsSave', main: true, at: 'save' },
              savedLine,
            ],
          },
        ],
      },
      phone: {
        title: w('Lina’s phone', 'هاتف لينا'),
        frame: 'phone',
        blocks: [
          {
            card: w('Noor Home', 'نور هوم'),
            at: 'start',
            parts: [
              { state: ['bad', 'trouble_channel'], icon: 'alert' },
              { text: 'trouble_channel_help', quiet: true },
            ],
          },
          { text: 'alertsPhone', quiet: true, at: 'how' },
        ],
      },
      channel: {
        title: 'channelsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'groupWhatsapp',
            end: ['bad', 'settingsAttention'],
            at: 'whatsapp',
            parts: [{ text: 'trouble_channel_help' }],
          },
        ],
      },
    },
    start: { page: 'alerts', who: 'owners' },
    scenes: [
      {
        say: w(
          'The app watches these things for you day and night. “{alertsFine}” means that they work.',
          'يراقب التطبيق هذه الأمور عنك ليلًا ونهارًا. وتعني «{alertsFine}» أنها تعمل.',
        ),
        look: 'watched',
      },
      {
        say: w(
          'Choose who hears of trouble. If you name one person, the other owners hear nothing.',
          'اختر من يصله خبر العطل. إذا حددت شخصًا واحدًا، فلن يصل شيء إلى بقية المالكين.',
        ),
        look: 'contact',
        press: 'lina',
        then: { who: 'lina' },
      },
      {
        say: w(
          'Follow-ups can pile up too. Turn this on and say how many late ones are too many.',
          'قد تتراكم المتابعات أيضًا. شغّل هذا وحدد العدد الذي لا تقبل أن يتجاوزه المتأخر منها.',
        ),
        look: 'late',
        press: 'late',
        then: { late: true },
      },
      {
        say: w(
          'Lina hears it by email, and on her phone if notifications are on there. Once at the start, once at the end.',
          'يصل الخبر إلى لينا بالبريد، وعلى هاتفها إذا كانت الإشعارات مفعّلة فيه. مرة عند البداية ومرة عند الانتهاء.',
        ),
        look: 'start',
        show: { page: 'phone' },
      },
      {
        say: w(
          '“{alertsGo}” opens the page where you can mend it.',
          'يفتح زر «{alertsGo}» الصفحة التي تصلح منها العطل.',
        ),
        look: 'broken',
        show: { page: 'alerts', broken: true },
        press: 'go',
        then: { page: 'channel' },
      },
    ],
    practice: {
      start: { page: 'alerts', who: 'owners', broken: true },
      tasks: [
        {
          ask: w(
            'You travel this week. Let Lina take the alerts.',
            'أنت مسافر هذا الأسبوع. اجعل لينا تستلم التنبيهات.',
          ),
          press: 'lina',
          hint: w('Look under “{alertsContact}”.', 'انظر تحت «{alertsContact}».'),
          then: { who: 'lina' },
        },
        {
          ask: w(
            'She should also hear when follow-ups pile up.',
            'يجب أن يصلها الخبر أيضًا عندما تتراكم المتابعات.',
          ),
          press: 'late',
          hint: w('There is a switch for it.', 'يوجد مفتاح لذلك.'),
          then: { late: true },
        },
        {
          ask: w('Save it.', 'احفظ ذلك.'),
          press: 'save',
          hint: w('The button stands at the end.', 'الزر موجود في الآخر.'),
          then: { saved: true },
        },
        {
          ask: w('Something is open now. Go and mend it.', 'هناك عطل مفتوح الآن. اذهب لإصلاحه.'),
          press: 'go',
          hint: w('Look at the top of the page.', 'انظر إلى أعلى الصفحة.'),
          then: { page: 'channel' },
        },
      ],
    },
    real: {
      href: '/settings/alerts',
      stops: [
        {
          at: '{alertsWatched}',
          say: w('These are the things that can raise an alert.', 'هذه هي الأمور التي تطلق تنبيهًا.'),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{alertsWho}',
          say: w(
            'If the person you choose leaves, the owners take over.',
            'إذا ترك العمل من اخترته، عادت التنبيهات إلى المالكين.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{alertsSave}',
          say: w('Nothing changes until you press this.', 'لا يتغير شيء حتى تضغط هنا.'),
          wait: w('It stands at the end of the form.', 'يوجد في آخر النموذج.'),
        },
      ],
    },
  },
  starter: {
    pages: {
      home: {
        title: 'plStarter',
        nav: 'copy',
        blocks: [
          { text: 'plStarterHelp', quiet: true },
          {
            card: w('Setup for training centres', 'إعداد لمراكز التدريب'),
            parts: [
              {
                rows: [
                  { title: 'plPart_stages', note: w('8 items', '8 عناصر') },
                  { title: 'plPart_replies', note: w('5 items', '5 عناصر') },
                ],
                at: 'what',
                unless: 'added',
              },
              { toggle: 'plPart_replies', on: 'replies', at: 'replies', unless: 'added' },
              { button: 'plStarterTake', main: true, at: 'take', unless: 'added' },
              { button: 'plStarterDismiss', at: 'dismiss', unless: 'added' },
              { state: ['good', w('Added to the business', 'أضيف إلى النشاط')], when: 'added', at: 'done' },
            ],
          },
        ],
      },
    },
    start: { page: 'home', replies: true },
    scenes: [
      {
        say: w(
          'The service may offer ready-made stages, replies or reminders. Nothing is added until you say so.',
          'قد تعرض عليك الخدمة مراحل وردودًا وتذكيرات جاهزة. لا يضاف شيء حتى تأمر.',
        ),
        look: 'what',
      },
      {
        say: w(
          'Choose the parts you want. Leave out the replies if you write your own.',
          'اختر الأجزاء التي تريدها. استبعد الردود إن كنت تكتب ردودك.',
        ),
        look: 'replies',
        press: 'replies',
        then: { replies: false },
      },
      {
        say: w(
          'Add them. What you already have stays, and reminders arrive switched off.',
          'أضفها. يبقى ما لديك كما هو، وتصل التذكيرات متوقفة.',
        ),
        look: 'take',
        press: 'take',
        then: { added: true },
      },
      {
        say: w(
          'Check prices, policies and links in them before you turn on automatic replies.',
          'راجع الأسعار والسياسات والروابط فيها قبل تشغيل الردود التلقائية.',
        ),
        look: 'done',
      },
    ],
    practice: {
      start: { page: 'home', replies: true },
      tasks: [
        {
          ask: w('Leave the replies out.', 'استبعد الردود.'),
          press: 'replies',
          hint: w('Switch off “{plPart_replies}”.', 'أوقف «{plPart_replies}».'),
          then: { replies: false },
        },
        {
          ask: w('Add the rest.', 'أضف الباقي.'),
          press: 'take',
          hint: w('Press “{plStarterTake}”.', 'اضغط «{plStarterTake}».'),
          then: { added: true },
        },
      ],
    },
    real: {
      href: '/settings/starter',
      stops: [
        {
          at: '{plStarter}',
          say: w('Offers from the service appear on this page.', 'تظهر عروض الخدمة في هذه الصفحة.'),
          wait: w('Wait until the page has loaded.', 'انتظر حتى تكتمل الصفحة.'),
        },
      ],
    },
  },
} satisfies Lessons;
