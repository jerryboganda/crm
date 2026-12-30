import { w, type Block, type Lessons, type Stop } from '../content.ts';

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const lamp = w('Oak lamp', 'مصباح بلوط');
const vip = w('VIP', 'عميل مميز');
const wholesale = w('Wholesale', 'جملة');
const numberSara = w('Phone ends in 0182', 'ينتهي الهاتف بـ 0182');

const openCustomer = w(
  'Open any customer in the list. The next step appears as soon as it is open.',
  'افتح أي عميل من القائمة. تظهر الخطوة التالية بمجرد فتحه.',
);
const openChat = w(
  'Open any conversation in the list. The next step appears as soon as it is open.',
  'افتح أي محادثة من القائمة. تظهر الخطوة التالية بمجرد فتحها.',
);
const search: Stop = {
  at: '{searchCustomers}',
  say: w(
    'Type a part of a name, a phone number or an order number here.',
    'اكتب هنا جزءًا من الاسم أو رقم هاتف أو رقم طلب.',
  ),
  wait: w('The customers are still loading.', 'ما زال العملاء يُحمَّلون.'),
};

const marketing = w('Marketing', 'التسويق');
const optedIn = w('Opted in', 'وافق على التواصل');
const optedOut = w('Opted out', 'رفض التواصل');
const consentTitle = w('Outreach consent', 'الموافقة على التواصل');
const consentForm: Block = {
  card: consentTitle,
  at: 'form',
  parts: [
    {
      choice: w('Purpose', 'الغرض'),
      chosen: 'purpose',
      at: 'purposes',
      options: [
        { at: 'marketing', label: marketing },
        { at: 'followup', label: w('Sales follow-up', 'متابعة المبيعات') },
      ],
    },
    {
      choice: w('Confirmed choice', 'الاختيار المؤكد'),
      chosen: 'answer',
      at: 'choices',
      options: [
        { at: 'in', label: optedIn },
        { at: 'out', label: optedOut },
      ],
    },
    { field: w('How was this verified?', 'كيف تم التحقق؟'), fill: 'proof', at: 'proof' },
    { button: w('Record consent', 'تسجيل الموافقة'), main: true, at: 'record' },
  ],
};

export const content = {
  'find-customer': {
    pages: {
      list: {
        title: 'customers',
        nav: 'customers',
        blocks: [
          { field: 'searchShort', fill: 'typed', at: 'search' },
          {
            choice: 'labels',
            chosen: 'label',
            at: 'filter',
            options: [
              { at: 'any', label: 'labelAny' },
              { at: 'vip', label: vip },
            ],
          },
          { button: 'fileExport', icon: 'download', at: 'export', unless: 'exporting' },
          {
            card: 'fileExport',
            at: 'exporting',
            when: 'exporting',
            parts: [
              { text: 'fileShortened', quiet: true },
              { rows: [{ title: 'fileExcel', icon: 'file' }], unless: 'made' },
              { button: 'filePrepare', at: 'prepare', unless: 'made' },
              {
                rows: [
                  {
                    title: 'fileExcel',
                    icon: 'file',
                    state: ['good', w('Ready until tomorrow', 'متاح حتى الغد')],
                  },
                ],
                when: 'made',
                at: 'file',
              },
              { button: 'fileDownload', icon: 'download', when: 'made', at: 'download' },
            ],
          },
          {
            rows: [
              {
                title: sara,
                person: true,
                note: w('Wrote today', 'كتبت اليوم'),
                at: 'sara',
                unless: 'noSara',
              },
              {
                title: karim,
                person: true,
                note: w('Wrote yesterday', 'كتب أمس'),
                at: 'karim',
                unless: 'noKarim',
              },
              {
                title: mona,
                person: true,
                note: w('Wrote on Monday', 'كتبت يوم الاثنين'),
                at: 'mona',
                unless: 'noMona',
              },
            ],
            at: 'list',
          },
        ],
      },
      karim: {
        title: karim,
        nav: 'customers',
        blocks: [
          { button: 'backToCustomers', icon: 'back', at: 'back' },
          {
            card: 'offers',
            at: 'offers',
            parts: [
              {
                rows: [
                  {
                    title: w('Desk', 'مكتب'),
                    note: w('Order 4F7A20C1', 'الطلب 4F7A20C1'),
                    end: { money: 86000 },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'list', label: 'any' },
    scenes: [
      {
        say: w(
          'A customer appears here with their first message. You see the people whose chats you may open.',
          'يظهر العميل هنا مع أول رسالة منه. وترى من يحق لك فتح محادثاتهم.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Type a part of a name or a few digits of a phone number. The list keeps only who fits.',
          'اكتب جزءًا من الاسم أو بضعة أرقام من الهاتف. تُبقي القائمة من يطابق فقط.',
        ),
        show: { typed: '0182', noKarim: true, noMona: true },
        look: 'search',
      },
      {
        say: w(
          'An order number or a payment reference also finds its customer. An email that you typed in yourself does not.',
          'رقم الطلب أو مرجع الدفعة يوصلك أيضًا إلى صاحبه. أما البريد الذي كتبته بنفسك فلا.',
        ),
        show: { typed: '4F7A20C1', noSara: true, noKarim: false },
        look: 'karim',
      },
      {
        say: w(
          'Choose a label to see one kind of customer. “{customersNarrow}” does the same with the fields of your business.',
          'اختر تصنيفًا لترى نوعًا واحدًا من العملاء. ويفعل «{customersNarrow}» مثل ذلك بحقول نشاطك.',
        ),
        show: { typed: undefined, noSara: false, noMona: false },
        look: 'filter',
        press: 'vip',
        then: { label: 'vip', noSara: true, noKarim: true, noMona: false },
      },
      {
        say: w(
          'If you may export, “{fileExport}” makes a file of everyone who fits. You find it under “{filesTitle}” for 24 hours.',
          'إن كان يحق لك التصدير، يجمع «{fileExport}» كل من يطابق في ملف. تجده في «{filesTitle}» لمدة 24 ساعة.',
        ),
        look: 'export',
        press: 'export',
        then: { exporting: true },
      },
    ],
    practice: {
      start: { page: 'list', label: 'any' },
      tasks: [
        {
          ask: w(
            'Karim calls about order 4F7A20C1. Search for it, then open him.',
            'يتصل كريم بخصوص الطلب 4F7A20C1. ابحث عنه ثم افتح صفحة كريم.',
          ),
          press: 'karim',
          into: 'typed',
          writes: w('Write the order number in the search box first.', 'اكتب رقم الطلب في مربع البحث أولًا.'),
          hint: w('Look for Karim Adel in the list.', 'ابحث عن كريم عادل في القائمة.'),
          then: { page: 'karim' },
        },
        {
          ask: w('Go back to all customers.', 'ارجع إلى كل العملاء.'),
          press: 'back',
          hint: w('The button is at the top of the page.', 'الزر في أعلى الصفحة.'),
          then: { page: 'list', typed: undefined },
        },
        {
          ask: w('Show only the customers with the label VIP.', 'اعرض فقط من يحمل تصنيف «عميل مميز».'),
          press: 'vip',
          hint: w('The labels stand under the search box.', 'التصنيفات تحت مربع البحث.'),
          then: { label: 'vip', noSara: true, noKarim: true },
        },
        {
          ask: w(
            'You need these customers in a file. Here you may export, so open the choices.',
            'تحتاج إلى هؤلاء العملاء في ملف. يحق لك التصدير هنا، فافتح الخيارات.',
          ),
          press: 'export',
          hint: w('Look above the names for “{fileExport}”.', 'ابحث عن «{fileExport}» فوق الأسماء.'),
          then: { exporting: true },
        },
        {
          ask: w('Have the Excel file made.', 'اطلب تجهيز ملف Excel.'),
          press: 'prepare',
          hint: w('The button is under the kind of file.', 'الزر تحت نوع الملف.'),
          then: { made: true },
        },
      ],
    },
    real: { href: '/customers', stops: [search] },
  },

  record: {
    pages: {
      record: {
        title: sara,
        nav: 'customers',
        blocks: [
          {
            line: [
              { button: 'openConversation', icon: 'chat', main: true, at: 'open' },
              { button: 'followAdd', icon: 'calendar', at: 'follow' },
            ],
            at: 'actions',
            unless: 'down',
          },
          {
            card: 'offers',
            at: 'offers',
            unless: 'down',
            parts: [{ rows: [{ title: lamp, end: { money: 32000 } }] }, { thread: 'Paid' }],
          },
          {
            card: 'history',
            at: 'history',
            unless: 'tasks',
            parts: [
              {
                rows: [
                  {
                    title: w('Payment confirmed: Oak lamp', 'تأكد الدفع: مصباح بلوط'),
                    icon: 'card',
                    note: { date: '2026-03-04' },
                  },
                  {
                    title: w('Checkout sent: Oak lamp', 'أُرسل رابط الدفع: مصباح بلوط'),
                    icon: 'link',
                    note: { date: '2026-03-02' },
                  },
                ],
              },
            ],
          },
          {
            card: 'otherTasks',
            at: 'tasks',
            when: 'tasks',
            parts: [
              {
                rows: [
                  {
                    title: w('Ask Sara if the lamp arrived', 'اسأل سارة هل وصل المصباح'),
                    icon: 'calendar',
                    note: 'tomorrow',
                    state: ['wait', 'scheduled'],
                    unless: 'moved',
                  },
                  {
                    title: w('Ask Sara if the lamp arrived', 'اسأل سارة هل وصل المصباح'),
                    icon: 'calendar',
                    note: { from: 'why' },
                    end: w('Thursday', 'الخميس'),
                    state: ['wait', 'scheduled'],
                    when: 'moved',
                  },
                ],
              },
              {
                line: [
                  { button: 'done', icon: 'check', at: 'done' },
                  { button: 'reschedule', icon: 'calendar', at: 'move' },
                  { button: 'cancelTask', at: 'drop' },
                ],
                unless: 'busy',
              },
              {
                choice: 'taskHow',
                chosen: 'outcome',
                at: 'outcomes',
                when: 'ending',
                options: [
                  { at: 'reached', label: 'taskReached' },
                  { at: 'silent', label: 'taskNoReply' },
                  { at: 'handled', label: 'taskHandled' },
                ],
              },
              { field: 'newTime', value: w('Thursday, 10:00', 'الخميس 10:00'), when: 'moving' },
              { field: 'taskWhyMove', fill: 'why', at: 'why', when: 'moving' },
              { button: 'moveTaskSave', main: true, at: 'save', when: 'moving' },
            ],
          },
          {
            card: 'conversations',
            at: 'chats',
            when: 'down',
            parts: [
              {
                rows: [
                  {
                    title: w('WhatsApp', 'واتساب'),
                    icon: 'chat',
                    note: w('Thank you', 'شكرًا لكم'),
                    at: 'whatsapp',
                  },
                  {
                    title: 'sourceInstagram',
                    icon: 'chat',
                    note: w('Do you have a smaller one?', 'هل لديكم أصغر منه؟'),
                    at: 'instagram',
                  },
                ],
              },
            ],
          },
        ],
      },
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { button: 'summary', icon: 'history', at: 'summary', unless: 'summed' },
          {
            card: 'summary',
            at: 'short',
            when: 'summed',
            parts: [
              {
                rows: [
                  {
                    title: 'summaryNote',
                    note: w('Wants delivery after 5', 'تريد التوصيل بعد الخامسة'),
                    icon: 'note',
                  },
                  { title: 'heardTitle', note: 'sourceInstagram', icon: 'megaphone' },
                  { title: 'dealNext', note: { date: '2026-03-09' }, icon: 'calendar' },
                ],
              },
            ],
          },
          {
            message: w('Do you have a smaller one?', 'هل لديكم أصغر منه؟'),
            from: 'customer',
            meta: { time: '10:12' },
            unless: 'summed',
          },
        ],
      },
      views: {
        title: 'viewsOfCustomer',
        nav: 'settings',
        blocks: [
          {
            rows: [
              { title: w('Omar', 'عمر'), person: true, note: sara, end: { time: '10:20' } },
              { title: w('Lina', 'لينا'), person: true, note: sara, end: { time: '09:05' } },
            ],
            at: 'views',
          },
        ],
      },
    },
    start: { page: 'record' },
    scenes: [
      {
        say: w(
          'The record starts with the offers and how far each sale has come. From here you open the chat or add a follow-up.',
          'يبدأ السجل بالعروض وإلى أين وصلت كل عملية بيع. ومن هنا تفتح المحادثة أو تضيف متابعة.',
        ),
        look: 'offers',
      },
      {
        say: w(
          'Some follow-ups are about no sale. “{done}” asks what came of it. “{reschedule}” and “{cancelTask}” ask for a reason.',
          'بعض المتابعات لا تخص عملية بيع. يسألك «{done}» عن النتيجة، ويطلب «{reschedule}» و«{cancelTask}» السبب.',
        ),
        show: { down: true, tasks: true },
        look: 'tasks',
        press: 'done',
        then: { busy: true, ending: true },
      },
      {
        say: w(
          '“{history}” lists what happened and when, across all chats. Sara wrote on two channels, so both chats stand under it.',
          'يعرض «{history}» ما حدث ومتى حدث، في كل المحادثات. كتبت سارة عبر قناتين، فتظهر المحادثتان تحته.',
        ),
        show: { tasks: false, busy: false, ending: false },
        look: 'chats',
        press: 'instagram',
        then: { page: 'chat' },
      },
      {
        say: w(
          'Short of time in a chat? “{summary}” shows the last private note, the source and the next follow-up.',
          'هل وقتك ضيق في المحادثة؟ يعرض «{summary}» آخر ملاحظة خاصة والمصدر والمتابعة التالية.',
        ),
        look: 'summary',
        press: 'summary',
        then: { summed: true },
      },
      {
        say: w(
          'The app notes who opens a customer. An owner can read that list, so open only the people you work with.',
          'يسجّل التطبيق من يفتح صفحة العميل. ويستطيع المالك قراءة ذلك، فافتح من تعمل معهم فقط.',
        ),
        show: { page: 'views' },
        look: 'views',
      },
    ],
    practice: {
      start: { page: 'record', down: true, tasks: true },
      tasks: [
        {
          ask: w(
            'The lamp comes two days later. Move the follow-up about it.',
            'سيصل المصباح بعد يومين من موعده. غيّر موعد المتابعة الخاصة به.',
          ),
          press: 'move',
          hint: w('The buttons stand under the follow-up.', 'الأزرار تحت المتابعة.'),
          then: { busy: true, moving: true },
        },
        {
          ask: w('Say why it moves, then save.', 'اذكر سبب التغيير ثم احفظ.'),
          press: 'save',
          into: 'why',
          writes: w(
            'Write the reason first. Your team reads it later.',
            'اكتب السبب أولًا. سيقرؤه فريقك لاحقًا.',
          ),
          hint: w('The button is under the reason.', 'الزر تحت السبب.'),
          then: { moving: false, busy: false, moved: true },
        },
        {
          ask: w(
            'Sara asked something on Instagram. Open that chat.',
            'سألت سارة عن شيء عبر إنستغرام. افتح تلك المحادثة.',
          ),
          press: 'instagram',
          hint: w('Look under “{conversations}”.', 'انظر تحت «{conversations}».'),
          then: { page: 'chat' },
        },
        {
          ask: w('Get the short version before you answer.', 'اطّلع على الخلاصة قبل أن ترد.'),
          press: 'summary',
          hint: w('The button stands at the top of the chat.', 'الزر في أعلى المحادثة.'),
          then: { summed: true },
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{history}',
          say: w(
            'Read this before you call somebody. The newest step stands first.',
            'اقرأ هذا قبل أن تتصل بأحد. الخطوة الأحدث في الأعلى.',
          ),
          wait: openCustomer,
        },
        {
          at: '{openConversation}',
          say: w('This opens the latest chat with this customer.', 'يفتح هذا أحدث محادثة مع هذا العميل.'),
          wait: openCustomer,
        },
      ],
    },
  },

  details: {
    pages: {
      record: {
        title: karim,
        nav: 'customers',
        blocks: [
          {
            card: 'profile',
            at: 'profile',
            unless: 'phones',
            parts: [
              {
                rows: [
                  { title: 'country', end: w('Egypt', 'مصر') },
                  { title: 'preferredLanguage', end: w('Arabic', 'العربية') },
                  { title: 'interests', end: { from: 'likes' }, when: 'kept', at: 'interests' },
                ],
              },
              { button: 'editProfile', icon: 'edit', at: 'edit' },
            ],
          },
          {
            card: 'customerZone',
            at: 'zone',
            unless: 'phones',
            parts: [
              {
                text: w(
                  'From the country, this customer is probably on Cairo time.',
                  'يدل البلد على أن العميل يتبع توقيت القاهرة غالبًا.',
                ),
                quiet: true,
                unless: 'zoned',
              },
              { button: 'zoneUse', icon: 'clock', at: 'use-zone', unless: 'zoned' },
              { state: ['good', w('Cairo', 'القاهرة')], icon: 'check', when: 'zoned' },
            ],
          },
          {
            card: 'contactPoints',
            at: 'points',
            when: 'phones',
            parts: [
              {
                rows: [
                  {
                    title: w('Phone ends in 0147', 'هاتف ينتهي بـ 0147'),
                    icon: 'phone',
                    state: ['good', 'verified'],
                    at: 'first',
                  },
                  {
                    title: { from: 'phone' },
                    icon: 'phone',
                    state: ['wait', 'unverified'],
                    when: 'added',
                    at: 'second',
                  },
                ],
              },
              { field: 'phone', fill: 'phone', at: 'number', unless: 'added' },
              { button: 'addPhone', icon: 'plus', at: 'add', unless: 'added' },
              { button: 'addEmail', icon: 'mail', at: 'add-email' },
            ],
          },
        ],
      },
      edit: {
        title: 'profile',
        nav: 'customers',
        blocks: [
          { field: 'name', value: karim },
          { field: 'interests', fill: 'likes', at: 'likes' },
          { button: 'saveProfile', main: true, at: 'save' },
          { button: 'cancel', at: 'cancel' },
        ],
      },
    },
    start: { page: 'record' },
    scenes: [
      {
        say: w(
          'Press “{editProfile}” when a customer tells you something your colleague will need.',
          'اضغط «{editProfile}» عندما يخبرك العميل بشيء سيحتاج إليه زميلك.',
        ),
        look: 'edit',
        press: 'edit',
        then: { page: 'edit' },
      },
      {
        say: w(
          'Fill in what you know and save. Your business can add its own fields here, and some can be required.',
          'املأ ما تعرفه ثم احفظ. قد يضيف نشاطك حقولًا خاصة هنا، وقد يكون بعضها مطلوبًا.',
        ),
        show: { likes: w('Desks, bookcases', 'مكاتب، خزائن كتب') },
        look: 'likes',
        press: 'save',
        then: { page: 'record', kept: true },
      },
      {
        say: w(
          'The app may suggest a time zone. Use it, and automatic messages keep to the customer’s own clock.',
          'قد يقترح التطبيق منطقة زمنية. استخدمها لتراعي الرسائل التلقائية توقيت العميل.',
        ),
        look: 'use-zone',
        press: 'use-zone',
        then: { zoned: true },
      },
      {
        say: w(
          'Add a second number or an email. What you type yourself stays “{unverified}”.',
          'أضف رقمًا ثانيًا أو بريدًا. ما تكتبه بنفسك يبقى «{unverified}».',
        ),
        show: { phones: true, phone: '555 0182' },
        look: 'add',
        press: 'add',
        then: { added: true },
      },
      {
        say: w(
          'You can remove an unverified number again. A “{verified}” one stays, because the customer wrote from it.',
          'يمكنك إزالة رقم غير مؤكد. أما الرقم الذي يحمل «{verified}» فيبقى، لأن العميل راسلك منه.',
        ),
        look: 'points',
      },
    ],
    practice: {
      start: { page: 'record' },
      tasks: [
        {
          ask: w(
            'Karim tells you what he is looking for. Open his details.',
            'أخبرك كريم بما يبحث عنه. افتح بياناته للتعديل.',
          ),
          press: 'edit',
          hint: w('The button is in the panel “{profile}”.', 'الزر في لوحة «{profile}».'),
          then: { page: 'edit' },
        },
        {
          ask: w('Write “desks” in his interests and save.', 'اكتب «مكاتب» في اهتماماته ثم احفظ.'),
          press: 'save',
          into: 'likes',
          writes: w('Write in “{interests}” first.', 'اكتب في «{interests}» أولًا.'),
          hint: w('Use “{saveProfile}”.', 'استخدم «{saveProfile}».'),
          then: { page: 'record', kept: true, phones: true },
        },
        {
          ask: w('He also has a second phone, 555 0182. Add it.', 'لديه أيضًا هاتف ثانٍ، 555 0182. أضفه.'),
          press: 'add',
          into: 'phone',
          writes: w('Write the number in the box first.', 'اكتب الرقم في المربع أولًا.'),
          hint: w('A phone number needs “{addPhone}”.', 'رقم الهاتف يحتاج إلى «{addPhone}».'),
          then: { added: true },
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{editProfile}',
          say: w(
            'This opens the form. If a colleague saved in the meantime, the app asks you to look again first.',
            'يفتح هذا النموذج. وإذا حفظ زميل تعديلًا في الأثناء، يطلب منك التطبيق المراجعة أولًا.',
          ),
          wait: openCustomer,
        },
        {
          at: '{contactPoints}',
          say: w(
            'Phone numbers and email addresses are here. Changes are real and your team sees them.',
            'هنا أرقام الهاتف وعناوين البريد. التغييرات حقيقية ويراها فريقك.',
          ),
          wait: w(
            'Save or cancel the form. This part stands under the details.',
            'احفظ النموذج أو ألغه. هذا الجزء تحت البيانات.',
          ),
        },
      ],
    },
  },

  labels: {
    pages: {
      record: {
        title: karim,
        nav: 'customers',
        blocks: [
          {
            card: 'labels',
            at: 'labels',
            parts: [
              { toggle: vip, on: 'vip', at: 'vip' },
              { toggle: wholesale, on: 'wholesale', at: 'wholesale' },
              { toggle: w('Gift buyer', 'مشتري هدايا'), on: 'gift', at: 'gift' },
              { state: ['good', 'saved'], icon: 'check', when: 'kept' },
            ],
          },
          { button: 'backToCustomers', icon: 'back', at: 'back' },
        ],
      },
      list: {
        title: 'customers',
        nav: 'customers',
        blocks: [
          {
            choice: 'labels',
            chosen: 'label',
            at: 'filter',
            options: [
              { at: 'any', label: 'labelAny' },
              { at: 'by-vip', label: vip },
              { at: 'by-wholesale', label: wholesale },
            ],
          },
          {
            rows: [
              { title: sara, person: true, note: vip, at: 'sara', unless: 'few' },
              { title: karim, person: true, note: wholesale, at: 'karim' },
              { title: mona, person: true, at: 'mona', unless: 'few' },
            ],
            at: 'list',
          },
        ],
      },
    },
    start: { page: 'record' },
    scenes: [
      {
        say: w(
          'Press a label to put it on the customer. It is saved at once, and your whole team sees it.',
          'اضغط التصنيف لتضعه على العميل. يُحفظ فورًا ويراه فريقك كله.',
        ),
        look: 'wholesale',
        press: 'wholesale',
        then: { wholesale: true, kept: true },
      },
      {
        say: w(
          'Press it once more to take it off. A label changes no offer and no payment.',
          'اضغطه مرة أخرى لإزالته. لا يغيّر التصنيف أي عرض أو دفعة.',
        ),
        look: 'wholesale',
        press: 'wholesale',
        then: { wholesale: false },
      },
      {
        say: w(
          'Later, choose the label above the list. Everybody who carries it stands together. The inbox has this filter too.',
          'اختر التصنيف لاحقًا من أعلى القائمة، فيظهر كل من يحمله معًا. ولهذا الفلتر مثيل في الوارد.',
        ),
        show: { page: 'list', label: 'any' },
        look: 'filter',
        press: 'by-wholesale',
        then: { label: 'by-wholesale', few: true },
      },
      {
        say: w(
          'An owner, or a manager of all teams, makes the labels in Settings. Ask for one if a kind of customer is missing.',
          'ينشئ المالك أو مشرف على كل الفرق التصنيفات من الإعدادات. اطلب تصنيفًا إذا كان نوع من العملاء ناقصًا.',
        ),
        show: { page: 'record', wholesale: true },
        look: 'labels',
      },
    ],
    practice: {
      start: { page: 'record' },
      tasks: [
        {
          ask: w(
            'Karim buys for his shop. Label him “Wholesale”.',
            'يشتري كريم لمتجره. ضع عليه تصنيف «جملة».',
          ),
          press: 'wholesale',
          hint: w('It is the second label.', 'إنه التصنيف الثاني.'),
          then: { wholesale: true, kept: true },
        },
        {
          ask: w('Go back to the list of customers.', 'ارجع إلى قائمة العملاء.'),
          press: 'back',
          hint: w('The button stands under the labels.', 'الزر تحت التصنيفات.'),
          then: { page: 'list', label: 'any' },
        },
        {
          ask: w('Show everybody who buys wholesale.', 'اعرض كل من يشتري بالجملة.'),
          press: 'by-wholesale',
          hint: w('Choose the label above the list.', 'اختر التصنيف من أعلى القائمة.'),
          then: { label: 'by-wholesale', few: true },
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{labels}',
          say: w(
            'Choose a label here to see only its customers. On a customer’s own page, one press puts a label on.',
            'اختر تصنيفًا هنا لترى عملاءه فقط. وفي صفحة العميل نفسها تضع التصنيف بضغطة واحدة.',
          ),
          wait: w(
            'Your business has no labels yet. An owner, or a manager of all teams, adds them in Settings.',
            'لا توجد تصنيفات في نشاطك بعد. يضيفها المالك أو مشرف على كل الفرق من الإعدادات.',
          ),
        },
      ],
    },
  },

  consent: {
    pages: {
      record: {
        title: sara,
        nav: 'customers',
        blocks: [
          {
            card: consentTitle,
            at: 'consent',
            parts: [
              {
                rows: [
                  {
                    title: w('WhatsApp', 'واتساب'),
                    note: marketing,
                    state: ['good', optedIn],
                    at: 'whatsapp',
                  },
                  {
                    title: 'sourceInstagram',
                    note: marketing,
                    state: ['plain', w('No confirmed consent', 'لا توجد موافقة مؤكدة')],
                    at: 'instagram',
                    unless: 'refused',
                  },
                  {
                    title: 'sourceInstagram',
                    note: marketing,
                    state: ['bad', optedOut],
                    at: 'instagram-no',
                    when: 'refused',
                  },
                ],
              },
              {
                state: ['bad', w('No automatic marketing in any chat', 'لا تسويق تلقائي في أي محادثة')],
                icon: 'stop',
                when: 'refused',
                at: 'stopped',
              },
              {
                button: w('Record or read answers', 'سجّل الإجابات أو اقرأها'),
                icon: 'shield',
                at: 'open',
                unless: 'refused',
              },
            ],
          },
        ],
      },
      form: { title: 'sourceInstagram', nav: 'customers', blocks: [consentForm] },
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('STOP', 'توقف'), from: 'customer', meta: { time: '18:30' }, at: 'stop' },
          {
            state: [
              'bad',
              w('Marketing and sales follow-up: opted out', 'التسويق ومتابعة المبيعات: رفض التواصل'),
            ],
            icon: 'shield',
            at: 'by-itself',
          },
          {
            message: w('Is my lamp ready?', 'هل مصباحي جاهز؟'),
            from: 'customer',
            meta: { time: '19:05' },
            when: 'later',
          },
          {
            message: w('Yes, you can collect it today.', 'نعم، يمكنك استلامه اليوم.'),
            from: 'team',
            when: 'later',
            at: 'answer',
          },
        ],
      },
    },
    start: { page: 'record' },
    scenes: [
      {
        say: w(
          'Each chat keeps its own answers: marketing, sales follow-up, and reporting purchases to ad platforms.',
          'لكل محادثة إجاباتها: التسويق، ومتابعة المبيعات، وإبلاغ منصات الإعلان بالمشتريات.',
        ),
        look: 'consent',
        press: 'open',
        then: { page: 'form', purpose: 'marketing' },
      },
      {
        say: w(
          'Record only what the customer told you, and write how you know it. This sends no message.',
          'سجّل ما قاله العميل فقط، واكتب كيف عرفته. لا يرسل هذا أي رسالة.',
        ),
        show: { answer: 'out', proof: w('She told me by phone', 'أخبرتني هاتفيًا') },
        look: 'proof',
        press: 'record',
        then: { page: 'record', refused: true },
      },
      {
        say: w(
          'One refusal counts in every chat of this customer. The yes on WhatsApp no longer helps.',
          'يسري الرفض الواحد في كل محادثات هذا العميل. ولم تعد الموافقة على واتساب كافية.',
        ),
        look: 'stopped',
      },
      {
        say: w(
          'If a customer writes STOP or uses the link in an email, the app records the refusal by itself.',
          'إذا كتب العميل «توقف» أو استخدم الرابط في رسالة بريد، يسجّل التطبيق الرفض من تلقاء نفسه.',
        ),
        show: { page: 'chat' },
        look: 'by-itself',
      },
      {
        say: w(
          'You can still answer by hand when the customer writes to you. Do not use that answer to advertise.',
          'ما زال بإمكانك الرد بنفسك عندما يكتب إليك العميل. لا تستخدم هذا الرد للإعلان.',
        ),
        show: { later: true },
        look: 'answer',
      },
    ],
    practice: {
      start: { page: 'record' },
      tasks: [
        {
          ask: w(
            'Sara says by phone: no more adverts. Open the place where you record it.',
            'تقول سارة هاتفيًا: لا مزيد من الإعلانات. افتح مكان تسجيل ذلك.',
          ),
          press: 'open',
          hint: w('The button stands under the two chats.', 'الزر تحت المحادثتين.'),
          then: { page: 'form', purpose: 'marketing' },
        },
        {
          ask: w('Choose what she answered.', 'اختر ما أجابت به.'),
          press: 'out',
          hint: w(
            'She refused. Look at the second pair of choices.',
            'لقد رفضت. انظر إلى الخيارين الأخيرين.',
          ),
          then: { answer: 'out' },
        },
        {
          ask: w('Write how you know it, then record it.', 'اكتب كيف عرفت ذلك ثم سجّله.'),
          press: 'record',
          into: 'proof',
          writes: w('Write a few words, such as “by phone today”.', 'اكتب بضع كلمات، مثل «هاتفيًا اليوم».'),
          hint: w('Fill in the box, then press the button under it.', 'املأ المربع ثم اضغط الزر الذي تحته.'),
          then: { page: 'record', refused: true },
        },
      ],
    },
    check: {
      ask: w(
        'Mona said yes to marketing on WhatsApp. Then she refuses it on Instagram. Can a broadcast still reach her?',
        'وافقت منى على التسويق عبر واتساب، ثم رفضته عبر إنستغرام. هل تصلها رسالة جماعية بعد ذلك؟',
      ),
      answers: [
        {
          text: w('Yes, on WhatsApp, because she agreed there', 'نعم، عبر واتساب لأنها وافقت هناك'),
          because: w(
            'The refusal is stronger. It counts in all her chats.',
            'الرفض أقوى، ويسري في كل محادثاتها.',
          ),
        },
        {
          text: w('No, on no channel', 'لا، عبر أي قناة'),
          right: true,
          because: w(
            'Right. The app leaves her out of every broadcast.',
            'صحيح. يستثنيها التطبيق من كل رسالة جماعية.',
          ),
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{conversations}',
          say: w(
            'The answers stand in the panel “Outreach consent”, right under these chats. Record only what a customer really said.',
            'الإجابات في لوحة «الموافقة على التواصل» تحت هذه المحادثات مباشرة. سجّل ما قاله العميل فعلًا فقط.',
          ),
          wait: openCustomer,
        },
      ],
    },
  },

  source: {
    pages: {
      record: {
        title: karim,
        nav: 'customers',
        blocks: [
          {
            message: w('Hello, my neighbour bought a desk from you.', 'مرحبًا، اشترى جاري مكتبًا منكم.'),
            from: 'customer',
            when: 'asking',
            at: 'told',
          },
          {
            card: 'heardTitle',
            at: 'heard',
            parts: [
              {
                rows: [
                  {
                    title: 'sourceInstagram',
                    note: w('Autumn lamps', 'مصابيح الخريف'),
                    end: 'heardLink',
                    icon: 'megaphone',
                  },
                ],
                unless: 'asking',
                at: 'known',
              },
              { text: 'heardNothing', quiet: true, when: 'unknown' },
              {
                rows: [{ title: 'sourceFriend', end: 'heardTold', icon: 'users' }],
                when: 'noted',
                at: 'noted',
              },
              { button: 'heardAsk', icon: 'plus', at: 'ask', when: 'unknown' },
            ],
          },
        ],
      },
      form: {
        title: 'heardAsk',
        nav: 'customers',
        blocks: [
          {
            choice: 'heardWhere',
            chosen: 'source',
            at: 'where',
            options: [
              { at: 'facebook', label: 'sourceFacebook' },
              { at: 'google', label: 'sourceGoogle' },
              { at: 'friend', label: 'sourceFriend' },
              { at: 'website', label: 'sourceWebsite' },
            ],
          },
          { field: 'heardCampaign', fill: 'campaign', at: 'campaign' },
          { text: 'heardDeals', quiet: true },
          { button: 'heardAsk', main: true, at: 'save' },
        ],
      },
      report: {
        title: 'repBySource',
        nav: 'overview',
        blocks: [
          {
            bars: [
              { label: 'sourceInstagram', value: { money: 482000 }, size: 1 },
              { label: 'sourceFriend', value: { money: 236000 }, size: 0.49 },
              { label: 'sourceGoogle', value: { money: 86000 }, size: 0.18 },
            ],
            at: 'bars',
          },
        ],
      },
    },
    start: { page: 'record' },
    scenes: [
      {
        say: w(
          'When somebody comes from an advert or a link of yours, the app notes the source by itself.',
          'عندما يأتي أحد من إعلان أو رابط لك، يسجّل التطبيق المصدر من تلقاء نفسه.',
        ),
        look: 'known',
      },
      {
        say: w(
          'Other customers just write. Ask them where they heard about you, and add the answer here.',
          'عملاء آخرون يكتبون مباشرة. اسألهم أين سمعوا عنك، وأضف الجواب هنا.',
        ),
        show: { asking: true, unknown: true },
        look: 'ask',
        press: 'ask',
        then: { page: 'form' },
      },
      {
        say: w(
          'Choose the place. The open opportunities in this chat get the same source.',
          'اختر المكان. تأخذ الفرص المفتوحة في هذه المحادثة المصدر نفسه.',
        ),
        show: { source: 'friend' },
        look: 'where',
        press: 'save',
        then: { page: 'record', unknown: false, noted: true },
      },
      {
        say: w(
          'Owners and managers compare the sources in “{overview}”. Leave it empty if you do not know. A guess would mislead them.',
          'يقارن المالك والمشرف المصادر في «{overview}». اتركه فارغًا إذا كنت لا تعرف، فالتخمين يضللهم.',
        ),
        show: { page: 'report' },
        look: 'bars',
      },
    ],
    practice: {
      start: { page: 'record', asking: true, unknown: true },
      tasks: [
        {
          ask: w('Karim told you how he found you. Note it.', 'أخبرك كريم كيف وصل إليك. سجّل ذلك.'),
          press: 'ask',
          hint: w('The button is in the panel “{heardTitle}”.', 'الزر في لوحة «{heardTitle}».'),
          then: { page: 'form' },
        },
        {
          ask: w('Choose what fits his message.', 'اختر ما يناسب رسالته.'),
          press: 'friend',
          hint: w('His neighbour sent him, no advert did.', 'أرسله جاره، لا إعلان.'),
          then: { source: 'friend' },
        },
        {
          ask: w('Save it.', 'احفظه.'),
          press: 'save',
          hint: w('The button is at the end of the form.', 'الزر في آخر النموذج.'),
          then: { page: 'record', unknown: false, noted: true },
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{heardTitle}',
          say: w(
            'Each source says how sure it is: from the platform, from a link, or told by the customer.',
            'يبيّن كل مصدر مدى تأكده: من المنصة، أو من رابط، أو من كلام العميل.',
          ),
          wait: openCustomer,
        },
        {
          at: '{heardAsk}',
          say: w(
            'Add what the customer told you here. For one sale only, use “{dealSourceFix}” beside the chat.',
            'أضف هنا ما أخبرك به العميل. ولعملية بيع واحدة فقط استخدم «{dealSourceFix}» بجانب المحادثة.',
          ),
          wait: openCustomer,
        },
      ],
    },
  },

  cases: {
    pages: {
      customer: {
        title: karim,
        nav: 'customers',
        blocks: [
          {
            message: w('The desk arrived with a broken leg.', 'وصل المكتب ورجله مكسورة.'),
            from: 'customer',
            meta: { time: '09:20' },
            at: 'problem',
          },
          {
            card: 'cases',
            at: 'panel',
            parts: [{ button: 'caseOpen', icon: 'flag', at: 'new' }],
          },
        ],
      },
      form: {
        title: 'caseOpen',
        nav: 'customers',
        blocks: [
          { field: 'caseWrong', fill: 'wrong', at: 'wrong' },
          {
            choice: 'caseOwner',
            chosen: 'owner',
            at: 'owners',
            options: [
              { at: 'me', label: 'me' },
              { at: 'huda', label: w('Huda', 'هدى') },
              { at: 'nobody', label: 'nobody' },
            ],
          },
          { field: 'caseWhen', value: { date: '2026-03-06' }, at: 'when' },
          { button: 'caseOpen', main: true, at: 'save' },
        ],
      },
      list: {
        title: 'cases',
        blocks: [
          {
            choice: null,
            chosen: 'view',
            at: 'views',
            options: [
              { at: 'mine', label: 'casesMine' },
              { at: 'all', label: 'casesOpen' },
              { at: 'closed', label: 'casesClosed' },
            ],
          },
          {
            rows: [
              {
                title: w('Broken desk', 'مكتب مكسور'),
                note: karim,
                state: ['wait', 'caseIsOpen'],
                at: 'desk',
              },
              {
                title: w('Late delivery', 'تأخر التسليم'),
                note: w('Mona Samir, nobody yet', 'منى سمير، لا أحد بعد'),
                state: ['wait', 'caseIsOpen'],
                at: 'late',
              },
            ],
            at: 'list',
          },
        ],
      },
      one: {
        title: w('Broken desk', 'مكتب مكسور'),
        blocks: [
          { state: ['wait', 'caseIsOpen'], unless: 'solved', at: 'open' },
          { state: ['good', 'caseIsClosed'], icon: 'check', when: 'solved', at: 'done' },
          { text: 'caseHolds', quiet: true, unless: 'solved', at: 'holds' },
          { field: 'caseHow', fill: 'how', at: 'how' },
          { button: 'caseClose', main: true, at: 'close', unless: 'solved' },
          { button: 'caseUpdate', at: 'update', unless: 'solved' },
          { button: 'caseReopen', icon: 'refresh', at: 'again', when: 'solved' },
        ],
      },
    },
    start: { page: 'customer' },
    scenes: [
      {
        say: w(
          'A broken item or a late delivery needs more than one reply. Open a case from the chat or the customer’s page.',
          'المنتج المكسور أو التسليم المتأخر يحتاج إلى أكثر من رد. افتح حالة من المحادثة أو من صفحة العميل.',
        ),
        look: 'new',
        press: 'new',
        then: { page: 'form', owner: 'me' },
      },
      {
        say: w(
          'Say what is wrong, who works on it and by when. A colleague you choose gets a notice.',
          'اكتب المشكلة ومن يتولاها وموعد حلها. ويصل إشعار إلى الزميل الذي تختاره.',
        ),
        show: { wrong: w('Desk with a broken leg', 'مكتب رجله مكسورة') },
        look: 'owners',
        press: 'save',
        then: { page: 'list', view: 'mine' },
      },
      {
        say: w(
          '“{casesMine}” shows your cases and those that nobody has yet. Look here every day.',
          'تعرض «{casesMine}» حالاتك والحالات التي لم يتولها أحد بعد. راجعها كل يوم.',
        ),
        look: 'views',
        press: 'desk',
        then: { page: 'one' },
      },
      {
        say: w(
          'While a case is open, follow-ups, offer reminders and broadcasts to this customer wait.',
          'ما دامت الحالة مفتوحة، تنتظر المتابعات وتذكيرات العروض والرسائل الجماعية إلى هذا العميل.',
        ),
        look: 'holds',
      },
      {
        say: w(
          'Close it with a line about the solution. If the problem returns, open the same case again.',
          'أغلقها مع سطر عن الحل. وإذا عادت المشكلة، أعد فتح الحالة نفسها.',
        ),
        show: { how: w('Sent a new leg', 'أرسلنا رجلًا جديدة') },
        look: 'close',
        press: 'close',
        then: { solved: true },
      },
    ],
    practice: {
      start: { page: 'customer' },
      tasks: [
        {
          ask: w(
            'Karim’s desk is broken. Make sure nobody forgets it.',
            'مكتب كريم مكسور. تأكد من ألا ينسى أحد ذلك.',
          ),
          press: 'new',
          hint: w('Look under his message.', 'انظر تحت رسالته.'),
          then: { page: 'form', owner: 'me' },
        },
        {
          ask: w('Write what is wrong and open the case.', 'اكتب المشكلة وافتح الحالة.'),
          press: 'save',
          into: 'wrong',
          writes: w('Write what is wrong first.', 'اكتب المشكلة أولًا.'),
          hint: w('The button at the end of the form opens it.', 'الزر في آخر النموذج يفتحها.'),
          then: { page: 'list', view: 'mine' },
        },
        {
          ask: w(
            'Karim has a new leg for his desk. Open his case.',
            'وصلت إلى كريم رجل جديدة لمكتبه. افتح حالته.',
          ),
          press: 'desk',
          hint: w('It carries his name.', 'تحمل اسمه.'),
          then: { page: 'one' },
        },
        {
          ask: w('Write how it was solved and close the case.', 'اكتب كيف حُلّت المشكلة ثم أغلق الحالة.'),
          press: 'close',
          into: 'how',
          writes: w('Write how it was solved first.', 'اكتب أولًا كيف حُلّت.'),
          hint: w('Use “{caseClose}”.', 'استخدم «{caseClose}».'),
          then: { solved: true },
        },
      ],
    },
    real: {
      href: '/cases',
      stops: [
        {
          at: '{casesMine}',
          say: w(
            'Start here. A case that nobody has is waiting for you as well.',
            'ابدأ من هنا. فالحالة التي لم يتولها أحد تنتظرك أيضًا.',
          ),
          wait: w('The cases are still loading.', 'ما زالت الحالات تُحمَّل.'),
        },
        {
          at: '{casesClosed}',
          say: w(
            'Closed cases keep their history. You can open one again from here.',
            'تحتفظ الحالات المغلقة بسجلها. ويمكنك إعادة فتحها من هنا.',
          ),
          wait: w('The cases are still loading.', 'ما زالت الحالات تُحمَّل.'),
        },
      ],
    },
  },

  'same-person': {
    pages: {
      list: {
        title: 'customers',
        nav: 'customers',
        blocks: [
          {
            card: 'maybeSamePerson',
            at: 'suggested',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Also saved as “Sara K.”', 'محفوظة أيضًا باسم «سارة خ.»'),
                    at: 'pair',
                  },
                ],
              },
              { button: 'compareProfiles', icon: 'join', at: 'compare' },
            ],
          },
          { rows: [{ title: karim, person: true, at: 'karim' }] },
        ],
      },
      compare: {
        title: 'compareTitle',
        nav: 'customers',
        blocks: [
          {
            card: 'whySuggested',
            at: 'why',
            parts: [
              { text: w('Both have the same phone.', 'لدى الاثنين الهاتف نفسه.') },
              { text: 'namesProveNothing', quiet: true },
            ],
          },
          {
            choice: 'chooseDifferences',
            chosen: 'name',
            at: 'differences',
            options: [
              { at: 'long', label: sara },
              { at: 'short', label: w('Sara K.', 'سارة خ.') },
            ],
          },
          {
            line: [
              { button: 'mergeProfiles', icon: 'join', main: true, at: 'merge' },
              { button: 'notSamePerson', at: 'apart' },
            ],
            at: 'decide',
          },
        ],
      },
      merged: {
        title: sara,
        nav: 'customers',
        blocks: [
          {
            card: 'conversations',
            at: 'chats',
            parts: [
              {
                rows: [
                  { title: w('WhatsApp', 'واتساب'), icon: 'chat' },
                  { title: 'sourceInstagram', icon: 'chat', unless: 'separate' },
                ],
              },
            ],
          },
          {
            card: 'mergedProfiles',
            at: 'merged',
            unless: 'separate',
            parts: [
              { rows: [{ title: w('Sara K.', 'سارة خ.'), note: w('Merged by Omar', 'دمجها عمر') }] },
              { button: 'undoMerge', icon: 'undo', at: 'undo' },
            ],
          },
          { state: ['good', 'mergeUndone'], icon: 'check', when: 'separate', at: 'two' },
          {
            ask: w('Separate Sara K. again?', 'هل تريد فصل سارة خ. مرة أخرى؟'),
            when: 'asking',
            at: 'question',
            parts: [
              {
                line: [
                  { button: 'undoMerge', main: true, at: 'confirm' },
                  { button: 'cancel', at: 'cancel' },
                ],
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
          'Sara wrote on WhatsApp and on Instagram, so she stands here twice. The app suggests the pair.',
          'كتبت سارة عبر واتساب وإنستغرام، لذلك تظهر مرتين. ويقترح التطبيق أنهما شخص واحد.',
        ),
        look: 'suggested',
        press: 'compare',
        then: { page: 'compare' },
      },
      {
        say: w(
          'Read the reason first. It is a shared phone, email or website account. A name alone proves nothing.',
          'اقرأ السبب أولًا: هاتف أو بريد أو حساب موقع مشترك. فالاسم وحده لا يثبت شيئًا.',
        ),
        look: 'why',
      },
      {
        say: w(
          'Where the two differ, choose what to keep. Everything else is kept.',
          'اختر ما يبقى حيث يختلف الملفان. ويبقى كل ما عدا ذلك.',
        ),
        look: 'differences',
        press: 'long',
        then: { name: 'long' },
      },
      {
        say: w(
          'After “{mergeProfiles}”, chats, offers and orders stand on one record. A refusal in one chat then counts for all.',
          'بعد «{mergeProfiles}» تجتمع المحادثات والعروض والطلبات في سجل واحد. ويسري الرفض في إحداها على الكل.',
        ),
        look: 'merge',
        press: 'merge',
        then: { page: 'merged' },
      },
      {
        say: w(
          'Were they two people after all? “{undoMerge}” gives each their own chats back. Details edited since then stay.',
          'هل تبيّن أنهما شخصان؟ يعيد «{undoMerge}» إلى كل منهما محادثاته. وتبقى البيانات التي عُدّلت بعد الدمج.',
        ),
        look: 'undo',
        press: 'undo',
        then: { asking: true },
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w('Look at the suggested pair.', 'انظر إلى الملفين المقترحين.'),
          press: 'compare',
          hint: w('The button is in the first panel.', 'الزر في اللوحة الأولى.'),
          then: { page: 'compare' },
        },
        {
          ask: w('Keep the full name.', 'احتفظ بالاسم الكامل.'),
          press: 'long',
          hint: w('Decide about the name before anything else.', 'احسم الاسم قبل أي شيء آخر.'),
          then: { name: 'long' },
        },
        {
          ask: w('It is one Sara. Make one record.', 'إنها سارة واحدة. اجعلهما سجلًا واحدًا.'),
          press: 'merge',
          hint: w('Use “{mergeProfiles}”.', 'استخدم «{mergeProfiles}».'),
          then: { page: 'merged' },
        },
        {
          ask: w(
            'Now you learn that “Sara K.” is her cousin. Take the step back.',
            'عرفت الآن أن «سارة خ.» ابنة عمها. تراجع عن الخطوة.',
          ),
          press: 'undo',
          hint: w('Look in the panel “{mergedProfiles}”.', 'انظر في لوحة «{mergedProfiles}».'),
          then: { asking: true },
        },
        {
          ask: w('Confirm it.', 'أكّد ذلك.'),
          press: 'confirm',
          hint: w('Answer the question on the page.', 'أجب عن السؤال الظاهر في الصفحة.'),
          then: { asking: false, separate: true },
        },
      ],
    },
    check: {
      ask: w(
        'Two sisters share one phone, and the app suggests them as one person. What do you press?',
        'أختان تستخدمان هاتفًا واحدًا، ويقترحهما التطبيق كشخص واحد. ماذا تضغط؟',
      ),
      answers: [
        {
          text: w('Merge', 'ادمج'),
          because: w(
            'Then each sister’s messages and orders stand on one record, and a colleague may tell one about the other.',
            'عندها تختلط رسائل الأختين وطلباتهما في سجل واحد، وقد يخبر زميل إحداهما عن الأخرى.',
          ),
        },
        {
          text: w('Not the same person', 'ليسا نفس الشخص'),
          right: true,
          because: w(
            'Right. The app does not suggest them again, and you can change your mind on the record.',
            'صحيح. لن يقترحهما التطبيق مرة أخرى، ويمكنك تغيير رأيك من سجل العميل.',
          ),
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{maybeSamePerson}',
          say: w(
            'These two may be one person. “{compareProfiles}” opens both side by side and changes nothing yet.',
            'قد يكون هذان شخصًا واحدًا. يفتح «{compareProfiles}» الملفين جنبًا إلى جنب ولا يغيّر شيئًا بعد.',
          ),
          wait: w(
            'Does “{maybeSamePerson}” stand above the list? Open one of the two customers. If it does not, no pair waits for you now.',
            'هل ترى «{maybeSamePerson}» فوق القائمة؟ افتح أحد العميلين. وإن لم تره فلا اقتراح ينتظرك الآن.',
          ),
        },
      ],
    },
  },

  'private-files': {
    pages: {
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            message: w('Here is my signed contract.', 'هذا عقدي بعد التوقيع.'),
            from: 'customer',
            meta: { time: '12:15' },
            unless: 'open',
          },
          { button: 'attachments', icon: 'lock', at: 'files', unless: 'open' },
          {
            card: 'attachments',
            at: 'box',
            when: 'open',
            parts: [
              { text: 'noFiles', quiet: true, unless: 'added' },
              {
                rows: [
                  { title: w('contract.pdf', 'العقد.pdf'), icon: 'file', note: w('240 KB', '240 كيلوبايت') },
                ],
                when: 'added',
                at: 'contract',
              },
              {
                line: [
                  { button: 'useInReply', at: 'use' },
                  { button: 'downloadFile', icon: 'download', at: 'download' },
                ],
                when: 'added',
                at: 'buttons',
              },
              {
                choice: 'chooseFile',
                chosen: 'file',
                at: 'choose',
                unless: 'added',
                options: [
                  { at: 'pdf', label: w('contract.pdf', 'العقد.pdf') },
                  { at: 'photo', label: w('holiday.jpg', 'العطلة.jpg') },
                ],
              },
              { text: 'fileLimit', quiet: true, unless: 'added', at: 'limit' },
              { button: 'addFile', main: true, at: 'add', unless: 'added' },
            ],
          },
          {
            field: w('Your reply', 'ردك'),
            at: 'reply',
            when: 'added',
            value: w('Nothing attached', 'لا يوجد مرفق'),
            unless: 'attached',
          },
          {
            state: ['wait', w('contract.pdf is in your reply', 'العقد.pdf في ردك')],
            icon: 'attach',
            when: 'attached',
            at: 'in-reply',
          },
        ],
      },
    },
    start: { page: 'chat' },
    scenes: [
      {
        say: w(
          'Keep a contract or an ID beside the chat, not in a message. Open “{attachments}” above the reply box.',
          'احفظ العقد أو الهوية بجانب المحادثة، لا في رسالة. افتح «{attachments}» فوق مربع الرد.',
        ),
        look: 'files',
        press: 'files',
        then: { open: true },
      },
      {
        say: w(
          'Choose a file of up to 16 MB, then press “{addFile}”. Nothing goes to the customer.',
          'اختر ملفًا لا يتجاوز 16 ميغابايت، ثم اضغط «{addFile}». لا يصل شيء إلى العميل.',
        ),
        show: { file: 'pdf' },
        look: 'add',
        press: 'add',
        then: { added: true },
      },
      {
        say: w(
          'Colleagues who may open this chat can download the file. The app notes each download.',
          'يستطيع الزملاء الذين يحق لهم فتح هذه المحادثة تنزيل الملف. ويسجّل التطبيق كل تنزيل.',
        ),
        look: 'contract',
      },
      {
        say: w(
          '“{useInReply}” puts a file that you added into your message. If you then send it, the customer gets the file.',
          'يضع «{useInReply}» ملفًا أضفته أنت في رسالتك. وإذا أرسلتها وصل الملف إلى العميل.',
        ),
        look: 'use',
        press: 'use',
        then: { attached: true },
      },
    ],
    practice: {
      start: { page: 'chat' },
      tasks: [
        {
          ask: w(
            'Keep Sara’s contract for your team. Open the right place.',
            'احفظ عقد سارة لفريقك. افتح المكان المناسب.',
          ),
          press: 'files',
          hint: w('The button with the lock stands under her message.', 'الزر الذي عليه قفل تحت رسالتها.'),
          then: { open: true },
        },
        {
          ask: w('Choose the contract.', 'اختر العقد.'),
          press: 'pdf',
          hint: w('The other file is a holiday picture.', 'الملف الآخر صورة من العطلة.'),
          then: { file: 'pdf' },
        },
        {
          ask: w('Add it.', 'أضفه.'),
          press: 'add',
          hint: w('The button is at the end of the panel.', 'الزر في آخر اللوحة.'),
          then: { added: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{attachments}',
          say: w(
            'Open it to see what your team keeps for this customer. Adding a file here sends nothing.',
            'افتحه لترى ما يحفظه فريقك لهذا العميل. إضافة ملف هنا لا ترسل شيئًا.',
          ),
          wait: openChat,
        },
      ],
    },
  },

  'remove-customer': {
    pages: {
      public: {
        title: 'deletionTitle',
        blocks: [
          {
            card: w('If you wrote to a business', 'إذا كنت قد راسلت نشاطًا'),
            at: 'words',
            parts: [
              { text: w('Ask the business you wrote to.', 'اطلب ذلك من النشاط الذي راسلته.') },
              {
                text: w(
                  'If it does not answer, write to us. We will pass your request on.',
                  'إذا لم يرد فاكتب إلينا، وسننقل طلبك إليه.',
                ),
              },
            ],
          },
        ],
      },
      list: {
        title: 'customers',
        nav: 'customers',
        blocks: [
          {
            rows: [
              { title: sara, person: true, note: numberSara, at: 'right' },
              {
                title: sara,
                person: true,
                note: w('Phone ends in 0175', 'ينتهي الهاتف بـ 0175'),
                at: 'wrong',
              },
            ],
            at: 'two',
          },
        ],
      },
      record: {
        title: sara,
        nav: 'customers',
        blocks: [
          { text: numberSara, quiet: true, unless: 'gone', at: 'number' },
          {
            card: 'offers',
            unless: 'gone',
            parts: [{ rows: [{ title: lamp, end: { money: 32000 }, state: ['good', 'factPaid'] }] }],
          },
          { button: 'forgetCustomer', icon: 'trash', danger: true, at: 'remove', unless: 'gone' },
          { state: ['wait', 'forgetStarted'], icon: 'clock', when: 'gone', at: 'started' },
          {
            ask: w('Remove Sara Khaled?', 'حذف سارة خالد؟'),
            when: 'asking',
            at: 'question',
            parts: [
              { text: 'forgetHelp', quiet: true },
              {
                line: [
                  { button: 'forgetConfirm', danger: true, at: 'confirm' },
                  { button: 'cancel', at: 'cancel' },
                ],
              },
            ],
          },
        ],
      },
      after: {
        title: 'sales',
        nav: 'sales',
        blocks: [
          { figures: [{ label: 'received', value: { money: 482000 } }], at: 'figures' },
          {
            rows: [{ title: lamp, note: w('No customer details', 'بلا بيانات عميل'), end: { money: 32000 } }],
            at: 'left',
          },
        ],
      },
    },
    start: { page: 'public' },
    scenes: [
      {
        say: w(
          'The public page “{deletionTitle}” deletes nothing by itself. It sends your customers to you, and you remove them.',
          'لا تحذف الصفحة العامة «{deletionTitle}» شيئًا بنفسها. بل توجّه عملاءك إليك، وأنت من يحذفهم.',
        ),
        look: 'words',
      },
      {
        say: w(
          'Sara asks you to delete her data. Two people can share a name, so compare the phone number first.',
          'تطلب منك سارة حذف بياناتها. قد يحمل شخصان الاسم نفسه، فقارن رقم الهاتف أولًا.',
        ),
        show: { page: 'list' },
        look: 'two',
        press: 'right',
        then: { page: 'record' },
      },
      {
        say: w(
          '“{forgetCustomer}” stands at the end of the record. Only an owner or an admin sees it.',
          'تجد «{forgetCustomer}» في آخر السجل. لا يراه إلا المالك أو نائبه.',
        ),
        look: 'remove',
        press: 'remove',
        then: { asking: true },
      },
      {
        say: w(
          'Read the question. Messages, files and merged profiles go too, here and in the connected inbox. Nobody can bring them back.',
          'اقرأ السؤال. تُمحى رسائل العميل وملفاته والسجلات المدمجة فيه، هنا وفي صندوق الوارد المتصل. ولا يستطيع أحد استعادتها.',
        ),
        look: 'question',
        press: 'confirm',
        then: { asking: false, gone: true },
      },
      {
        say: w(
          'Your sales figures stay, without a name. The app also notes who removed the customer.',
          'تبقى أرقام مبيعاتك من دون اسم. ويسجّل التطبيق أيضًا من حذف العميل.',
        ),
        show: { page: 'after' },
        look: 'figures',
      },
    ],
    practice: {
      start: { page: 'list' },
      tasks: [
        {
          ask: w(
            'Sara Khaled asks you to delete her data. Her phone ends in 0182. Open her record.',
            'تطلب سارة خالد حذف بياناتها. ينتهي هاتفها بـ 0182. افتح سجلها.',
          ),
          press: 'right',
          hint: w('Compare the last digits of the phone.', 'قارن آخر أرقام الهاتف.'),
          then: { page: 'record' },
        },
        {
          ask: w('Start the removal.', 'ابدأ الحذف.'),
          press: 'remove',
          hint: w('The button is at the end of the record.', 'الزر في آخر السجل.'),
          then: { asking: true },
        },
        {
          ask: w('You are sure that it is her. Confirm.', 'أنت متأكد أنها هي. أكّد الحذف.'),
          press: 'confirm',
          hint: w('Answer the question on the page.', 'أجب عن السؤال الظاهر في الصفحة.'),
          then: { asking: false, gone: true },
        },
      ],
    },
    check: {
      ask: w(
        'Mona writes: “Please stop sending me adverts.” What do you do?',
        'تكتب منى: «رجاءً توقفوا عن إرسال الإعلانات». ماذا تفعل؟',
      ),
      answers: [
        {
          text: w('I remove her from the customers', 'أحذفها من العملاء'),
          because: w(
            'She did not ask for that. Her chats and orders would be gone for good.',
            'لم تطلب ذلك. ستضيع محادثاتها وطلباتها نهائيًا.',
          ),
        },
        {
          text: w('I record that she refuses marketing', 'أسجّل أنها ترفض التسويق'),
          right: true,
          because: w(
            'Right. The adverts stop in all her chats, and you can still help her.',
            'صحيح. تتوقف الإعلانات في كل محادثاتها، ويبقى بإمكانك مساعدتها.',
          ),
        },
      ],
    },
    real: {
      href: '/customers',
      stops: [
        {
          at: '{forgetCustomer}',
          say: w(
            'This is a real customer. Press it only if this person asked you to delete their data.',
            'هذا عميل حقيقي. لا تضغطه إلا إذا طلب منك هذا الشخص حذف بياناته.',
          ),
          wait: openCustomer,
        },
      ],
    },
  },
} satisfies Lessons;
