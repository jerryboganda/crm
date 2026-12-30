import { w, type Block, type Lessons, type Row } from '../content.ts';

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const omar = w('Omar', 'عمر');
const lina = w('Lina', 'لينا');
const huda = w('Huda', 'هدى');
const lamp = w('Oak lamp', 'مصباح بلوط');
const desk = w('Desk', 'مكتب');
const bookcase = w('Bookcase', 'خزانة كتب');
const loading = w('The report is still loading.', 'ما زال التقرير يُحمَّل.');

const days: Block = {
  choice: null,
  at: 'days',
  chosen: 'span',
  options: [
    { at: 'week', label: 'rep7' },
    { at: 'month', label: 'rep30' },
    { at: 'quarter', label: 'rep90' },
  ],
};

const firstReplies: Block = {
  card: 'repAskFirst',
  at: 'first',
  parts: [
    {
      bars: [
        { label: 'repUnder5', value: 96, size: 1 },
        { label: 'repUnder15', value: 52, size: 0.54 },
        { label: 'repUnder60', value: 21, size: 0.22 },
        { label: 'repOver60', value: 9, size: 0.09 },
      ],
    },
  ],
};

const personRow = (name: Row['title'], end: Row['end'], note: Row['note'], at?: string): Row => ({
  title: name,
  person: true,
  end,
  note,
  at,
});

export const content = {
  overview: {
    pages: {
      report: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          days,
          { toggle: 'repCompare', on: 'compare', at: 'compare' },
          {
            at: 'path',
            unless: 'month',
            figures: [
              { label: 'newEnquiries', value: 48 },
              { label: 'repAnswered', value: 45 },
              { label: 'repOpportunities', value: 21 },
              { label: 'net', value: 4700 },
            ],
          },
          {
            at: 'path',
            when: 'month',
            unless: 'compare',
            figures: [
              { label: 'newEnquiries', value: 186 },
              { label: 'repAnswered', value: 178 },
              { label: 'repOpportunities', value: 84 },
              { label: 'net', value: 19200 },
            ],
          },
          {
            at: 'path',
            when: 'compare',
            figures: [
              { label: 'newEnquiries', value: 186, note: w('Before: 170', 'سابقًا: 170') },
              { label: 'repAnswered', value: 178, note: w('Before: 169', 'سابقًا: 169') },
              { label: 'repOpportunities', value: 84, note: w('Before: 61', 'سابقًا: 61') },
              { label: 'net', value: 19200, note: w('Before: 14,300', 'سابقًا: 14,300') },
            ],
          },
          {
            card: 'repAttention',
            at: 'attention',
            parts: [
              {
                rows: [
                  {
                    title: 'repWaiting',
                    note: w('The longest: 25 minutes', 'الأطول: 25 دقيقة'),
                    icon: 'clock',
                    state: ['bad', 3],
                    at: 'waiting',
                  },
                  { title: 'repOverdue', icon: 'tasks', state: ['wait', 2], at: 'overdue' },
                  { title: 'reviewTitle', icon: 'check', state: ['wait', 1], at: 'replies' },
                  {
                    title: w('No exchange rate for USD', 'لا يوجد سعر صرف لـ USD'),
                    note: 'repNoRateHelp',
                    icon: 'card',
                    state: ['wait', 1],
                    at: 'rate',
                    when: 'rate',
                  },
                ],
              },
            ],
          },
          firstReplies,
          {
            figures: [
              { label: 'repReceipts', value: 19600 },
              { label: 'repQuality', value: { percent: 97 } },
              { label: 'repRatings', value: { percent: 91 } },
            ],
          },
        ],
      },
      waiting: {
        title: 'repWaiting',
        nav: 'overview',
        blocks: [
          { button: 'recBack', at: 'back' },
          {
            card: w('Total: 3', 'الإجمالي: 3'),
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Asks about the oak lamp', 'تسأل عن مصباح البلوط'),
                    end: { minutes: 25 },
                  },
                  {
                    title: karim,
                    person: true,
                    note: w('Wants the desk tomorrow', 'يريد المكتب غدًا'),
                    end: { minutes: 12 },
                  },
                  {
                    title: mona,
                    person: true,
                    note: w('Sent a picture', 'أرسلت صورة'),
                    end: { minutes: 4 },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'report', span: 'week' },
    scenes: [
      {
        say: w(
          'Read the top as a path. People wrote, somebody answered, some wanted to buy, and this money stayed.',
          'اقرأ الأعلى كطريق: كتب الناس، وردّ عليهم شخص، وأراد بعضهم الشراء، وبقي هذا المال.',
        ),
        look: 'path',
      },
      {
        say: w(
          'The page starts with the last 7 days. Choose up to a year. “{repCompare}” puts the earlier numbers under the new ones.',
          'تبدأ الصفحة بآخر 7 أيام. اختر مدة حتى سنة. ويضع خيار «{repCompare}» الأرقام السابقة تحت الجديدة.',
        ),
        show: { span: 'month', month: true },
        look: 'compare',
        press: 'compare',
        then: { compare: true },
      },
      {
        say: w(
          '“{repAttention}” shows what cannot wait. Press a line and you see those customers.',
          'يعرض قسم «{repAttention}» ما لا يحتمل الانتظار. اضغط سطرًا لترى هؤلاء العملاء.',
        ),
        look: 'attention',
        press: 'waiting',
        then: { page: 'waiting' },
      },
      {
        say: w(
          'A sale in a currency without a rate is missing from the total. This line tells you. Only the owner adds the rate.',
          'البيع بعملة بلا سعر صرف لا يدخل في الإجمالي. ينبهك هذا السطر إلى ذلك. المالك وحده يضيف السعر.',
        ),
        show: { page: 'report', rate: true },
        look: 'rate',
      },
      {
        say: w(
          'Lower down you see how long customers waited. Only your opening hours count.',
          'في الأسفل ترى كم انتظر العملاء. تُحسب ساعات العمل فقط.',
        ),
        show: { page: 'report' },
        look: 'first',
      },
    ],
    practice: {
      start: { page: 'report', span: 'week' },
      tasks: [
        {
          ask: w('Show the last 30 days.', 'اعرض آخر 30 يومًا.'),
          press: 'month',
          hint: w('The times stand on top of the page.', 'المدد في أعلى الصفحة.'),
          then: { span: 'month', month: true },
        },
        {
          ask: w('Was the time before better? Show it.', 'هل كانت الفترة السابقة أفضل؟ اعرضها.'),
          press: 'compare',
          hint: w('The switch is under the times.', 'المفتاح تحت المدد.'),
          then: { compare: true },
        },
        {
          ask: w('Find the customers who wait for an answer.', 'اعثر على العملاء الذين ينتظرون ردًا.'),
          press: 'waiting',
          hint: w('Look under “{repAttention}”.', 'انظر تحت «{repAttention}».'),
          then: { page: 'waiting' },
        },
      ],
    },
    real: {
      href: '/overview',
      stops: [
        {
          at: '{repCompare}',
          say: w(
            'This shows the period before beside each number. It changes nothing.',
            'يعرض هذا الفترة السابقة بجانب كل رقم. لا يغيّر شيئًا.',
          ),
          wait: loading,
        },
        {
          at: '{repAttention}',
          say: w(
            'Start your day here. A manager of single teams sees only their own teams.',
            'ابدأ يومك من هنا. مشرف الفريق يرى فرقه فقط.',
          ),
          wait: loading,
        },
        {
          at: '{repHow}',
          say: w('Read here how each number is counted.', 'اقرأ هنا كيف يُحسب كل رقم.'),
          wait: w('This stands at the end of the report.', 'تجد هذا في نهاية التقرير.'),
        },
      ],
    },
  },

  'behind-number': {
    pages: {
      report: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          { button: 'repMore', at: 'more', unless: 'open' },
          {
            card: 'repMore',
            at: 'filters',
            when: 'open',
            parts: [
              {
                choice: 'channel',
                chosen: 'channel',
                options: [
                  { at: 'whatsapp', label: w('WhatsApp', 'واتساب') },
                  { at: 'instagram', label: w('Instagram', 'إنستغرام') },
                ],
              },
              { field: 'repPerson', value: 'repEveryone' },
            ],
          },
          {
            at: 'numbers',
            unless: 'channel',
            figures: [
              { label: 'newEnquiries', value: 48 },
              { label: 'repOpportunities', value: 9, at: 'opportunities' },
              { label: 'net', value: 4700 },
            ],
          },
          {
            at: 'numbers',
            when: 'channel',
            figures: [
              { label: 'newEnquiries', value: 14 },
              { label: 'repOpportunities', value: 3, at: 'opportunities' },
              { label: 'net', value: 1180 },
            ],
          },
        ],
      },
      list: {
        title: 'repOpportunities',
        nav: 'overview',
        blocks: [
          {
            line: [
              { button: 'recBack', at: 'back' },
              { button: 'fileExport', icon: 'download', at: 'export' },
            ],
          },
          {
            card: w('Total: 3', 'الإجمالي: 3'),
            at: 'records',
            parts: [
              {
                rows: [
                  { title: sara, person: true, note: lamp, end: { date: '2026-03-02' }, at: 'sara' },
                  { title: karim, person: true, note: desk, end: { date: '2026-03-03' }, at: 'karim' },
                  { title: mona, person: true, note: bookcase, end: { date: '2026-03-05' }, at: 'mona' },
                ],
              },
            ],
          },
        ],
      },
      sara: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { thread: 'Interested' },
          {
            message: w('Do you still have the oak lamp?', 'هل ما زال مصباح البلوط متوفرًا؟'),
            from: 'customer',
            at: 'words',
          },
          { message: w('Yes, we have three.', 'نعم، لدينا ثلاثة.'), from: 'team', meta: omar },
        ],
      },
      karim: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { thread: 'Interested' },
          {
            message: w('How wide is the desk?', 'ما عرض المكتب؟'),
            from: 'customer',
            at: 'words',
          },
          { message: w('140 centimetres.', '140 سنتيمترًا.'), from: 'team', meta: lina },
        ],
      },
    },
    start: { page: 'report' },
    scenes: [
      {
        say: w(
          'A report counts everything in the period. Press “{repMore}” to look at one part of it.',
          'يحسب التقرير كل ما في الفترة. اضغط «{repMore}» لتنظر إلى جزء منه.',
        ),
        look: 'numbers',
        press: 'more',
        then: { open: true },
      },
      {
        say: w(
          'Choose a channel, a team, a person, an item, a source or a campaign. Every number follows.',
          'اختر قناة أو فريقًا أو موظفًا أو منتجًا أو مصدرًا أو حملة. تتبعك كل الأرقام.',
        ),
        look: 'filters',
        press: 'instagram',
        then: { channel: 'instagram' },
      },
      {
        say: w('Do you doubt a number? Press it.', 'هل تشك في رقم؟ اضغطه.'),
        press: 'opportunities',
        then: { page: 'list' },
      },
      {
        say: w(
          'Here are the records that were counted, no more and no less. Press a line to read the chat.',
          'هذه هي السجلات التي حُسبت، لا أكثر ولا أقل. اضغط سطرًا لتقرأ المحادثة.',
        ),
        look: 'records',
        press: 'sara',
        then: { page: 'sara' },
      },
      {
        say: w(
          '“{recBack}” keeps your dates and filters. “{fileExport}” makes a file of the list, if you may download.',
          'يحفظ زر «{recBack}» التواريخ والفلاتر. ويجهّز «{fileExport}» ملفًا بالقائمة إن كان التنزيل مسموحًا لك.',
        ),
        show: { page: 'list' },
        press: 'back',
        then: { page: 'report' },
      },
    ],
    practice: {
      start: { page: 'report' },
      tasks: [
        {
          ask: w('Open the filters.', 'افتح الفلاتر.'),
          press: 'more',
          hint: w('The button stands above the numbers.', 'الزر فوق الأرقام.'),
          then: { open: true },
        },
        {
          ask: w('Count only the customers from Instagram.', 'احسب العملاء القادمين من إنستغرام فقط.'),
          press: 'instagram',
          hint: w('Look at “{channel}”.', 'انظر إلى «{channel}».'),
          then: { channel: 'instagram' },
        },
        {
          ask: w('Who are the three new opportunities?', 'من أصحاب الفرص الجديدة الثلاث؟'),
          press: 'opportunities',
          hint: w('Press the number 3.', 'اضغط الرقم 3.'),
          then: { page: 'list' },
        },
        {
          ask: w('Read the chat about the desk.', 'اقرأ المحادثة التي تخص المكتب.'),
          press: 'karim',
          hint: w('The item stands under each name.', 'المنتج مكتوب تحت كل اسم.'),
          then: { page: 'karim' },
        },
      ],
    },
    real: {
      href: '/overview',
      stops: [
        {
          at: '{repMore}',
          say: w(
            'Your choices stay while you go from one report to the next.',
            'تبقى اختياراتك عندما تنتقل من تقرير إلى آخر.',
          ),
          wait: loading,
        },
        {
          at: '{repPlanned}',
          say: w(
            'This opens a list like the one behind every number.',
            'يفتح هذا قائمة مثل التي خلف كل رقم.',
          ),
          wait: w('Look under “{repAttention}”.', 'انظر تحت «{repAttention}».'),
        },
        {
          at: '{recBack}',
          say: w('This brings you back to the same report.', 'يعيدك هذا إلى التقرير نفسه.'),
          wait: w('Press a number first.', 'اضغط رقمًا أولًا.'),
        },
      ],
    },
  },

  'compare-team': {
    pages: {
      team: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            choice: 'repTeam',
            at: 'heads',
            chosen: 'sort',
            options: [
              { at: 'wait', label: 'repWait' },
              { at: 'now', label: 'repWaitingNow' },
              { at: 'net', label: 'net' },
            ],
          },
          {
            at: 'people',
            unless: 'other',
            rows: [
              personRow(omar, { money: 240000 }, w('Qualified and paid: 31%', 'مؤهلة ودُفعت: 31%')),
              personRow(lina, { money: 155000 }, w('Qualified and paid: 38%', 'مؤهلة ودُفعت: 38%')),
              personRow(huda, { money: 47500 }, w('Qualified and paid: 35%', 'مؤهلة ودُفعت: 35%')),
              { title: 'repNobody', end: { money: 27500 }, at: 'nobody' },
            ],
          },
          {
            at: 'people',
            when: 'slow',
            rows: [
              personRow(omar, { minutes: 42 }, w('First replies: 61', 'ردود أولى: 61'), 'omar'),
              personRow(lina, { minutes: 7 }, w('First replies: 40', 'ردود أولى: 40'), 'lina'),
              personRow(huda, { minutes: 4 }, w('First replies: 12', 'ردود أولى: 12'), 'huda'),
            ],
          },
          {
            at: 'people',
            when: 'queue',
            rows: [
              personRow(omar, 6, w('The longest: 25 minutes', 'الأطول: 25 دقيقة'), 'omar'),
              personRow(lina, 1, w('The longest: 3 minutes', 'الأطول: 3 دقائق'), 'lina'),
              personRow(huda, 0, w('Nobody waits', 'لا أحد ينتظر'), 'huda'),
            ],
          },
        ],
      },
      waiting: {
        title: 'repWaitingNow',
        nav: 'overview',
        blocks: [
          { button: 'recBack', at: 'back' },
          {
            card: omar,
            end: ['bad', 6],
            at: 'list',
            parts: [
              {
                rows: [
                  { title: sara, person: true, end: { minutes: 25 } },
                  { title: karim, person: true, end: { minutes: 19 } },
                  { title: mona, person: true, end: { minutes: 12 } },
                ],
              },
            ],
          },
        ],
      },
      credit: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            card: 'repHow',
            at: 'credit',
            parts: [
              {
                rows: [
                  {
                    title: omar,
                    person: true,
                    note: w('Sent the first offer on Monday', 'أرسل أول عرض يوم الاثنين'),
                    end: { money: 32000 },
                    state: ['good', w('His sale', 'العملية له')],
                  },
                  {
                    title: lina,
                    person: true,
                    note: w('Took over the chat on Tuesday', 'تولت المحادثة يوم الثلاثاء'),
                    end: { money: 0 },
                  },
                ],
              },
            ],
          },
          {
            at: 'nobody',
            rows: [
              {
                title: 'repNobody',
                note: w('Replies from the business phone', 'ردود من هاتف النشاط'),
                end: 14,
              },
            ],
          },
        ],
      },
    },
    start: { page: 'team', sort: 'net' },
    scenes: [
      {
        say: w(
          'One line for each person. The highest net receipts stand on top at first.',
          'سطر لكل موظف. يظهر صاحب أعلى صافي مقبوضات في الأعلى أولًا.',
        ),
        look: 'people',
      },
      {
        say: w(
          'Press the name of a column to sort by it. Omar sells the most, and his customers wait longest.',
          'اضغط اسم العمود لترتب به. عمر يبيع أكثر من غيره، لكن عملاءه ينتظرون أطول.',
        ),
        look: 'people',
        press: 'wait',
        then: { sort: 'wait', other: true, slow: true },
      },
      {
        say: w(
          'Look at “{repWaitingNow}” before you speak to him. Press his number to see who waits.',
          'انظر إلى «{repWaitingNow}» قبل أن تكلمه. اضغط رقمه لترى من ينتظر.',
        ),
        show: { sort: 'now', slow: false, queue: true },
        press: 'omar',
        then: { page: 'waiting' },
      },
      {
        say: w(
          'A sale belongs to whoever sent the first valid offer, even after the chat moves to somebody else.',
          'تُنسب عملية البيع إلى من أرسل أول عرض صالح، حتى لو انتقلت المحادثة إلى غيره.',
        ),
        show: { page: 'credit' },
        look: 'credit',
      },
      {
        say: w(
          '“{repNobody}” holds what no single person did, such as replies from the business phone.',
          'يجمع سطر «{repNobody}» ما لم يقم به شخص بعينه، مثل الردود من هاتف النشاط.',
        ),
        look: 'nobody',
      },
    ],
    practice: {
      start: { page: 'team', sort: 'net' },
      tasks: [
        {
          ask: w('Whose customers wait longest for a first reply?', 'من ينتظر عملاؤه الرد الأول أطول وقت؟'),
          press: 'wait',
          hint: w('Sort by “{repWait}”.', 'رتّب حسب «{repWait}».'),
          then: { sort: 'wait', other: true, slow: true },
        },
        {
          ask: w('How many customers wait at this moment?', 'كم عميلًا ينتظر في هذه اللحظة؟'),
          press: 'now',
          hint: w('Sort by “{repWaitingNow}”.', 'رتّب حسب «{repWaitingNow}».'),
          then: { sort: 'now', slow: false, queue: true },
        },
        {
          ask: w(
            'Open the customers of the person who needs help.',
            'افتح عملاء الموظف الذي يحتاج إلى مساعدة.',
          ),
          press: 'omar',
          hint: w('Press the person with the highest number.', 'اضغط الموظف صاحب أعلى رقم.'),
          then: { page: 'waiting' },
        },
      ],
    },
    real: {
      href: '/overview/team',
      stops: [
        {
          at: '{repWait}',
          say: w(
            'Press it to sort. Press it again to turn the order round.',
            'اضغطه للترتيب، واضغطه مرة أخرى لعكس الترتيب.',
          ),
          wait: loading,
        },
        {
          at: '{printReport}',
          say: w(
            'Take this page to your talk with the team. You see the people of the teams you look after.',
            'خذ هذه الصفحة إلى حديثك مع الفريق. ترى فيها موظفي الفرق التي تشرف عليها.',
          ),
          wait: loading,
        },
      ],
    },
  },

  results: {
    pages: {
      results: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            line: [
              {
                choice: null,
                at: 'spans',
                chosen: 'span',
                options: [
                  { at: 'day', label: 'targetDay' },
                  { at: 'week', label: 'targetWeek' },
                  { at: 'month', label: 'targetMonth' },
                ],
              },
              { button: 'resSaved', icon: 'lock', at: 'saved' },
            ],
          },
          {
            card: 'resSplit',
            at: 'split',
            unless: 'week',
            parts: [
              {
                bars: [
                  { label: 'resInTime', value: 38, size: 1 },
                  { label: 'resLate', value: 5, size: 0.13 },
                  { label: 'resUnanswered', value: 2, size: 0.05 },
                ],
              },
            ],
          },
          {
            card: 'resSplit',
            at: 'split',
            when: 'week',
            parts: [
              {
                bars: [
                  { label: 'resInTime', value: 214, size: 1 },
                  { label: 'resLate', value: 41, size: 0.19 },
                  { label: 'resUnanswered', value: 6, size: 0.03 },
                ],
              },
            ],
          },
          {
            at: 'people',
            rows: [
              personRow(omar, { percent: 71 }, w('Worked 7 hours, 2 deals', 'عمل 7 ساعات، وصفقتان'), 'omar'),
              personRow(
                lina,
                { percent: 96 },
                w('Worked 4 hours, 3 deals', 'عملت 4 ساعات، و3 صفقات'),
                'lina',
              ),
            ],
          },
        ],
      },
      omar: {
        title: omar,
        nav: 'overview',
        blocks: [
          {
            at: 'personal',
            figures: [
              { label: 'resShare', value: { percent: 71 } },
              { label: 'targetReached', value: 2, note: w('Target: 4 deals', 'الهدف: 4 صفقات') },
              { label: 'shiftNet', value: { minutes: 420 } },
            ],
          },
          {
            rows: [
              { title: 'resMessages', icon: 'inbox', end: 31 },
              { title: 'resTasks', icon: 'tasks', end: 6 },
              { title: 'resQuality', icon: 'check', end: 4 },
            ],
          },
        ],
      },
      saved: {
        title: 'resSaved',
        nav: 'overview',
        blocks: [
          { state: ['plain', w('Saved 6 Mar, 00:05', 'حُفظ في 6 مارس، 00:05')], icon: 'lock', at: 'lock' },
          {
            at: 'three',
            figures: [
              { label: 'resOriginal', value: { money: 96000 } },
              { label: 'resChange', value: { money: -32000 } },
              { label: 'resPresent', value: { money: 64000 } },
            ],
          },
          {
            card: 'resChanged',
            at: 'why',
            parts: [
              {
                rows: [
                  {
                    title: w('Refund for Sara Khaled', 'استرداد لسارة خالد'),
                    note: w('Two days later', 'بعد يومين'),
                    icon: 'card',
                    end: { money: -32000 },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'results', span: 'day' },
    scenes: [
      {
        say: w(
          'Each customer who waited stands in one of three groups. Your reply target in the settings decides what is late.',
          'كل عميل انتظر يظهر في واحدة من ثلاث مجموعات. مدة الرد المحددة في الإعدادات تقرر ما هو متأخر.',
        ),
        look: 'split',
      },
      {
        say: w(
          'Look at a shift, a day, a week or a month. The deals and the target change with it.',
          'انظر إلى وردية أو يوم أو أسبوع أو شهر. تتغير معها الصفقات والهدف.',
        ),
        look: 'week',
        press: 'week',
        then: { span: 'week', week: true },
      },
      {
        say: w(
          'Press a person to see their whole result: messages, follow-ups, reviewed replies and hours worked.',
          'اضغط موظفًا لترى نتيجته كاملة: الرسائل والمتابعات والردود المراجَعة ومدة العمل.',
        ),
        look: 'people',
        press: 'omar',
        then: { page: 'omar' },
      },
      {
        say: w(
          'A finished day is counted once, after midnight, and saved. Those numbers never change.',
          'يُحسب اليوم المنتهي مرة واحدة بعد منتصف الليل ثم يُحفظ. هذه الأرقام لا تتغير أبدًا.',
        ),
        show: { page: 'results', span: 'day', week: false },
        press: 'saved',
        then: { page: 'saved' },
      },
      {
        say: w(
          'A refund came later. It shows as a change beside the saved number, with its reason below.',
          'جاء استرداد لاحقًا. يظهر كتغيير بجانب الرقم المحفوظ، وسببه في الأسفل.',
        ),
        look: 'three',
      },
    ],
    practice: {
      start: { page: 'results', span: 'day' },
      tasks: [
        {
          ask: w('Show the whole week.', 'اعرض الأسبوع كله.'),
          press: 'week',
          hint: w('The periods stand on top.', 'الفترات في الأعلى.'),
          then: { span: 'week', week: true },
        },
        {
          ask: w('Open the day as it was saved.', 'افتح اليوم كما حُفظ.'),
          press: 'saved',
          hint: w('Look for the button with the lock.', 'ابحث عن الزر الذي عليه قفل.'),
          then: { page: 'saved' },
        },
      ],
    },
    real: {
      href: '/overview/results',
      stops: [
        {
          at: '{targetWeek}',
          say: w(
            'Choose the length. The arrows beside it go back in time.',
            'اختر المدة. تعود بك الأسهم بجانبها إلى الوراء.',
          ),
          wait: loading,
        },
        {
          at: '{resSaved}',
          say: w(
            'Use these days for a talk about last month. The numbers of that time are still there.',
            'استخدم هذه الأيام عند الحديث عن الشهر الماضي. ما زالت أرقام ذلك الوقت محفوظة.',
          ),
          wait: loading,
        },
      ],
    },
  },

  stalled: {
    pages: {
      open: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          { heading: 'repStalledTitle' },
          { rows: [{ title: 'repIdle', icon: 'tasks', state: ['bad', 3], at: 'idle' }] },
          {
            card: 'offered',
            end: ['plain', 16],
            at: 'ages',
            parts: [
              {
                bars: [
                  { label: 'repAge0', value: 6, size: 1, at: 'age0' },
                  { label: 'repAge3', value: 4, size: 0.66, at: 'age3' },
                  { label: 'repAge7', value: 3, size: 0.5, at: 'age7' },
                  { label: 'repAge14', value: 2, size: 0.33, at: 'age14' },
                  { label: 'repAge30', value: 1, size: 0.16, at: 'age30' },
                ],
              },
            ],
          },
        ],
      },
      list: {
        title: 'recIdle',
        nav: 'overview',
        blocks: [
          { button: 'recBack', at: 'back' },
          {
            at: 'deals',
            rows: [
              {
                title: mona,
                person: true,
                note: bookcase,
                end: w('31 days', '31 يومًا'),
                state: ['bad', 'noFollowup'],
                at: 'mona',
                unless: 'planned',
              },
              {
                title: karim,
                person: true,
                note: desk,
                end: w('9 days', '9 أيام'),
                state: ['bad', 'noFollowup'],
                at: 'karim',
              },
              {
                title: sara,
                person: true,
                note: lamp,
                end: w('8 days', '8 أيام'),
                state: ['bad', 'noFollowup'],
                at: 'sara',
              },
            ],
          },
        ],
      },
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          { thread: 'Offer sent' },
          {
            message: w('I will think about the bookcase.', 'سأفكر في خزانة الكتب.'),
            from: 'customer',
            meta: w('31 days ago', 'قبل 31 يومًا'),
            at: 'last',
          },
          { button: 'followAdd', icon: 'tasks', at: 'add', unless: 'planned' },
          {
            state: ['good', w('Follow-up tomorrow', 'متابعة غدًا')],
            icon: 'tasks',
            at: 'plan',
            when: 'planned',
          },
          {
            ask: 'followAdd',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'chooseTime',
                chosen: 'time',
                options: [
                  { at: 'later', label: 'laterToday' },
                  { at: 'tomorrow', label: 'tomorrow' },
                ],
              },
              { field: 'taskNote', fill: 'plan', at: 'plan-box' },
              { button: 'task', main: true, at: 'save' },
            ],
          },
        ],
      },
    },
    start: { page: 'open' },
    scenes: [
      {
        say: w(
          'Open deals stand by stage, and by the days they have been in it. Everything is counted as it is now.',
          'تظهر الصفقات المفتوحة حسب مرحلتها وعدد الأيام فيها. الأعداد كلها كما هي الآن.',
        ),
        look: 'ages',
      },
      {
        say: w(
          'Begin with “{repIdle}”. Nobody has planned the next step for these customers.',
          'ابدأ بـ «{repIdle}». لم يخطط أحد للخطوة التالية مع هؤلاء العملاء.',
        ),
        press: 'idle',
        then: { page: 'list' },
      },
      {
        say: w(
          'Mona got an offer 31 days ago, and then nobody wrote. Open her chat and read the last words.',
          'وصل منى عرض قبل 31 يومًا، ثم لم يكتب لها أحد. افتح محادثتها واقرأ آخر ما كُتب.',
        ),
        look: 'deals',
        press: 'mona',
        then: { page: 'chat' },
      },
      {
        say: w(
          'Plan a follow-up with a day and a clear next step. It reminds your colleague and sends nothing to Mona.',
          'خطط لمتابعة بيوم وخطوة واضحة. هي تذكّر زميلك ولا ترسل شيئًا إلى منى.',
        ),
        show: {
          form: true,
          time: 'tomorrow',
          plan: w('Ask if she needs another size', 'اسألها إن كانت تحتاج إلى مقاس آخر'),
        },
        look: 'form',
        press: 'save',
        then: { form: false, planned: true },
      },
      {
        say: w(
          'Now the deal has a plan, so it leaves the list. Two are left.',
          'أصبح للصفقة خطة، فخرجت من القائمة. بقيت اثنتان.',
        ),
        show: { page: 'list' },
        look: 'deals',
      },
    ],
    practice: {
      start: { page: 'open' },
      tasks: [
        {
          ask: w(
            'Find the deals that nobody has planned to follow up.',
            'اعثر على الصفقات التي لم يخطط أحد لمتابعتها.',
          ),
          press: 'idle',
          hint: w('Look for “{repIdle}” above the bars.', 'ابحث عن «{repIdle}» فوق الأشرطة.'),
          then: { page: 'list' },
        },
        {
          ask: w('Open the customer who has waited longest.', 'افتح العميل الذي انتظر أطول مدة.'),
          press: 'mona',
          hint: w('The days stand at the end of each line.', 'عدد الأيام في نهاية كل سطر.'),
          then: { page: 'chat' },
        },
        {
          ask: w('Plan the next step.', 'خطط للخطوة التالية.'),
          press: 'add',
          hint: w('The button is under the message.', 'الزر تحت الرسالة.'),
          then: { form: true, time: 'tomorrow' },
        },
        {
          ask: w('Write what should happen, and save it.', 'اكتب ما يجب أن يحدث ثم احفظه.'),
          press: 'save',
          writes: w('Write the next step first.', 'اكتب الخطوة التالية أولًا.'),
          into: 'plan',
          hint: w('Write in the box, then press “{task}”.', 'اكتب في المربع ثم اضغط «{task}».'),
          then: { form: false, planned: true },
        },
      ],
    },
    real: {
      href: '/overview/stalled',
      stops: [
        {
          at: '{repStalledTitle}',
          say: w(
            'Look at “{repAge30}” first. Ask these customers once more, or close the deal with a reason.',
            'ابدأ بعمود «{repAge30}». اسأل هؤلاء العملاء مرة أخيرة، أو أغلق الصفقة مع ذكر السبب.',
          ),
          wait: loading,
        },
        {
          at: '{repIdleNow}',
          say: w(
            'This opens the deals without a plan. Go through them once a week.',
            'يفتح هذا الصفقات التي بلا خطة. راجعها مرة كل أسبوع.',
          ),
          wait: w(
            'It shows only while an open deal has no follow-up.',
            'يظهر فقط عندما توجد صفقة مفتوحة بلا متابعة.',
          ),
        },
      ],
    },
  },

  lost: {
    pages: {
      losses: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            at: 'totals',
            figures: [
              { label: 'repLostTotal', value: 14 },
              { label: 'recReopened', value: 3 },
              { label: 'recRecovered', value: 1 },
            ],
          },
          {
            card: 'lossReasons',
            at: 'reasons',
            parts: [
              {
                bars: [
                  { label: 'lossPrice', value: 7, size: 1, at: 'price' },
                  { label: 'lossNoReply', value: 4, size: 0.57, at: 'silent' },
                  { label: 'lossTiming', value: 2, size: 0.28, at: 'timing' },
                  { label: 'lossAlternative', value: 1, size: 0.14, at: 'other' },
                ],
              },
            ],
          },
          {
            card: 'repWhereLost',
            at: 'where',
            parts: [
              {
                choice: 'repSplitBy',
                chosen: 'by',
                options: [
                  { at: 'item', label: 'repByItem' },
                  { at: 'campaign', label: 'repCampaign' },
                  { at: 'source', label: 'repBySource' },
                  { at: 'person', label: 'repByPerson' },
                  { at: 'stage', label: 'repByStage' },
                ],
              },
              {
                unless: 'staged',
                bars: [
                  { label: bookcase, value: 9, size: 1, at: 'bookcase' },
                  { label: desk, value: 4, size: 0.44 },
                  { label: lamp, value: 2, size: 0.22 },
                ],
              },
              {
                when: 'staged',
                bars: [
                  { label: 'offered', value: 11, size: 1 },
                  { label: 'interested', value: 3, size: 0.27 },
                ],
              },
            ],
          },
        ],
      },
      price: {
        title: 'lossPrice',
        nav: 'overview',
        blocks: [
          { button: 'recBack', at: 'back' },
          {
            at: 'deals',
            rows: [
              {
                title: mona,
                person: true,
                note: w('Bookcase: “Delivery costs too much”', 'خزانة كتب: «التوصيل غالٍ»'),
                end: { money: 64000 },
              },
              {
                title: karim,
                person: true,
                note: w('Bookcase: “Delivery makes it too dear”', 'خزانة كتب: «التوصيل يرفع السعر»'),
                end: { money: 64000 },
              },
              {
                title: sara,
                person: true,
                note: w('Desk: “Only if delivery is free”', 'مكتب: «إذا كان التوصيل مجانيًا فقط»'),
                end: { money: 86000 },
              },
            ],
          },
        ],
      },
    },
    start: { page: 'losses', by: 'item' },
    scenes: [
      {
        say: w(
          'Your team chooses a reason for each lost deal. Here you see which reason comes up most.',
          'يختار فريقك سببًا لكل صفقة خاسرة. هنا ترى السبب الأكثر تكرارًا.',
        ),
        look: 'reasons',
      },
      {
        say: w(
          'A reason is only a word. Press it and read what the customers wrote.',
          'السبب مجرد كلمة. اضغطه واقرأ ما كتبه العملاء.',
        ),
        look: 'reasons',
        press: 'price',
        then: { page: 'price' },
      },
      {
        say: w(
          'Three people name the delivery cost, and not the price of the furniture. That is something you can change.',
          'ثلاثة عملاء يذكرون تكلفة التوصيل لا سعر الأثاث. هذا شيء يمكنك تغييره.',
        ),
        look: 'deals',
      },
      {
        say: w(
          'Below, split the same deals by item, campaign, source, person or stage.',
          'في الأسفل، قسّم الصفقات نفسها حسب المنتج أو الحملة أو المصدر أو الموظف أو المرحلة.',
        ),
        show: { page: 'losses' },
        look: 'where',
        press: 'stage',
        then: { by: 'stage', staged: true },
      },
      {
        say: w(
          'Lost is not always the end. “{recReopened}” and “{recRecovered}” count the customers who came back.',
          'الخسارة ليست النهاية دائمًا. يعد «{recReopened}» و«{recRecovered}» من عاد من العملاء.',
        ),
        look: 'totals',
      },
    ],
    practice: {
      start: { page: 'losses', by: 'item' },
      tasks: [
        {
          ask: w('Read the deals behind the most common reason.', 'اقرأ الصفقات خلف السبب الأكثر تكرارًا.'),
          press: 'price',
          hint: w('Press the longest bar on top.', 'اضغط أطول شريط في الأعلى.'),
          then: { page: 'price' },
        },
        {
          ask: w('Go back to the report.', 'ارجع إلى التقرير.'),
          press: 'back',
          hint: w('The button stands on top.', 'الزر في الأعلى.'),
          then: { page: 'losses' },
        },
        {
          ask: w('At which stage do you lose them?', 'في أي مرحلة تخسرهم؟'),
          press: 'stage',
          hint: w('Look at “{repSplitBy}”.', 'انظر إلى «{repSplitBy}».'),
          then: { by: 'stage', staged: true },
        },
      ],
    },
    real: {
      href: '/overview/losses',
      stops: [
        {
          at: '{rep90}',
          say: w(
            'Take a longer time here. A few lost deals in one week say little.',
            'اختر مدة أطول هنا. بضع صفقات خاسرة في أسبوع واحد لا تكفي للحكم.',
          ),
          wait: loading,
        },
        {
          at: '{repWhereLost}',
          say: w(
            'A deal about two items stands under both, so these numbers can add up to more than the total.',
            'الصفقة التي تخص منتجين تظهر تحت كليهما، لذلك قد يزيد مجموع هذه الأرقام على الإجمالي.',
          ),
          wait: w(
            'This part is there as soon as a deal was lost in the period.',
            'يظهر هذا الجزء عندما توجد صفقة خاسرة في الفترة.',
          ),
        },
        {
          at: '{fileAllLost}',
          say: w('This opens the whole list, chat by chat.', 'يفتح هذا القائمة كاملة، محادثة بعد محادثة.'),
          wait: w(
            'It is there as soon as a deal was lost in the period.',
            'يظهر عندما توجد صفقة خاسرة في الفترة.',
          ),
        },
      ],
    },
  },

  campaigns: {
    pages: {
      report: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            choice: 'costLevel',
            at: 'level',
            chosen: 'level',
            options: [
              { at: 'campaign', label: 'repCampaign' },
              { at: 'set', label: 'costSet' },
              { at: 'ad', label: 'costAd' },
            ],
          },
          {
            at: 'both',
            unless: 'ads',
            sides: [
              [
                { heading: 'newEnquiries' },
                {
                  bars: [
                    { label: w('Desk week', 'أسبوع المكاتب'), value: 65, size: 1 },
                    { label: w('Autumn lamps', 'مصابيح الخريف'), value: 40, size: 0.62 },
                  ],
                },
              ],
              [
                { heading: 'costPayers' },
                {
                  bars: [
                    { label: w('Desk week', 'أسبوع المكاتب'), value: 2, size: 0.17, at: 'desk' },
                    { label: w('Autumn lamps', 'مصابيح الخريف'), value: 12, size: 1, at: 'lamps' },
                  ],
                },
              ],
            ],
          },
          {
            at: 'both',
            when: 'ads',
            sides: [
              [
                { heading: 'newEnquiries' },
                {
                  bars: [
                    { label: w('Video of the lamp', 'فيديو المصباح'), value: 28, size: 1 },
                    { label: w('Picture of the lamp', 'صورة المصباح'), value: 12, size: 0.43 },
                  ],
                },
              ],
              [
                { heading: 'costPayers' },
                {
                  bars: [
                    { label: w('Video of the lamp', 'فيديو المصباح'), value: 2, size: 0.2, at: 'video' },
                    { label: w('Picture of the lamp', 'صورة المصباح'), value: 10, size: 1, at: 'picture' },
                  ],
                },
              ],
            ],
          },
          {
            card: 'repJourneys',
            at: 'journeys',
            parts: [
              {
                rows: [
                  {
                    title: 'jInstagram',
                    note: w('40 enquiries', '40 استفسارًا'),
                    end: w('12 paid orders', '12 طلبًا مدفوعًا'),
                    at: 'instagram',
                  },
                  {
                    title: 'jOrganic',
                    note: w('31 enquiries', '31 استفسارًا'),
                    end: w('5 paid orders', '5 طلبات مدفوعة'),
                    at: 'organic',
                  },
                  {
                    title: 'jFacebook',
                    note: w('65 enquiries', '65 استفسارًا'),
                    end: w('4 paid orders', '4 طلبات مدفوعة'),
                    at: 'facebook',
                  },
                ],
              },
            ],
          },
          {
            card: 'repCost',
            at: 'costs',
            when: 'costs',
            parts: [
              {
                rows: [
                  { title: 'repCost', end: { money: 60000 } },
                  { title: 'costPerPayer', end: { money: 5000 } },
                  { title: 'repReturnTimes', end: w('6.40 for each 1.00', '6.40 مقابل كل 1.00') },
                ],
              },
            ],
          },
          {
            card: 'attProof',
            at: 'proof',
            parts: [
              {
                bars: [
                  { label: 'attAd', value: 14, size: 1 },
                  { label: 'attLate', value: 2, size: 0.14 },
                  { label: 'attOrganic', value: 5, size: 0.36 },
                  { label: 'jUnknown', value: 3, size: 0.21 },
                ],
              },
              { button: 'attWindow', at: 'window' },
            ],
          },
          {
            card: 'repLinks',
            at: 'links',
            when: 'links',
            parts: [
              {
                rows: [
                  {
                    title: w('lamps_autumn', 'lamps_autumn'),
                    note: w('Looks like “Autumn lamps”', 'يشبه «مصابيح الخريف»'),
                    icon: 'link',
                    state: ['wait', 'repLikely'],
                    unless: 'joined',
                  },
                  {
                    title: w('Autumn lamps', 'مصابيح الخريف'),
                    icon: 'link',
                    state: ['good', w('Joined', 'مرتبطة')],
                    when: 'joined',
                  },
                ],
              },
              { button: 'repSameCampaign', main: true, at: 'join', unless: 'joined' },
              { button: 'repUndoMatch', at: 'undo', when: 'joined' },
            ],
          },
        ],
      },
      orders: {
        title: 'repPaidOrders',
        nav: 'overview',
        blocks: [
          { button: 'recBack', at: 'back' },
          {
            card: 'jOrganic',
            end: ['good', 5],
            at: 'list',
            parts: [
              {
                rows: [
                  { title: mona, person: true, note: bookcase, end: { money: 64000 } },
                  { title: karim, person: true, note: desk, end: { money: 86000 } },
                ],
              },
            ],
          },
        ],
      },
      payers: {
        title: 'costPayers',
        nav: 'overview',
        blocks: [
          { button: 'recBack', at: 'back' },
          {
            card: w('Autumn lamps', 'مصابيح الخريف'),
            end: ['good', 12],
            at: 'list',
            parts: [
              {
                rows: [
                  { title: sara, person: true, note: lamp, end: { money: 32000 } },
                  { title: karim, person: true, note: lamp, end: { money: 32000 } },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'report', level: 'campaign' },
    scenes: [
      {
        say: w(
          'Desk week brought more people, Autumn lamps more buyers. “{costLevel}” takes you down to a single ad.',
          'جلب «أسبوع المكاتب» أشخاصًا أكثر، و«مصابيح الخريف» مشترين أكثر. وينقلك «{costLevel}» إلى إعلان واحد.',
        ),
        look: 'both',
      },
      {
        say: w(
          '“{repJourneys}” counts every source, also those without an ad. Press a number to see who is behind it.',
          'يحسب جدول «{repJourneys}» كل المصادر، حتى التي بلا إعلان. اضغط رقمًا لترى من وراءه.',
        ),
        look: 'journeys',
        press: 'organic',
        then: { page: 'orders' },
      },
      {
        say: w(
          'If you see the whole business, cost and return stand here too. A manager of single teams sees no costs.',
          'إذا كنت ترى النشاط كله، تظهر هنا التكلفة والعائد أيضًا. أما مشرف الفريق فلا يرى التكاليف.',
        ),
        show: { page: 'report', costs: true },
        look: 'costs',
      },
      {
        say: w(
          'A sale belongs to the last paid click before it. If the click is too old, no ad gets the sale. The owner sets the days.',
          'تُنسب العملية إلى آخر نقرة مدفوعة قبلها. إذا كانت النقرة قديمة فلا تُنسب إلى إعلان. المالك يحدد عدد الأيام.',
        ),
        look: 'proof',
      },
      {
        say: w(
          'Some links only look like a campaign. Whoever sees the whole business confirms them here, and can undo it.',
          'بعض الروابط تشبه حملة فقط. يؤكدها هنا من يرى النشاط كله، ويمكنه التراجع.',
        ),
        show: { links: true },
        look: 'links',
        press: 'join',
        then: { joined: true },
      },
    ],
    practice: {
      start: { page: 'report', level: 'campaign' },
      tasks: [
        {
          ask: w(
            'Which campaign has the most buyers? Open them.',
            'أي حملة لديها أكثر مشترين؟ افتح قائمتهم.',
          ),
          press: 'lamps',
          hint: w('Look under “{costPayers}”.', 'انظر تحت «{costPayers}».'),
          then: { page: 'payers' },
        },
        {
          ask: w('Go back to the campaigns.', 'ارجع إلى الحملات.'),
          press: 'back',
          hint: w('The button stands on top.', 'الزر في الأعلى.'),
          then: { page: 'report' },
        },
        {
          ask: w('Now find the single ad that sells.', 'اعثر الآن على الإعلان الذي يبيع.'),
          press: 'ad',
          hint: w('Look at “{costLevel}”.', 'انظر إلى «{costLevel}».'),
          then: { level: 'ad', ads: true },
        },
        {
          ask: w(
            'Some people bought without an ad. Open the orders of “{jOrganic}”.',
            'اشترى بعض الناس دون إعلان. افتح طلبات «{jOrganic}».',
          ),
          press: 'organic',
          hint: w('Look under “{repJourneys}”.', 'انظر تحت «{repJourneys}».'),
          then: { page: 'orders' },
        },
      ],
    },
    real: {
      href: '/overview/campaigns',
      stops: [
        {
          at: '{costSet}',
          say: w(
            'Change the level here. The table below follows.',
            'غيّر المستوى هنا، ويتبعه الجدول في الأسفل.',
          ),
          wait: loading,
        },
        {
          at: '{attTitle}',
          say: w(
            'Read here how many sales an ad can prove. “{attEnds}”, further down, shows where people came from first and last.',
            'اقرأ هنا كم عملية بيع يثبتها إعلان. ويبيّن «{attEnds}» في الأسفل من أين جاء العملاء أولًا وأخيرًا.',
          ),
          wait: loading,
        },
        {
          at: '{attPlatforms}',
          say: w(
            'The platforms count in their own way, so their numbers can be higher than your sales.',
            'تحسب المنصات بطريقتها، لذلك قد تزيد أرقامها على مبيعاتك.',
          ),
          wait: w(
            'Only people who see the whole business have this part, once an ad account is connected.',
            'يظهر هذا الجزء لمن يرى النشاط كله فقط، بعد ربط حساب إعلاني.',
          ),
        },
      ],
    },
  },

  'trace-sale': {
    pages: {
      orders: {
        title: 'repPaidOrders',
        nav: 'overview',
        blocks: [
          {
            card: sara,
            at: 'sara',
            end: ['good', { money: 32000 }],
            parts: [
              { text: lamp, quiet: true },
              { button: 'eviOpen', at: 'open-sara' },
            ],
          },
          {
            card: karim,
            at: 'karim',
            end: ['good', { money: 86000 }],
            parts: [
              { text: desk, quiet: true },
              { button: 'eviOpen', at: 'open-karim' },
            ],
          },
        ],
      },
      proof: {
        title: 'eviTitle',
        nav: 'overview',
        blocks: [
          { state: ['good', 'attAd'], at: 'verdict' },
          {
            card: 'eviSteps',
            at: 'steps',
            parts: [
              {
                rows: [
                  {
                    title: 'eviVisit',
                    note: w('Autumn lamps', 'مصابيح الخريف'),
                    icon: 'link',
                    end: { date: '2026-03-01' },
                    state: ['good', 'eviCredited'],
                  },
                  { title: 'eviChat', icon: 'inbox', end: { date: '2026-03-01' } },
                  { title: 'eviOffer', icon: 'draft', end: { date: '2026-03-02' } },
                  { title: 'eviPayment', icon: 'card', end: { date: '2026-03-04' } },
                ],
              },
            ],
          },
        ],
      },
      gap: {
        title: 'eviTitle',
        nav: 'overview',
        blocks: [
          { state: ['wait', 'jUnknown'], at: 'unknown', unless: 'saved' },
          { state: ['good', 'attAd'], at: 'verdict', when: 'saved' },
          {
            rows: [
              {
                title: 'eviVisit',
                note: w('Nothing recorded', 'لم يُسجّل شيء'),
                icon: 'link',
                unless: 'saved',
              },
              {
                title: 'eviVisit',
                note: w('Desk week', 'أسبوع المكاتب'),
                icon: 'link',
                state: ['good', 'eviCredited'],
                when: 'saved',
              },
              { title: 'eviChat', icon: 'inbox', end: { date: '2026-03-03' } },
              { title: 'eviPayment', icon: 'card', end: { date: '2026-03-05' } },
            ],
          },
          { button: 'eviMatch', icon: 'edit', at: 'match', unless: 'form' },
          {
            card: 'eviMatch',
            at: 'form',
            when: 'editing',
            parts: [
              {
                choice: 'eviChoice',
                chosen: 'choice',
                options: [
                  { at: 'campaign', label: 'eviChooseCampaign' },
                  { at: 'organic', label: 'eviChooseOrganic' },
                ],
              },
              { field: 'eviReason', fill: 'reason', at: 'reason' },
              { button: 'eviSave', main: true, at: 'save' },
            ],
          },
          {
            card: 'eviDecisions',
            at: 'decided',
            when: 'saved',
            parts: [{ rows: [{ title: w('You', 'أنت'), icon: 'user', note: { from: 'reason' } }] }],
          },
        ],
      },
    },
    start: { page: 'orders' },
    scenes: [
      {
        say: w(
          'Press the number of paid orders in a report, then “{eviOpen}” on one of them.',
          'اضغط عدد الطلبات المدفوعة في تقرير، ثم «{eviOpen}» على أحدها.',
        ),
        look: 'sara',
        press: 'open-sara',
        then: { page: 'proof' },
      },
      {
        say: w(
          'Every step has its date, from the ad to the payment. The mark shows which click gets the sale.',
          'لكل خطوة تاريخها، من الإعلان إلى الدفع. تبيّن العلامة النقرة التي تُنسب إليها العملية.',
        ),
        look: 'steps',
      },
      {
        say: w(
          'Karim came without a trace. The app does not guess: his sale stays under “{jUnknown}”.',
          'جاء كريم دون أثر. التطبيق لا يخمّن: تبقى عمليته تحت «{jUnknown}».',
        ),
        show: { page: 'gap' },
        look: 'unknown',
      },
      {
        say: w(
          'If he told you which ad he saw, choose the source by hand and write how you know.',
          'إذا أخبرك بالإعلان الذي رآه، فاختر المصدر يدويًا واكتب كيف عرفت.',
        ),
        show: {
          form: true,
          editing: true,
          choice: 'campaign',
          reason: w('He showed me the ad in the shop', 'أراني الإعلان في المتجر'),
        },
        look: 'form',
        press: 'save',
        then: { editing: false, saved: true },
      },
      {
        say: w(
          'The reports count it now. Your name and reason stay here for everyone who reads them. You can change it later.',
          'أصبحت التقارير تحسبه. يبقى اسمك وسببك هنا لكل من يقرؤها. يمكنك تغييره لاحقًا.',
        ),
        look: 'decided',
      },
    ],
    practice: {
      start: { page: 'orders' },
      tasks: [
        {
          ask: w(
            'Where did the sale of the desk come from? Open its evidence.',
            'من أين جاءت عملية بيع المكتب؟ افتح دليلها.',
          ),
          press: 'open-karim',
          hint: w('Karim bought the desk.', 'كريم هو من اشترى المكتب.'),
          then: { page: 'gap' },
        },
        {
          ask: w(
            'Nothing is recorded, but he showed you the ad. Set the source yourself.',
            'لا يوجد تسجيل، لكنه أراك الإعلان. حدد المصدر بنفسك.',
          ),
          press: 'match',
          hint: w('The button stands under the steps.', 'الزر تحت الخطوات.'),
          then: { form: true, editing: true },
        },
        {
          ask: w('It was a campaign. Choose that.', 'كانت حملة. اختر ذلك.'),
          press: 'campaign',
          hint: w('Look at “{eviChoice}”.', 'انظر إلى «{eviChoice}».'),
          then: { choice: 'campaign' },
        },
        {
          ask: w('Write how you know it, and save.', 'اكتب كيف عرفت ثم احفظ.'),
          press: 'save',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          into: 'reason',
          hint: w(
            'Write in “{eviReason}”, then press “{eviSave}”.',
            'اكتب في «{eviReason}» ثم اضغط «{eviSave}».',
          ),
          then: { editing: false, saved: true },
        },
      ],
    },
    real: {
      href: '/overview/campaigns',
      stops: [
        {
          at: '{attProof}',
          say: w(
            'Press a number in this part. The list of its paid orders opens.',
            'اضغط رقمًا في هذا الجزء. تُفتح قائمة طلباته المدفوعة.',
          ),
          wait: loading,
        },
        {
          at: '{eviOpen}',
          say: w(
            'Each paid order has this link. Opening it changes nothing.',
            'لكل طلب مدفوع هذا الرابط. فتحه لا يغيّر شيئًا.',
          ),
          wait: w(
            'Press a number under “{attProof}”. The next step appears in the list.',
            'اضغط رقمًا تحت «{attProof}». تظهر الخطوة التالية في القائمة.',
          ),
        },
        {
          at: '{eviMatch}',
          say: w(
            'What you save here changes the reports for everyone. “{eviAutomatic}” takes it back.',
            'ما تحفظه هنا يغيّر التقارير للجميع. ويلغيه خيار «{eviAutomatic}».',
          ),
          wait: w('Open the evidence of an order first.', 'افتح دليل أحد الطلبات أولًا.'),
        },
      ],
    },
  },

  'advert-costs': {
    pages: {
      campaigns: {
        title: 'overview',
        nav: 'overview',
        blocks: [
          {
            at: 'numbers',
            unless: 'done',
            figures: [
              { label: 'costPayers', value: 12 },
              { label: 'costPerPayer', value: w('Not known', 'غير معروفة') },
              { label: 'repReturnTimes', value: w('Not known', 'غير معروف') },
            ],
          },
          {
            at: 'numbers',
            when: 'done',
            figures: [
              { label: 'costPayers', value: 12 },
              { label: 'costPerPayer', value: { money: 5000 } },
              { label: 'repReturnTimes', value: 6.4 },
            ],
          },
          {
            card: 'costSources',
            at: 'sources',
            parts: [{ button: 'costConnect', icon: 'link', at: 'accounts' }],
          },
          { button: 'spendTitle', icon: 'attach', at: 'import', unless: 'done' },
          { state: ['good', w('2 costs added', 'أُضيفت تكلفتان')], when: 'done', at: 'added' },
        ],
      },
      file: {
        title: 'spendTitle',
        nav: 'overview',
        blocks: [
          { heading: 'repStepFile' },
          { drop: 'spendFile', at: 'drop' },
          { button: 'spendFile', icon: 'attach', main: true, at: 'choose' },
          {
            text: w(
              'One line for each campaign and day. Dates like 2026-03-01.',
              'سطر لكل حملة ويوم. التاريخ مثل 2026-03-01.',
            ),
            quiet: true,
          },
        ],
      },
      columns: {
        title: 'spendTitle',
        nav: 'overview',
        blocks: [
          { heading: 'repStepColumns' },
          {
            at: 'columns',
            rows: [
              { title: 'spendSource', end: w('platform', 'platform') },
              { title: 'spendCampaign', end: w('campaign name', 'campaign name') },
              { title: 'spendDate', end: w('day', 'day') },
              { title: 'spendAmount', end: w('amount spent', 'amount spent') },
            ],
          },
          { button: 'spendCheck', main: true, at: 'check' },
        ],
      },
      review: {
        title: 'spendTitle',
        nav: 'overview',
        blocks: [
          { heading: 'repStepSave' },
          {
            card: 'spendCovers',
            at: 'covers',
            parts: [
              {
                rows: [
                  { title: 'repFrom', end: { date: '2026-03-01' } },
                  { title: 'repThrough', end: { date: '2026-03-31' } },
                ],
              },
            ],
          },
          {
            at: 'lines',
            rows: [
              {
                title: w('Autumn lamps', 'مصابيح الخريف'),
                end: { money: 36000 },
                state: ['good', w('New', 'جديدة')],
              },
              {
                title: w('Desk week', 'أسبوع المكاتب'),
                end: { money: 24000 },
                state: ['good', w('New', 'جديدة')],
              },
            ],
          },
          { button: 'spendCommit', main: true, at: 'commit' },
        ],
      },
    },
    start: { page: 'campaigns' },
    scenes: [
      {
        say: w(
          'Without costs, nobody can say what a customer cost you. A connected ad account brings them by itself.',
          'دون التكاليف لا يعرف أحد كم كلّفك العميل. الحساب الإعلاني المرتبط يجلبها وحده.',
        ),
        look: 'numbers',
      },
      {
        say: w(
          'For any other ads, press “{spendTitle}”. The owner connects accounts under “{costConnect}”.',
          'لأي إعلانات أخرى، اضغط «{spendTitle}». يربط المالك الحسابات من «{costConnect}».',
        ),
        look: 'import',
        press: 'import',
        then: { page: 'file' },
      },
      {
        say: w(
          'Choose your CSV file, then say which column holds the source, the campaign, the date and the amount.',
          'اختر ملف CSV، ثم حدد عمود المصدر وعمود الحملة وعمود التاريخ وعمود المبلغ.',
        ),
        show: { page: 'columns' },
        look: 'columns',
        press: 'check',
        then: { page: 'review' },
      },
      {
        say: w(
          'Nothing is saved yet. Check the days: a campaign without a line in the file counts as zero cost on them.',
          'لم يُحفظ شيء بعد. راجع الأيام: الحملة التي لا سطر لها في الملف تُحسب تكلفتها صفرًا فيها.',
        ),
        look: 'covers',
      },
      {
        say: w(
          'Press “{spendCommit}”. The same file a second time changes nothing.',
          'اضغط «{spendCommit}». استيراد الملف نفسه مرة ثانية لا يغيّر شيئًا.',
        ),
        look: 'commit',
        press: 'commit',
        then: { page: 'campaigns', done: true },
      },
    ],
    practice: {
      start: { page: 'campaigns' },
      tasks: [
        {
          ask: w('Bring in a file with costs.', 'استورد ملفًا فيه التكاليف.'),
          press: 'import',
          hint: w('The button stands under the numbers.', 'الزر تحت الأرقام.'),
          then: { page: 'file' },
        },
        {
          ask: w('Choose the file.', 'اختر الملف.'),
          press: 'choose',
          hint: w('Press the button under the box.', 'اضغط الزر تحت المربع.'),
          then: { page: 'columns' },
        },
        {
          ask: w('The columns match. Check the file.', 'الأعمدة متطابقة. افحص الملف.'),
          press: 'check',
          hint: w('The button stands under the columns.', 'الزر تحت الأعمدة.'),
          then: { page: 'review' },
        },
        {
          ask: w(
            'The file is about all of March, as it says. Save the costs.',
            'الملف عن مارس كله كما هو مكتوب. احفظ التكاليف.',
          ),
          press: 'commit',
          hint: w('Press “{spendCommit}”.', 'اضغط «{spendCommit}».'),
          then: { page: 'campaigns', done: true },
        },
      ],
    },
    check: {
      ask: w(
        'Your file has only Autumn lamps. You say it covers all of March. What does Desk week cost in March?',
        'في ملفك حملة «مصابيح الخريف» فقط. قلت إنه يغطي مارس كله. كم تكلفة «أسبوع المكاتب» في مارس؟',
      ),
      answers: [
        {
          text: w('Zero', 'صفر'),
          right: true,
          because: w(
            'So its return would look far too good. Put every campaign of those days in the file.',
            'لذلك سيبدو عائدها أفضل من الحقيقة بكثير. ضع في الملف كل حملات تلك الأيام.',
          ),
        },
        {
          text: w('It stays unknown', 'تبقى غير معروفة'),
          because: w(
            'You said that the file speaks for these days, so a missing line means that nothing was spent.',
            'قلت إن الملف يغطي هذه الأيام، فالسطر الناقص يعني أنه لم يُنفق شيء.',
          ),
        },
      ],
    },
    real: {
      href: '/overview/campaigns',
      stops: [
        {
          at: '{costSources}',
          say: w(
            'See here which costs the app knows, and which account sends them.',
            'اعرف هنا ما التكاليف المعروفة وأي حساب يرسلها.',
          ),
          wait: w(
            'Only people who see the whole business have this part.',
            'يظهر هذا الجزء لمن يرى النشاط كله فقط.',
          ),
        },
        {
          at: '{spendTitle}',
          say: w(
            'Open it to choose a file. The app checks it before anything counts.',
            'افتحه لاختيار ملف. يفحصه التطبيق قبل أن يُحسب أي شيء.',
          ),
          wait: w(
            'Only people who see the whole business have this part.',
            'يظهر هذا الجزء لمن يرى النشاط كله فقط.',
          ),
        },
      ],
    },
  },

  'confirm-payments': {
    pages: {
      review: {
        title: 'toReview',
        nav: 'sales',
        blocks: [
          {
            card: null,
            at: 'bank',
            parts: [
              {
                rows: [
                  {
                    title: w('In your bank: S. Khaled', 'في حسابك البنكي: س. خالد'),
                    note: w('Reference TR 5521', 'المرجع TR 5521'),
                    icon: 'card',
                    end: { money: 32000 },
                  },
                ],
              },
            ],
          },
          {
            card: 'claimsTitle',
            at: 'claims',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Passed on by Omar', 'نقله عمر'),
                    end: { money: 32000 },
                    state: ['good', 'factPaid'],
                    when: 'paid',
                  },
                  {
                    title: sara,
                    person: true,
                    note: w('Passed on by Omar', 'نقله عمر'),
                    end: { money: 32000 },
                    unless: 'paid',
                  },
                ],
              },
              {
                line: [
                  { button: 'claimFound', at: 'found' },
                  { button: 'claimNotFound', at: 'missing-sara' },
                ],
                unless: 'paid',
              },
            ],
          },
          {
            card: null,
            at: 'second',
            when: 'two',
            parts: [
              {
                rows: [
                  {
                    title: karim,
                    person: true,
                    note: w('Sent a picture of a transfer', 'أرسل صورة تحويل'),
                    end: { money: 86000 },
                    unless: 'denied',
                  },
                  {
                    title: karim,
                    person: true,
                    note: { from: 'why' },
                    end: { money: 86000 },
                    state: ['wait', 'awaiting'],
                    when: 'denied',
                  },
                ],
              },
              {
                line: [
                  { button: 'claimFound', at: 'found-karim' },
                  { button: 'claimNotFound', at: 'missing' },
                ],
                unless: 'answered',
              },
            ],
          },
          {
            card: 'recordedByHand',
            at: 'recorded',
            unless: 'two',
            parts: [
              {
                rows: [
                  {
                    title: mona,
                    person: true,
                    note: 'payCash',
                    end: { money: 9500 },
                    state: ['wait', w('Waits', 'في الانتظار')],
                  },
                ],
              },
            ],
          },
          {
            ask: 'claimFound',
            at: 'form',
            when: 'form',
            parts: [
              { field: 'paymentMethod', value: 'payBank' },
              { field: 'paymentReference', fill: 'reference', at: 'reference' },
              { button: 'confirmPayment', main: true, at: 'confirm' },
            ],
          },
          {
            ask: 'claimNotFound',
            at: 'denial',
            when: 'denial',
            parts: [
              { field: 'claimNotFoundWhy', fill: 'why', at: 'why' },
              { button: 'claimNotFoundSay', main: true, at: 'say' },
            ],
          },
        ],
      },
      site: {
        title: 'toReview',
        nav: 'sales',
        blocks: [
          { button: 'compareSite', icon: 'refresh', at: 'compare' },
          {
            card: 'recordedByHand',
            at: 'recorded',
            parts: [
              { rows: [{ title: mona, person: true, note: 'payCash', end: { money: 9500 } }] },
              {
                line: [
                  { button: 'confirmPayment', at: 'approve' },
                  { button: 'refusePayment', at: 'refuse' },
                ],
              },
            ],
          },
          {
            card: 'siteReports',
            at: 'reports',
            parts: [
              {
                rows: [
                  {
                    title: w('Order 1043', 'الطلب 1043'),
                    note: w('Paid on the website, unknown here', 'دُفع على الموقع وغير معروف هنا'),
                    icon: 'globe',
                    end: { money: 32000 },
                  },
                ],
              },
              {
                line: [
                  { button: 'countSale', at: 'count' },
                  { button: 'closeReport', at: 'close' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'review' },
    scenes: [
      {
        say: w(
          'Sara says she paid. A picture of a transfer is no proof. Look for the money in your bank account first.',
          'تقول سارة إنها دفعت. صورة التحويل ليست دليلًا. ابحث أولًا عن المال في حسابك البنكي.',
        ),
        look: 'claims',
      },
      {
        say: w(
          'The same amount is really there. Now press “{claimFound}”.',
          'المبلغ نفسه موجود فعلًا. الآن اضغط «{claimFound}».',
        ),
        look: 'bank',
        press: 'found',
        then: { form: true },
      },
      {
        say: w(
          'Copy the reference from the bank. From now on it is a sale. You cannot take this back here, only record a refund.',
          'انسخ المرجع من البنك. من الآن هي عملية بيع. لا يمكنك التراجع هنا، بل تسجيل استرداد فقط.',
        ),
        show: { reference: 'TR 5521' },
        look: 'form',
        press: 'confirm',
        then: { form: false, paid: true },
      },
      {
        say: w(
          'Is the money not there? Say so and write why. Your team sees it, and the order still waits for payment.',
          'ألم يصل المال؟ أبلغ بذلك واكتب السبب. يراه فريقك، ويبقى الطلب بانتظار الدفع.',
        ),
        show: {
          two: true,
          denial: true,
          why: w('No such amount since Monday', 'لا يوجد هذا المبلغ منذ الاثنين'),
        },
        look: 'denial',
        press: 'say',
        then: { denial: false, denied: true, answered: true },
      },
      {
        say: w(
          'Cash and transfers that a colleague typed in wait here too. A second person confirms them, not the one who wrote them down.',
          'النقد والتحويلات التي سجلها زميل تنتظر هنا أيضًا. يؤكدها شخص ثانٍ، لا من سجلها.',
        ),
        show: { page: 'site' },
        look: 'recorded',
      },
    ],
    practice: {
      start: { page: 'review', two: true },
      tasks: [
        {
          ask: w(
            'Compare with the bank. One of the two has paid. Press “{claimFound}” there.',
            'قارن بالبنك. واحد من الاثنين دفع. اضغط «{claimFound}» عنده.',
          ),
          press: 'found',
          hint: w('Look for the same amount in the bank account.', 'ابحث عن المبلغ نفسه في الحساب البنكي.'),
          then: { form: true },
        },
        {
          ask: w(
            'Write the reference from the bank, TR 5521, and confirm.',
            'اكتب المرجع من البنك TR 5521 ثم أكّد.',
          ),
          press: 'confirm',
          writes: w('Write the reference first.', 'اكتب المرجع أولًا.'),
          into: 'reference',
          hint: w(
            'Write in the box, then press “{confirmPayment}”.',
            'اكتب في المربع ثم اضغط «{confirmPayment}».',
          ),
          then: { form: false, paid: true },
        },
        {
          ask: w(
            'Karim’s 860.00 is not in the bank. What do you press?',
            'مبلغ كريم 860.00 غير موجود في البنك. ماذا تضغط؟',
          ),
          press: 'missing',
          hint: w('Only money that arrived may be confirmed.', 'لا يُؤكد إلا المال الذي وصل.'),
          then: { denial: true },
        },
        {
          ask: w('Tell your team why.', 'أخبر فريقك بالسبب.'),
          press: 'say',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          into: 'why',
          hint: w(
            'Write in the box, then press “{claimNotFoundSay}”.',
            'اكتب في المربع ثم اضغط «{claimNotFoundSay}».',
          ),
          then: { denial: false, denied: true, answered: true },
        },
      ],
    },
    check: {
      ask: w(
        'A customer sends a clear picture of a bank transfer. Your account shows nothing. She wants her desk today. What do you do?',
        'أرسلت عميلة صورة واضحة لتحويل بنكي. حسابك لا يظهر شيئًا، وهي تريد مكتبها اليوم. ماذا تفعل؟',
      ),
      answers: [
        {
          text: w('Confirm it, the picture is clear', 'أؤكدها، فالصورة واضحة'),
          because: w(
            'A picture can be old or false. The order would count as paid, and the desk could leave for nothing.',
            'قد تكون الصورة قديمة أو مزورة. سيُحسب الطلب مدفوعًا، وقد يخرج المكتب دون مقابل.',
          ),
        },
        {
          text: w('Not confirm it until the money is in the account', 'لا أؤكدها حتى يصل المال إلى الحساب'),
          right: true,
          because: w(
            'Only the account shows that money arrived. Ask her for the reference and look again.',
            'الحساب وحده يبيّن أن المال وصل. اطلب منها المرجع وابحث مرة أخرى.',
          ),
        },
      ],
    },
    real: {
      href: '/sales/review',
      stops: [
        {
          at: '{claimsTitle}',
          say: w(
            'These are real payments. Keep your bank account open beside this page.',
            'هذه دفعات حقيقية. أبقِ حسابك البنكي مفتوحًا بجانب هذه الصفحة.',
          ),
          wait: w(
            'This part shows only while a customer’s payment waits.',
            'يظهر هذا الجزء فقط عندما تنتظر دفعة من عميل.',
          ),
        },
        {
          at: '{recordedByHand}',
          say: w(
            'If the money never came, press “{refusePayment}” and write why.',
            'إذا لم يصل المال أبدًا، اضغط «{refusePayment}» واكتب السبب.',
          ),
          wait: w(
            'This part shows only while such a payment waits.',
            'يظهر هذا الجزء فقط عندما تنتظر دفعة من هذا النوع.',
          ),
        },
        {
          at: '{siteReports}',
          say: w(
            'Your website reported a payment without a matching order. Look at both, then press “{sameMoney}” or “{countSale}”, or close the report with a reason.',
            'أبلغ موقعك عن دفعة لا يقابلها طلب. راجع الاثنين، ثم اضغط «{sameMoney}» أو «{countSale}»، أو أغلق البلاغ مع ذكر السبب.',
          ),
          wait: w(
            'This part shows only while a report does not match.',
            'يظهر هذا الجزء فقط عند وجود بلاغ غير مطابق.',
          ),
        },
      ],
    },
  },

  'decide-sale': {
    pages: {
      requests: {
        title: 'ownerRequests',
        nav: 'sales',
        blocks: [
          {
            card: w('Oak lamp, Sara Khaled', 'مصباح بلوط، سارة خالد'),
            at: 'request',
            end: ['plain', { money: 32000 }],
            unless: 'decided',
            parts: [
              {
                rows: [
                  {
                    title: w('From Omar to Lina', 'من عمر إلى لينا'),
                    note: w('“I sent the first offer”, asked by Lina', '«أنا من أرسل أول عرض»، طلبته لينا'),
                    icon: 'users',
                    at: 'why',
                  },
                ],
              },
              {
                line: [
                  { button: 'ownerApprove', main: true, at: 'approve' },
                  { button: 'ownerRefuse', at: 'keep-first' },
                ],
              },
            ],
          },
          {
            card: w('Desk, Karim Adel', 'مكتب، كريم عادل'),
            at: 'second',
            end: ['plain', { money: 86000 }],
            when: 'more',
            parts: [
              {
                rows: [
                  {
                    title: w('From Lina to Omar', 'من لينا إلى عمر'),
                    note: w('“I know this customer”, asked by Omar', '«أعرف هذا العميل»، طلبه عمر'),
                    icon: 'users',
                  },
                ],
              },
              {
                line: [
                  { button: 'ownerApprove', at: 'give' },
                  { button: 'ownerRefuse', at: 'keep' },
                ],
              },
            ],
          },
          {
            at: 'results',
            board: [
              {
                title: w('Omar’s results', 'نتائج عمر'),
                cards: [
                  { title: lamp, icon: 'coins', end: { money: 32000 }, unless: 'decided' },
                  { title: bookcase, icon: 'coins', end: { money: 64000 } },
                ],
              },
              {
                title: w('Lina’s results', 'نتائج لينا'),
                cards: [
                  {
                    title: lamp,
                    icon: 'coins',
                    end: { money: 32000 },
                    state: ['good', w('New', 'جديد')],
                    when: 'decided',
                  },
                  { title: desk, icon: 'coins', end: { money: 86000 } },
                ],
              },
            ],
          },
          {
            ask: 'ownerRefuse',
            at: 'refusal',
            when: 'refusing',
            parts: [
              { field: 'ownerRefuseWhy', fill: 'reason', at: 'reason' },
              { button: 'ownerRefuse', main: true, at: 'send' },
            ],
          },
        ],
      },
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            at: 'proof',
            card: null,
            parts: [
              {
                message: w('Offer: oak lamp, 320.00', 'عرض: مصباح بلوط، 320.00'),
                from: 'team',
                meta: w('Lina, Monday', 'لينا، الاثنين'),
              },
              {
                message: w('You can pay with this link.', 'يمكنك الدفع عبر هذا الرابط.'),
                from: 'team',
                meta: w('Omar, Tuesday', 'عمر، الثلاثاء'),
              },
            ],
          },
        ],
      },
      closed: {
        title: 'targetsLink',
        nav: 'sales',
        blocks: [
          {
            card: 'commissionTitle',
            at: 'months',
            parts: [
              {
                rows: [
                  {
                    title: w('February', 'فبراير'),
                    note: w('Closed by the owner', 'أغلقه المالك'),
                    icon: 'lock',
                    end: { money: 12400 },
                  },
                  { title: w('March', 'مارس'), note: w('Still open', 'ما زال مفتوحًا'), end: { money: 9300 } },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'requests' },
    scenes: [
      {
        say: w(
          'Lina says that a paid sale is hers and not Omar’s. Her reason stands on the request.',
          'تقول لينا إن عملية مدفوعة تخصها ولا تخص عمر. سببها مكتوب في الطلب.',
        ),
        look: 'request',
      },
      {
        say: w(
          'Open the chat before you decide. Lina did send the first offer.',
          'افتح المحادثة قبل أن تقرر. لينا هي فعلًا من أرسل أول عرض.',
        ),
        show: { page: 'chat' },
        look: 'proof',
      },
      {
        say: w(
          'Approve, and the sale moves from Omar’s results to Lina’s. Both are told, and the log keeps your decision.',
          'وافق، فتنتقل العملية من نتائج عمر إلى نتائج لينا. يصل الخبر إلى الاثنين، ويحفظ السجل قرارك.',
        ),
        show: { page: 'requests' },
        look: 'results',
        press: 'approve',
        then: { decided: true },
      },
      {
        say: w(
          'Does it belong where it is? Press “{ownerRefuse}” and say why. The person who asked reads your words.',
          'هل العملية في مكانها الصحيح؟ اضغط «{ownerRefuse}» واذكر السبب. يقرأ كلماتك من طلب التغيير.',
        ),
        show: { more: true, refusing: true, reason: w('Lina sent the offer', 'لينا هي من أرسل العرض') },
        look: 'refusal',
        press: 'send',
        then: { refusing: false, more: false },
      },
      {
        say: w(
          'Commission follows the sale. A month that the owner has closed stays as it is, so decide before that.',
          'تتبع العمولة عملية البيع. الشهر الذي أغلقه المالك يبقى كما هو، لذلك قرر قبل الإغلاق.',
        ),
        show: { page: 'closed' },
        look: 'months',
      },
    ],
    practice: {
      start: { page: 'requests', more: true },
      tasks: [
        {
          ask: w(
            'Lina sent the first offer for the lamp. Give her the sale.',
            'لينا أرسلت أول عرض للمصباح. انسب إليها العملية.',
          ),
          press: 'approve',
          hint: w('It is the request about the oak lamp.', 'هو الطلب الذي يخص مصباح البلوط.'),
          then: { decided: true },
        },
        {
          ask: w(
            'Omar only knows Karim. Leave the desk with Lina.',
            'عمر يعرف كريم فقط. أبقِ المكتب لدى لينا.',
          ),
          press: 'keep',
          hint: w('Press “{ownerRefuse}”.', 'اضغط «{ownerRefuse}».'),
          then: { refusing: true },
        },
        {
          ask: w('Tell Omar why.', 'أخبر عمر بالسبب.'),
          press: 'send',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          into: 'reason',
          hint: w('Write in the box, then press the button under it.', 'اكتب في المربع ثم اضغط الزر تحته.'),
          then: { refusing: false, more: false },
        },
      ],
    },
    check: {
      ask: w(
        'You asked for a sale to move to you. May you approve it yourself?',
        'طلبت أن تُنسب إليك عملية بيع. هل يمكنك الموافقة على ذلك بنفسك؟',
      ),
      answers: [
        {
          text: w('Yes, a manager may decide', 'نعم، يحق للمشرف أن يقرر'),
          because: w(
            'Not about a sale that you asked for or would get. The buttons are missing there.',
            'ليس في عملية طلبتها أو ستحصل عليها. لا تظهر الأزرار فيها.',
          ),
        },
        {
          text: w('No, another manager decides', 'لا، يقرر مشرف آخر'),
          right: true,
          because: w(
            'Only where a single person is in charge can they decide alone, and the log says so.',
            'يقرر الشخص وحده فقط عندما لا يوجد مسؤول غيره، ويذكر السجل ذلك.',
          ),
        },
      ],
    },
    real: {
      href: '/sales/owners',
      stops: [
        {
          at: '{ownerApprove}',
          say: w(
            'This changes the results of two real colleagues. Read the chat first.',
            'يغيّر هذا نتائج زميلين حقيقيين. اقرأ المحادثة أولًا.',
          ),
          wait: w(
            'Nobody has asked for a new owner that you may decide about. Requests appear on this page.',
            'لا يوجد طلب يمكنك أن تقرر فيه الآن. تظهر الطلبات في هذه الصفحة.',
          ),
        },
        {
          at: '{backToSales}',
          say: w(
            'Staff ask for a new owner from the order itself.',
            'يطلب الموظفون تغيير صاحب البيع من الطلب نفسه.',
          ),
          wait: w('This link stands on top of the page.', 'هذا الرابط في أعلى الصفحة.'),
        },
      ],
    },
  },

  'review-replies': {
    pages: {
      review: {
        title: 'reviewTitle',
        nav: 'overview',
        blocks: [
          {
            choice: null,
            at: 'views',
            chosen: 'view',
            options: [
              { at: 'open', label: 'reviewOpen' },
              { at: 'sample', label: 'reviewDrawn' },
              { at: 'answered', label: 'reviewAnswered' },
              { at: 'settled', label: 'reviewDecided' },
            ],
          },
          {
            card: null,
            at: 'reply',
            unless: 'other',
            parts: [
              { message: w('How much is the oak lamp?', 'كم سعر مصباح البلوط؟'), from: 'customer' },
              { message: w('It is 280.00.', 'سعره 280.00.'), from: 'team', meta: omar },
              {
                at: 'finding',
                card: 'catPrice',
                unless: 'settled',
                parts: [
                  {
                    at: 'compare',
                    figures: [
                      { label: 'findingSaid', value: { money: 28000 } },
                      { label: 'findingTrue', value: { money: 32000 } },
                    ],
                  },
                  { field: 'findingWhy', fill: 'reason', at: 'reason' },
                  {
                    line: [
                      { button: 'findingConfirm', main: true, at: 'confirm' },
                      { button: 'findingDismiss', at: 'dismiss' },
                    ],
                  },
                ],
              },
              { state: ['good', 'reviewSettled'], at: 'saved', when: 'settled' },
              { button: 'reviewSeeMessage', icon: 'inbox', at: 'see', when: 'settled' },
            ],
          },
          {
            card: null,
            at: 'random',
            when: 'other',
            parts: [
              { message: w('Do you deliver on Friday?', 'هل توصلون يوم الجمعة؟'), from: 'customer' },
              {
                message: w('Yes, between 10 and 14.', 'نعم، بين 10 و14.'),
                from: 'team',
                meta: lina,
              },
              {
                line: [
                  { button: 'reviewClear', at: 'clear' },
                  { button: 'reviewReport', at: 'report' },
                ],
                unless: 'fine',
              },
              {
                state: ['good', 'reviewDecided'],
                when: 'fine',
              },
            ],
          },
        ],
      },
      voice: {
        title: 'reviewTitle',
        nav: 'overview',
        blocks: [
          {
            card: 'voiceNote',
            at: 'voice',
            parts: [
              { message: w('How much is the desk?', 'كم سعر المكتب؟'), from: 'customer' },
              { button: w('Play 0:04', 'تشغيل 0:04'), icon: 'play', at: 'play' },
              {
                message: w('It is 680.00.', 'سعره 680.00.'),
                from: 'team',
                meta: lina,
                unless: 'heard',
              },
              {
                message: w('It is 860.00.', 'سعره 860.00.'),
                from: 'team',
                meta: lina,
                when: 'heard',
                at: 'right',
              },
              { button: 'wordsCorrect', icon: 'edit', at: 'correct', unless: 'typing' },
              { field: 'wordsField', fill: 'words', at: 'words', when: 'typing' },
              { button: 'wordsSave', main: true, at: 'save', when: 'typing' },
            ],
          },
        ],
      },
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('It is 280.00.', 'سعره 280.00.'), from: 'team', meta: omar },
          {
            message: w(
              'I made a mistake. The lamp is 320.00. I am sorry.',
              'أخطأت في السعر. المصباح بـ 320.00. أعتذر منك.',
            ),
            from: 'team',
            meta: omar,
            at: 'correction',
          },
        ],
      },
    },
    start: { page: 'review', view: 'open' },
    scenes: [
      {
        say: w(
          'The app compares replies with your prices, offers and rules. It can be wrong, so a person decides.',
          'يقارن التطبيق الردود بأسعارك وعروضك وقواعدك. قد يخطئ، لذلك القرار لشخص.',
        ),
        look: 'finding',
      },
      {
        say: w(
          'Omar wrote 280.00, and the lamp cost 320.00 at that moment. Say why you decide so, and confirm.',
          'كتب عمر 280.00، وكان سعر المصباح وقتها 320.00. اذكر سبب قرارك ثم أكّد.',
        ),
        show: { reason: w('The price list says 320.00', 'السعر في القائمة 320.00') },
        look: 'confirm',
        press: 'confirm',
        then: { settled: true },
      },
      {
        say: w(
          'Omar is told, and he can answer once. Sara got no message, so somebody writes her the right price in the chat.',
          'يُبلَّغ عمر ويمكنه الرد مرة واحدة. لم تصل سارة أي رسالة، لذلك يكتب لها أحد السعر الصحيح في المحادثة.',
        ),
        look: 'saved',
        press: 'see',
        then: { page: 'chat' },
      },
      {
        say: w(
          'Lina answered by voice, and the app heard 680 for 860. Listen, press “{wordsCorrect}” and save what she said.',
          'ردت لينا بالصوت، وسمع التطبيق 680 بدلًا من 860. استمع، واضغط «{wordsCorrect}»، واحفظ ما قالته.',
        ),
        show: { page: 'voice', typing: true, words: w('It is 860.00.', 'سعره 860.00.') },
        look: 'save',
        press: 'save',
        then: { typing: false, heard: true },
      },
      {
        say: w(
          '“{reviewDrawn}” holds replies taken at random. Say that one is fine, or report an error the app missed.',
          'تعرض «{reviewDrawn}» ردودًا اختيرت عشوائيًا. أكد أن الرد سليم، أو سجّل خطأ لم يلاحظه التطبيق.',
        ),
        show: { page: 'review', view: 'sample', other: true },
        look: 'random',
        press: 'clear',
        then: { fine: true },
      },
    ],
    practice: {
      start: { page: 'review', view: 'open' },
      tasks: [
        {
          ask: w('Is the price wrong? Write why, and decide.', 'هل السعر خاطئ؟ اكتب السبب ثم قرر.'),
          press: 'confirm',
          writes: w('Write your reason first.', 'اكتب سبب قرارك أولًا.'),
          into: 'reason',
          hint: w(
            'Compare the two amounts, then press “{findingConfirm}”.',
            'قارن المبلغين ثم اضغط «{findingConfirm}».',
          ),
          then: { settled: true },
        },
        {
          ask: w(
            'Sara still believes 280.00. Go to her chat.',
            'ما زالت سارة تعتقد أن السعر 280.00. اذهب إلى محادثتها.',
          ),
          press: 'see',
          hint: w('The button is under the reply.', 'الزر تحت الرد.'),
          then: { page: 'chat' },
        },
      ],
    },
    check: {
      ask: w(
        'You confirmed that a price in a reply was wrong. What does the customer see?',
        'أكدت أن السعر في أحد الردود خاطئ. ماذا يرى العميل؟',
      ),
      answers: [
        {
          text: w('Nothing yet', 'لا شيء بعد'),
          right: true,
          because: w(
            'Your decision stays inside the team. Somebody has to write the right price in the chat.',
            'يبقى قرارك داخل الفريق. يجب أن يكتب أحد السعر الصحيح في المحادثة.',
          ),
        },
        {
          text: w('A message with the right price', 'رسالة بالسعر الصحيح'),
          because: w(
            'No message goes out. Until somebody writes, the customer believes the wrong price.',
            'لا تخرج أي رسالة. إلى أن يكتب أحد، يصدق العميل السعر الخاطئ.',
          ),
        },
      ],
    },
    real: {
      href: '/review',
      stops: [
        {
          at: '{reviewOpen}',
          say: w(
            'Here you can also write what the reply should have said, and name the rule it breaks.',
            'هنا يمكنك أيضًا كتابة الصياغة الصحيحة للرد، وذكر القاعدة التي خالفها.',
          ),
          wait: loading,
        },
        {
          at: '{qualityTitle}',
          say: w(
            'Only errors that a person confirmed count here. After an answer choose “{findingReopen}” or “{findingUphold}”.',
            'لا تُحسب هنا إلا الأخطاء التي أكدها شخص. وبعد وصول إجابة، اختر «{findingReopen}» أو «{findingUphold}».',
          ),
          wait: w('This part appears once replies are checked.', 'يظهر هذا الجزء بعد فحص الردود.'),
        },
        {
          at: '{guideTitle}',
          say: w(
            'These are your rules for a good reply. You can name the broken rule when you confirm an error.',
            'هذه قواعدك للرد الجيد. يمكنك ذكر القاعدة المخالَفة عندما تؤكد خطأ.',
          ),
          wait: w('It shows once your business has written a guide.', 'يظهر بعد أن يكتب نشاطك دليلًا.'),
        },
      ],
    },
  },

  'team-shifts': {
    pages: {
      team: {
        title: 'shiftTeamTitle',
        blocks: [
          {
            card: 'shiftToDecide',
            at: 'decide',
            unless: 'done',
            parts: [
              {
                rows: [
                  {
                    title: omar,
                    person: true,
                    note: w('“I forgot to press Return to work”', '«نسيت الضغط على العودة إلى العمل»'),
                  },
                ],
              },
              {
                at: 'times',
                figures: [
                  { label: 'shiftBefore', value: w('09:00 to 13:00', '09:00 إلى 13:00') },
                  { label: 'shiftAfter', value: w('09:00 to 17:00', '09:00 إلى 17:00') },
                ],
              },
              { field: 'shiftDecision', fill: 'reason', at: 'reason' },
              {
                line: [
                  { button: 'shiftApprove', main: true, at: 'approve' },
                  { button: 'shiftRefuse', at: 'refuse' },
                ],
              },
            ],
          },
          {
            card: 'shiftWhoWhen',
            at: 'who',
            parts: [
              {
                rows: [
                  {
                    title: lina,
                    person: true,
                    note: w('Since 09:00', 'منذ 09:00'),
                    end: { minutes: 210 },
                    state: ['good', w('On shift', 'في الوردية')],
                    at: 'lina',
                  },
                  {
                    title: huda,
                    person: true,
                    note: w('Since 08:30', 'منذ 08:30'),
                    end: { minutes: 225 },
                    state: ['wait', w('On a break', 'في استراحة')],
                    at: 'huda',
                  },
                  {
                    title: omar,
                    person: true,
                    note: w('Yesterday', 'أمس'),
                    end: { minutes: 240 },
                    state: ['plain', w('Away', 'غائب')],
                    unless: 'done',
                    at: 'omar',
                  },
                  {
                    title: omar,
                    person: true,
                    note: w('Yesterday', 'أمس'),
                    end: { minutes: 480 },
                    state: ['good', w('Corrected', 'صُحّح')],
                    when: 'done',
                    at: 'omar',
                  },
                ],
              },
            ],
          },
        ],
      },
      huda: {
        title: huda,
        blocks: [
          { button: 'shiftTeamBack', at: 'back' },
          {
            at: 'hours',
            figures: [
              { label: 'shiftNet', value: { minutes: 225 } },
              { label: 'shiftBreaks', value: { minutes: 30 } },
              { label: 'shiftLost', value: { minutes: 12 } },
            ],
          },
          {
            card: 'shiftKept',
            at: 'day',
            parts: [
              {
                rows: [
                  { title: 'shiftStart', end: { time: '08:30' } },
                  { title: 'shiftBreak', end: { time: '11:00' } },
                  { title: 'shiftReturn', end: { time: '11:30' } },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'team', done: true },
    scenes: [
      {
        say: w(
          'See who works now, who has a break and how long each person worked. Press a name for the details.',
          'اعرف من يعمل الآن ومن في استراحة وكم عمل كل موظف. اضغط اسمًا لترى التفاصيل.',
        ),
        look: 'who',
        press: 'huda',
        then: { page: 'huda' },
      },
      {
        say: w(
          'A lost connection is shown and not taken off the hours. Your colleague sees the same page about themselves.',
          'يظهر انقطاع الاتصال ولا يُخصم من الساعات. يرى زميلك الصفحة نفسها عن نفسه.',
        ),
        look: 'hours',
      },
      {
        say: w(
          'Omar asks to correct yesterday. You see the recorded times beside the ones he asks for.',
          'يطلب عمر تصحيح يوم أمس. ترى الأوقات المسجلة بجانب الأوقات التي يطلبها.',
        ),
        show: { page: 'team', done: false },
        look: 'times',
      },
      {
        say: w(
          'Write a reason and decide. Omar reads it, and the recorded times stay in the log.',
          'اكتب السبب ثم قرر. يقرؤه عمر، وتبقى الأوقات المسجلة في السجل.',
        ),
        show: { reason: w('I saw you here until 17:00', 'رأيتك هنا حتى 17:00') },
        look: 'reason',
        press: 'approve',
        then: { done: true },
      },
      {
        say: w(
          'His hours are right again. Another manager decides about your own hours.',
          'أصبحت ساعاته صحيحة. أما ساعاتك أنت فيقرر بشأنها مشرف آخر.',
        ),
        look: 'who',
      },
    ],
    practice: {
      start: { page: 'team' },
      tasks: [
        {
          ask: w(
            'You saw Omar at work until 17:00. Write that, and accept his times.',
            'رأيت عمر يعمل حتى 17:00. اكتب ذلك واقبل أوقاته.',
          ),
          press: 'approve',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          into: 'reason',
          hint: w(
            'Write in the box, then press “{shiftApprove}”.',
            'اكتب في المربع ثم اضغط «{shiftApprove}».',
          ),
          then: { done: true },
        },
        {
          ask: w('When did Huda take her break? Open her day.', 'متى أخذت هدى استراحتها؟ افتح يومها.'),
          press: 'huda',
          hint: w('Press her name in the list.', 'اضغط اسمها في القائمة.'),
          then: { page: 'huda' },
        },
      ],
    },
    real: {
      href: '/shift/team',
      stops: [
        {
          at: '{shiftToDecide}',
          say: w(
            'Decide soon. A wrong time is clear today and forgotten next week.',
            'قرر سريعًا. الوقت الخاطئ واضح اليوم ومنسي بعد أسبوع.',
          ),
          wait: w(
            'This part shows only while somebody asks for a correction.',
            'يظهر هذا الجزء فقط عندما يطلب أحد تصحيحًا.',
          ),
        },
        {
          at: '{shiftWhoWhen}',
          say: w(
            'The arrows go to another day. “{shiftLeftOpen}”, if there are any, wait for a correction by that person.',
            'تنقلك الأسهم إلى يوم آخر. وإن ظهر قسم «{shiftLeftOpen}»، فعلى الموظف نفسه أن يطلب التصحيح.',
          ),
          wait: w('The times are still loading.', 'ما زالت الأوقات تُحمَّل.'),
        },
      ],
    },
  },

  'move-work': {
    pages: {
      tasks: {
        title: 'tasks',
        nav: 'tasks',
        blocks: [
          {
            card: 'tasksOverdue',
            at: 'late',
            parts: [
              {
                rows: [
                  {
                    title: karim,
                    person: true,
                    note: w('Omar: call about the desk', 'عمر: اتصل بشأن المكتب'),
                    end: { time: '09:30' },
                    state: ['bad', 'tasksOverdue'],
                  },
                ],
              },
              {
                line: [
                  { button: 'done', at: 'done' },
                  { button: 'reschedule', at: 'reschedule' },
                ],
              },
            ],
          },
          {
            card: 'today',
            at: 'today',
            parts: [
              {
                rows: [
                  {
                    title: sara,
                    person: true,
                    note: w('Omar: send the price', 'عمر: أرسل السعر'),
                    end: { time: '15:00' },
                  },
                ],
              },
            ],
          },
        ],
      },
      planned: {
        title: 'repPlanned',
        nav: 'overview',
        blocks: [
          {
            at: 'people',
            board: [
              {
                title: omar,
                cards: [
                  {
                    title: karim,
                    note: w('Call about the desk', 'اتصال بشأن المكتب'),
                    at: 'karim',
                    unless: 'chosen',
                  },
                  {
                    title: karim,
                    state: ['good', w('Chosen', 'مختارة')],
                    when: 'karimChosen',
                  },
                  {
                    title: sara,
                    note: w('Send the price', 'إرسال السعر'),
                    at: 'sara',
                    unless: 'chosen',
                  },
                  {
                    title: sara,
                    state: ['good', w('Chosen', 'مختارة')],
                    when: 'karimChosen',
                  },
                ],
              },
              {
                title: lina,
                cards: [
                  { title: mona, note: w('Ask about the size', 'السؤال عن المقاس') },
                  {
                    title: karim,
                    state: ['good', w('New', 'جديدة')],
                    when: 'given',
                  },
                  {
                    title: sara,
                    state: ['good', w('New', 'جديدة')],
                    when: 'given',
                  },
                ],
              },
            ],
          },
          { button: 'recChooseAll', icon: 'check', at: 'all', unless: 'chosen' },
          {
            card: 'recGive',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'dealGiveTo',
                chosen: 'to',
                options: [
                  { at: 'lina', label: lina },
                  { at: 'huda', label: huda },
                ],
              },
              { field: 'taskWhyMove', fill: 'reason', at: 'reason' },
              { button: 'recGive', main: true, at: 'give' },
            ],
          },
          { state: ['good', 'recGiven'], when: 'given', at: 'notice' },
        ],
      },
      chat: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            card: 'assignment',
            at: 'chat',
            parts: [
              { field: 'handOverTo', value: lina },
              {
                field: 'handOverNote',
                value: w(
                  'Omar is ill. He wants the desk by Friday.',
                  'عمر مريض. يريد العميل المكتب قبل الجمعة.',
                ),
              },
              { button: 'handOver', icon: 'leave', at: 'hand' },
            ],
          },
          { button: 'dealGive', icon: 'user', at: 'deal' },
        ],
      },
    },
    start: { page: 'tasks' },
    scenes: [
      {
        say: w(
          'Omar is ill, and his follow-ups come due. “{reschedule}” here gives a new time and keeps them with Omar.',
          'عمر مريض ومتابعاته حان وقتها. زر «{reschedule}» هنا يغيّر الوقت ويبقيها لدى عمر.',
        ),
        look: 'late',
      },
      {
        say: w(
          'To give them away, open “{overview}” and press “{repPlanned}”. Choose one, or up to 100.',
          'لإسنادها إلى غيره، افتح «{overview}» واضغط «{repPlanned}». اختر واحدة أو حتى 100.',
        ),
        show: { page: 'planned' },
        look: 'people',
        press: 'all',
        then: { chosen: true, karimChosen: true, form: true },
      },
      {
        say: w(
          'Choose the person and write why. You only see colleagues who can open these chats.',
          'اختر الشخص واكتب السبب. لا ترى إلا الزملاء الذين يمكنهم فتح هذه المحادثات.',
        ),
        show: { to: 'lina', reason: w('Omar is ill today', 'عمر مريض اليوم') },
        look: 'form',
      },
      {
        say: w(
          'All of them move together. Lina gets the reminders now, and customers notice nothing.',
          'تنتقل كلها معًا. تصل التذكيرات الآن إلى لينا، ولا يلاحظ العملاء شيئًا.',
        ),
        look: 'give',
        press: 'give',
        then: { karimChosen: false, form: false, given: true },
      },
      {
        say: w(
          'The chat itself moves apart from that. Open it and use “{handOver}”. “{dealGive}” moves only the deal.',
          'أما المحادثة نفسها فتنتقل وحدها. افتحها واستخدم «{handOver}». وزر «{dealGive}» ينقل الفرصة فقط.',
        ),
        show: { page: 'chat' },
        look: 'chat',
      },
    ],
    practice: {
      start: { page: 'planned' },
      tasks: [
        {
          ask: w('Omar is ill. Choose everything he planned.', 'عمر مريض. اختر كل ما خطط له.'),
          press: 'all',
          hint: w('One button chooses all of them.', 'زر واحد يختارها كلها.'),
          then: { chosen: true, karimChosen: true, form: true },
        },
        {
          ask: w('Lina takes over. Choose her.', 'ستتولى لينا العمل. اخترها.'),
          press: 'lina',
          hint: w('Look at “{dealGiveTo}”.', 'انظر إلى «{dealGiveTo}».'),
          then: { to: 'lina' },
        },
        {
          ask: w('Write why, and give them to her.', 'اكتب السبب ثم أسندها إليها.'),
          press: 'give',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          into: 'reason',
          hint: w('Write in the box, then press “{recGive}”.', 'اكتب في المربع ثم اضغط «{recGive}».'),
          then: { karimChosen: false, form: false, given: true },
        },
      ],
    },
    real: {
      href: '/tasks',
      stops: [
        {
          at: '{overview}',
          say: w(
            'Many follow-ups at once move from “{overview}”. Open it.',
            'تُنقل المتابعات الكثيرة دفعة واحدة من «{overview}». افتحها.',
          ),
          wait: w('Open the menu to find “{overview}”.', 'افتح القائمة لتجد «{overview}».'),
        },
        {
          at: '{repPlanned}',
          say: w('Here are the follow-ups of everyone you look after.', 'هنا متابعات كل من تشرف عليهم.'),
          wait: w('Look under “{repAttention}”.', 'انظر تحت «{repAttention}».'),
        },
        {
          at: '{recChooseAll}',
          say: w(
            'Choose, then name the person and the reason. Your colleague gets real work from this.',
            'اختر، ثم حدد الشخص والسبب. سيصل إلى زميلك عمل حقيقي.',
          ),
          wait: w('This shows when somebody has planned a follow-up.', 'يظهر هذا عندما توجد متابعة مجدولة.'),
        },
      ],
    },
  },

  downloads: {
    pages: {
      files: {
        title: 'filesTitle',
        nav: 'overview',
        blocks: [
          {
            card: 'filesNew',
            at: 'new',
            parts: [
              {
                choice: null,
                at: 'kinds',
                chosen: 'kind',
                options: [
                  { at: 'sales', label: 'fileSales' },
                  { at: 'customers', label: 'fileCustomers' },
                  { at: 'staff', label: 'fileStaff' },
                ],
              },
              {
                choice: null,
                at: 'days',
                chosen: 'span',
                options: [
                  { at: 'week', label: 'rep7' },
                  { at: 'month', label: 'rep30' },
                  { at: 'quarter', label: 'rep90' },
                ],
              },
              {
                choice: 'fileFormat',
                at: 'format',
                chosen: 'format',
                options: [
                  { at: 'excel', label: 'fileExcel' },
                  { at: 'print', label: 'filePage' },
                  { at: 'csv', label: 'fileCsv' },
                ],
              },
              { button: 'filePrepare', main: true, at: 'prepare' },
            ],
          },
          {
            card: 'filesYours',
            at: 'yours',
            when: 'asked',
            parts: [
              {
                rows: [
                  {
                    title: 'fileSales',
                    note: 'rep30',
                    icon: 'clock',
                    state: ['wait', 'fileWaiting'],
                    unless: 'ready',
                  },
                  {
                    title: 'fileSales',
                    note: w('30 days, Excel', '30 يومًا، Excel'),
                    icon: 'download',
                    state: ['good', w('Ready for 24 hours', 'متاح لمدة 24 ساعة')],
                    when: 'ready',
                    unless: 'gone',
                  },
                  {
                    title: 'fileSales',
                    icon: 'clock',
                    state: ['plain', 'fileGone'],
                    when: 'gone',
                  },
                ],
              },
              {
                line: [
                  { button: 'fileDownload', icon: 'download', at: 'download' },
                  { button: 'fileDiscard', at: 'discard' },
                ],
                when: 'ready',
                unless: 'gone',
              },
              {
                state: ['plain', w('Downloaded by you, 10:42', 'نزّلته أنت، 10:42')],
                at: 'log',
                when: 'taken',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'files' },
    scenes: [
      {
        say: w(
          'First choose what the file holds. You are offered only what you may read in the app.',
          'اختر أولًا محتوى الملف. لا يُعرض عليك إلا ما يحق لك قراءته في التطبيق.',
        ),
        look: 'kinds',
        press: 'sales',
        then: { kind: 'sales' },
      },
      {
        say: w(
          'Then the days and the format. Take Excel to count with, a page to print, or CSV for another program.',
          'ثم الأيام والصيغة. خذ Excel للحساب، أو صفحة للطباعة، أو CSV لبرنامج آخر.',
        ),
        show: { span: 'month' },
        look: 'format',
        press: 'excel',
        then: { format: 'excel' },
      },
      {
        say: w(
          'Press “{filePrepare}”. You can go on with your work while we prepare it.',
          'اضغط «{filePrepare}». يمكنك متابعة عملك أثناء تجهيزه.',
        ),
        look: 'prepare',
        press: 'prepare',
        then: { asked: true },
      },
      {
        say: w(
          'The file is here for 24 hours, and each download is recorded with your name.',
          'يبقى الملف هنا 24 ساعة، ويُسجَّل كل تنزيل باسمك.',
        ),
        show: { ready: true },
        look: 'yours',
        press: 'download',
        then: { taken: true },
      },
      {
        say: w(
          'It holds real customers. Delete it here and on your computer when you are done. Only the owner can take full phone numbers.',
          'فيه بيانات عملاء حقيقيين. احذفه من هنا ومن جهازك عند الانتهاء. المالك وحده يأخذ الأرقام كاملة.',
        ),
        look: 'yours',
        press: 'discard',
        then: { gone: true, taken: false },
      },
    ],
    practice: {
      start: { page: 'files' },
      tasks: [
        {
          ask: w('Your accountant wants the sales. Choose them.', 'يريد محاسبك المبيعات. اخترها.'),
          press: 'sales',
          hint: w('It is the first choice.', 'هو الخيار الأول.'),
          then: { kind: 'sales' },
        },
        {
          ask: w('She needs the last 30 days.', 'تحتاج إلى آخر 30 يومًا.'),
          press: 'month',
          hint: w('The days stand in the second line.', 'الأيام في السطر الثاني.'),
          then: { span: 'month' },
        },
        {
          ask: w('She wants to add up the numbers. Which format?', 'تريد جمع الأرقام. أي صيغة؟'),
          press: 'excel',
          hint: w('Choose “{fileExcel}”.', 'اختر «{fileExcel}».'),
          then: { format: 'excel' },
        },
        {
          ask: w('Ask for the file.', 'اطلب الملف.'),
          press: 'prepare',
          hint: w('Press “{filePrepare}”.', 'اضغط «{filePrepare}».'),
          then: { asked: true, ready: true },
        },
        {
          ask: w('It is ready. Take it.', 'الملف جاهز. خذه.'),
          press: 'download',
          hint: w('Look under “{filesYours}”.', 'انظر تحت «{filesYours}».'),
          then: { taken: true },
        },
      ],
    },
    real: {
      href: '/downloads',
      stops: [
        {
          at: '{fileExcel}',
          say: w(
            'A page to print holds up to 5,000 rows. Excel and CSV hold up to 100,000.',
            'تتسع صفحة الطباعة لما يصل إلى 5,000 صف، ويتسع Excel وCSV لما يصل إلى 100,000.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{filePrepare}',
          say: w(
            'Many lists and reports also have “{fileExport}”. That file follows the filters you see.',
            'في كثير من القوائم والتقارير زر «{fileExport}» أيضًا. يتبع ذلك الملف الفلاتر التي تراها.',
          ),
          wait: w('The button stands under the choices.', 'الزر تحت الخيارات.'),
        },
        {
          at: '{filesYours}',
          say: w('Your files appear here.', 'تظهر ملفاتك هنا.'),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
      ],
    },
  },

  'set-targets': {
    pages: {
      targets: {
        title: 'setTargetsTitle',
        nav: 'settings',
        blocks: [
          { button: 'setTargetOpen', icon: 'plus', main: true, at: 'open', unless: 'form' },
          {
            card: 'setTargetOpen',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'setTargetEvery',
                at: 'every',
                chosen: 'every',
                options: [
                  { at: 'day', label: 'targetDay' },
                  { at: 'week', label: 'targetWeek' },
                  { at: 'month', label: 'targetMonth' },
                ],
              },
              {
                choice: 'setTargetFor',
                at: 'for',
                chosen: 'who',
                options: [
                  { at: 'omar', label: omar },
                  { at: 'lina', label: lina },
                  { at: 'team', label: w('Shop team', 'فريق المتجر') },
                ],
              },
              { field: 'setTargetDeals', fill: 'deals', at: 'deals' },
              { button: 'setTargetSave', main: true, at: 'save' },
            ],
          },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: omar,
                    person: true,
                    note: w('Each month, from 1 March', 'كل شهر، بدءًا من 1 مارس'),
                    end: { from: 'deals' },
                    when: 'saved',
                    unless: 'ended',
                  },
                  {
                    title: omar,
                    person: true,
                    note: w('From this month', 'بدءًا من هذا الشهر'),
                    state: ['plain', 'targetNotSet'],
                    when: 'ended',
                  },
                  {
                    title: w('Shop team', 'فريق المتجر'),
                    note: w('Each week', 'كل أسبوع'),
                    icon: 'users',
                    end: w('25 deals', '25 صفقة'),
                  },
                ],
              },
              { button: 'setTargetRemove', at: 'end', when: 'saved', unless: 'ended' },
            ],
          },
          {
            ask: 'setTargetRemove',
            at: 'question',
            when: 'asking',
            parts: [
              {
                text: w(
                  'From this month on, there is no target. Finished months keep it.',
                  'لا هدف بدءًا من هذا الشهر. تحتفظ الأشهر المنتهية بهدفها.',
                ),
              },
              {
                line: [
                  { button: 'setTargetRemove', main: true, at: 'sure' },
                  { button: 'cancel', at: 'cancel' },
                ],
              },
            ],
          },
        ],
      },
      progress: {
        title: 'targetsLink',
        nav: 'sales',
        blocks: [
          {
            card: omar,
            at: 'bar',
            end: ['wait', w('12 of 20 deals', '12 من 20 صفقة')],
            parts: [
              {
                bars: [
                  { label: 'targetReached', value: 12, size: 0.6 },
                  { label: 'targetValue', value: 20, size: 1 },
                ],
              },
            ],
          },
          {
            figures: [
              { label: 'net', value: 3840 },
              { label: 'targetDeals', value: 12 },
            ],
          },
        ],
      },
    },
    start: { page: 'targets' },
    scenes: [
      {
        say: w(
          'Press “{setTargetOpen}” and choose how long it runs: each day, each week or each month.',
          'اضغط «{setTargetOpen}» واختر مدته: كل يوم أو كل أسبوع أو كل شهر.',
        ),
        press: 'open',
        then: { form: true, every: 'month' },
      },
      {
        say: w(
          'Choose a person or a team. The whole business shows only if you look after all of it.',
          'اختر شخصًا أو فريقًا. لا يظهر النشاط بالكامل إلا إذا كنت تشرف عليه كله.',
        ),
        look: 'for',
        press: 'omar',
        then: { who: 'omar' },
      },
      {
        say: w(
          'Give a number of deals, a net value or both. It stands for every later month until you set another.',
          'حدد عدد الصفقات أو القيمة الصافية أو كليهما. يسري على كل شهر لاحق حتى تحدد غيره.',
        ),
        show: { deals: '20' },
        look: 'form',
        press: 'save',
        then: { form: false, saved: true },
      },
      {
        say: w(
          'Omar sees his own progress under “{targetsLink}”. Refunds come off the net value.',
          'يرى عمر تقدمه في «{targetsLink}». تُخصم المبالغ المستردة من القيمة الصافية.',
        ),
        show: { page: 'progress' },
        look: 'bar',
      },
      {
        say: w(
          '“{setTargetRemove}” stops it from this month on. The months that are over keep what they were measured by.',
          'يوقفه زر «{setTargetRemove}» بدءًا من هذا الشهر. تحتفظ الأشهر المنتهية بالهدف الذي قيست به.',
        ),
        show: { page: 'targets', asking: true },
        look: 'question',
        press: 'sure',
        then: { asking: false, ended: true },
      },
    ],
    practice: {
      start: { page: 'targets' },
      tasks: [
        {
          ask: w('Start a new target.', 'ابدأ هدفًا جديدًا.'),
          press: 'open',
          hint: w('The button stands on top.', 'الزر في الأعلى.'),
          then: { form: true },
        },
        {
          ask: w('It should run each month.', 'يجب أن يتكرر كل شهر.'),
          press: 'month',
          hint: w('Look at “{setTargetEvery}”.', 'انظر إلى «{setTargetEvery}».'),
          then: { every: 'month' },
        },
        {
          ask: w('It is for Omar.', 'الهدف لعمر.'),
          press: 'omar',
          hint: w('Look at “{setTargetFor}”.', 'انظر إلى «{setTargetFor}».'),
          then: { who: 'omar' },
        },
        {
          ask: w('Write how many deals you expect, and save.', 'اكتب عدد الصفقات المتوقع ثم احفظ.'),
          press: 'save',
          writes: w('Write a number first.', 'اكتب رقمًا أولًا.'),
          into: 'deals',
          hint: w(
            'Write in the box, then press “{setTargetSave}”.',
            'اكتب في المربع ثم اضغط «{setTargetSave}».',
          ),
          then: { form: false, saved: true },
        },
      ],
    },
    real: {
      href: '/settings/targets',
      stops: [
        {
          at: '{setTargetOpen}',
          say: w(
            'The person can see a real target at once. Agree on it first.',
            'يمكن للموظف رؤية الهدف الحقيقي فورًا. اتفق معه عليه أولًا.',
          ),
          wait: w(
            'If no target exists yet, the form is open already.',
            'إذا لم يوجد أي هدف بعد، فالنموذج مفتوح من البداية.',
          ),
        },
        {
          at: '{setTargetFrom}',
          say: w(
            'Choose any day. The target starts with the whole month, week or day around it.',
            'اختر أي يوم. يبدأ الهدف مع كامل الشهر أو الأسبوع أو اليوم الذي يقع فيه.',
          ),
          wait: w('Open the form first.', 'افتح النموذج أولًا.'),
        },
      ],
    },
  },
} satisfies Lessons;
