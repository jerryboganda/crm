import { w, type Block, type Lessons } from '../content.ts';

const orders: Block = {
  card: 'sales',
  at: 'sales',
  parts: [
    {
      figures: [
        { label: 'received', value: { money: 482000 }, at: 'received' },
        { label: 'targetRefunds', value: { money: 12000 }, at: 'refunds' },
      ],
    },
    {
      rows: [
        {
          title: w('Oak lamp', 'مصباح بلوط'),
          note: w('Sold by Omar', 'بيع بواسطة عمر'),
          end: { money: 32000 },
          at: 'lamp',
        },
        { title: w('Desk', 'مكتب'), note: w('Sold by Lina', 'بيع بواسطة لينا'), end: { money: 150000 } },
      ],
    },
  ],
};

export const content = {
  'finance-today': {
    pages: {
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          { text: 'financeToday', quiet: true, at: 'note' },
          {
            card: 'promptsLater',
            at: 'later',
            parts: [
              {
                rows: [
                  {
                    title: 'toReview',
                    note: w('Two are waiting', 'دفعتان في الانتظار'),
                    icon: 'card',
                    at: 'review',
                  },
                ],
              },
            ],
          },
          orders,
        ],
      },
      review: {
        title: 'toReview',
        nav: 'sales',
        blocks: [
          {
            card: 'recordedByHand',
            at: 'list',
            parts: [
              {
                rows: [
                  { title: { money: 32000 }, note: 'payBank', state: ['wait', w('Waits', 'في الانتظار')] },
                  { title: { money: 9500 }, note: 'payCash', state: ['wait', w('Waits', 'في الانتظار')] },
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
          'Today is your first page. You see the money, and no private chats.',
          '«اليوم» هي صفحتك الأولى. ترى المال دون المحادثات الخاصة.',
        ),
        look: 'note',
      },
      {
        say: w(
          'What still needs somebody stands in this list. Open it whenever it shows a number.',
          'ما يحتاج إلى أحد موجود في هذه القائمة. افتحها كلما ظهر فيها رقم.',
        ),
        look: 'later',
        press: 'review',
        then: { page: 'review' },
      },
      {
        say: w(
          'Each line is money that nobody has confirmed yet, so it is not counted anywhere.',
          'كل سطر مبلغ لم يؤكده أحد بعد، لذلك لا يُحسب في أي مكان.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Below, “{sales}” holds what was really received, with the newest paid orders.',
          'في الأسفل، تعرض «{sales}» ما استُلم فعلًا مع أحدث الطلبات المدفوعة.',
        ),
        show: { page: 'today' },
        look: 'sales',
      },
    ],
    practice: {
      start: { page: 'today' },
      tasks: [
        {
          ask: w('Open the payments that wait.', 'افتح الدفعات المنتظرة.'),
          press: 'review',
          hint: w('They stand in the first list.', 'هي في القائمة الأولى.'),
          then: { page: 'review' },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: '{openSales}',
          say: w('This opens every sale and its payments.', 'يفتح هذا كل المبيعات ودفعاتها.'),
          wait: w('The sales are still loading.', 'ما زالت المبيعات تُحمَّل.'),
        },
      ],
    },
  },
  'finance-sales': {
    pages: {
      sales: {
        title: 'sales',
        nav: 'sales',
        blocks: [
          {
            figures: [
              { label: 'openOffers', value: { money: 86000 }, at: 'open' },
              { label: 'received', value: { money: 482000 }, at: 'received' },
            ],
            at: 'figures',
          },
          { field: 'searchOrders', at: 'search', fill: 'found', unless: 'found' },
          { field: 'searchOrders', at: 'found', fill: 'found', when: 'found' },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('Oak lamp', 'مصباح بلوط'),
                    note: w('Order 1042, sold by Omar', 'الطلب 1042، بيع بواسطة عمر'),
                    end: { money: 32000 },
                    state: ['good', 'factPaid'],
                    at: 'lamp',
                  },
                  {
                    title: w('Desk', 'مكتب'),
                    note: w('Order 1041, sold by Lina', 'الطلب 1041، بيع بواسطة لينا'),
                    end: { money: 86000 },
                    state: ['wait', 'awaiting'],
                    unless: 'found',
                  },
                ],
              },
            ],
          },
          { button: 'toReview', icon: 'card', at: 'review' },
        ],
      },
      review: {
        title: 'toReview',
        nav: 'sales',
        blocks: [{ state: ['good', 'nothingToReview'], at: 'nothing' }],
      },
    },
    start: { page: 'sales' },
    scenes: [
      {
        say: w(
          'The page starts with two amounts: offers that are still open, and money that has arrived.',
          'تبدأ الصفحة بمبلغين: عروض ما زالت مفتوحة، ومال وصل بالفعل.',
        ),
        look: 'figures',
      },
      {
        say: w(
          'Each sale shows its item, its order number and who sold it. The customer’s name is left out for your role.',
          'تعرض كل عملية بيع المنتج ورقم الطلب ومن باعها. ولا يظهر اسم العميل لدورك.',
        ),
        look: 'lamp',
      },
      {
        say: w(
          'Looking for one order? Search by its number or by the payment reference.',
          'هل تبحث عن طلب بعينه؟ ابحث برقمه أو بمرجع الدفعة.',
        ),
        look: 'search',
      },
      {
        say: w(
          'The list keeps only what fits. This one is paid, so its amount is in “{received}”.',
          'تُبقي القائمة ما يطابق البحث فقط. هذا الطلب مدفوع، لذا يدخل مبلغه في «{received}».',
        ),
        look: 'lamp',
        show: { found: '1042' },
      },
    ],
    practice: {
      start: { page: 'sales' },
      tasks: [
        {
          ask: w('Find order 1042, then open it.', 'ابحث عن الطلب 1042 ثم افتحه.'),
          press: 'lamp',
          into: 'found',
          writes: w('Write the order number in the search box first.', 'اكتب رقم الطلب في مربع البحث أولًا.'),
          hint: w('It is the paid order of Omar.', 'إنه الطلب المدفوع الذي باعه عمر.'),
          then: { opened: true },
        },
      ],
    },
    real: {
      href: '/sales',
      stops: [
        {
          at: '{searchOrders}',
          say: w('Type an order number or a payment reference here.', 'اكتب هنا رقم طلب أو مرجع دفعة.'),
          wait: w('The sales are still loading.', 'ما زالت المبيعات تُحمَّل.'),
        },
      ],
    },
  },
  'finance-targets': {
    pages: {
      targets: {
        title: 'targetsTitle',
        nav: 'sales',
        blocks: [
          {
            choice: 'targetPeriod',
            chosen: 'period',
            at: 'periods',
            options: [
              { at: 'week', label: 'targetWeek' },
              { at: 'month', label: 'targetMonth' },
            ],
          },
          {
            card: 'targetPeople',
            at: 'people',
            parts: [
              {
                bars: [
                  { label: w('Omar', 'عمر'), value: { percent: 80 }, size: 0.8, at: 'omar' },
                  { label: w('Lina', 'لينا'), value: { percent: 55 }, size: 0.55 },
                ],
              },
            ],
          },
          {
            card: 'commissionTitle',
            at: 'commission',
            when: 'month',
            parts: [
              {
                rows: [
                  { title: w('Omar', 'عمر'), person: true, end: { money: 12400 } },
                  { title: w('Lina', 'لينا'), person: true, end: { money: 8600 } },
                ],
              },
              { text: 'commissionEstimate', quiet: true, at: 'estimate' },
            ],
          },
        ],
      },
      behind: {
        title: w('Omar, this month', 'عمر، هذا الشهر'),
        nav: 'sales',
        blocks: [
          {
            card: 'targetDeals',
            at: 'sold',
            parts: [
              {
                rows: [
                  { title: w('Oak lamp', 'مصباح بلوط'), end: { money: 32000 } },
                  { title: w('Bookcase', 'خزانة كتب'), end: { money: 92000 } },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'targets', period: 'week' },
    scenes: [
      {
        say: w(
          'You see everyone’s results here. Each bar is the share of a target that a person has reached.',
          'ترى هنا نتائج الجميع. يمثل كل شريط النسبة التي حققها الشخص من هدفه.',
        ),
        look: 'people',
      },
      {
        say: w(
          'Choose “{targetMonth}”. Commission is worked out month by month.',
          'اختر «{targetMonth}». تُحسب العمولة شهرًا بشهر.',
        ),
        look: 'periods',
        press: 'month',
        then: { period: 'month', month: true },
      },
      {
        say: w(
          'Until the owner closes the month these amounts are an estimate. A refund can still lower them.',
          'تبقى هذه المبالغ تقديرية حتى يغلق المالك الشهر. وقد يخفضها استرداد مبلغ.',
        ),
        look: 'commission',
      },
      {
        say: w(
          'Press a person’s result to see the paid orders it is made of.',
          'اضغط نتيجة أي شخص لترى الطلبات المدفوعة التي تكونت منها.',
        ),
        look: 'omar',
        press: 'omar',
        then: { page: 'behind' },
      },
    ],
    practice: {
      start: { page: 'targets', period: 'week' },
      tasks: [
        {
          ask: w('Show the whole month.', 'اعرض الشهر كاملًا.'),
          press: 'month',
          hint: w('The choice of period stands on top.', 'اختيار الفترة موجود في الأعلى.'),
          then: { period: 'month', month: true },
        },
        {
          ask: w('Open the orders behind Omar’s result.', 'افتح الطلبات التي تقف خلف نتيجة عمر.'),
          press: 'omar',
          hint: w('Press the bar with Omar’s name.', 'اضغط الشريط الذي يحمل اسم عمر.'),
          then: { page: 'behind' },
        },
      ],
    },
    check: {
      ask: w(
        'It is the 20th. Can you pay out the commission you see?',
        'اليوم هو العشرون من الشهر. هل يمكنك صرف العمولة التي تراها؟',
      ),
      answers: [
        {
          text: w('No, the month is still open', 'لا، ما زال الشهر مفتوحًا'),
          right: true,
          because: w(
            'Right. New sales and refunds change it until the owner closes the month.',
            'صحيح. تغيّرها المبيعات الجديدة والمبالغ المستردة حتى يغلق المالك الشهر.',
          ),
        },
        {
          text: w('Yes, the amounts are final', 'نعم، المبالغ نهائية'),
          because: w(
            'They are an estimate for now. Wait until the owner has closed the month.',
            'هي تقديرية الآن. انتظر حتى يغلق المالك الشهر.',
          ),
        },
      ],
    },
    real: {
      href: '/sales/targets',
      stops: [
        {
          at: '{targetMonth}',
          say: w('This shows the month, and its commission below.', 'يعرض هذا الشهر، والعمولة أسفله.'),
          wait: w('The targets are still loading.', 'ما زالت الأهداف تُحمَّل.'),
        },
      ],
    },
  },
} satisfies Lessons;
