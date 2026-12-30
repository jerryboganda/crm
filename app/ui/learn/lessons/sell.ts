import { w, type Block, type Lessons } from '../content.ts';

const start = { taken: true, side: true, pane: 'side' };

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const omar = w('Omar', 'عمر');
const lina = w('Lina', 'لينا');
const huda = w('Huda', 'هدى');
const lamp = w('Oak lamp', 'مصباح بلوط');
const desk = w('Desk', 'مكتب');
const bookcase = w('Bookcase', 'خزانة كتب');

const parts: Block = {
  choice: null,
  chosen: 'tab',
  options: [
    { at: 'sale', label: 'groupSale' },
    { at: 'person', label: 'groupPerson' },
    { at: 'chat', label: 'groupChat' },
  ],
};

const openChat = w(
  'Open any conversation in the list. On a small screen, then press “{customerAndOffers}” at its top.',
  'افتح أي محادثة من القائمة. وعلى الشاشة الصغيرة اضغط بعدها «{customerAndOffers}» في أعلاها.',
);
const openDeal = w(
  'Open a conversation with an open opportunity. On a small screen, then press “{customerAndOffers}”.',
  'افتح محادثة فيها فرصة مفتوحة. وعلى الشاشة الصغيرة اضغط بعدها «{customerAndOffers}».',
);
const openUnpaid = w(
  'Open a conversation with an offer that was sent and is not paid yet. The button stands on its order.',
  'افتح محادثة أُرسل فيها عرض ولم يُدفع بعد. الزر موجود على الطلب.',
);

export const content = {
  'offer-link': {
    screen: 'chat',
    start,
    scenes: [
      {
        say: {
          en: 'Sara wants to buy. Beside the chat, press “{prepareOffer}”.',
          ar: 'تريد سارة الشراء. بجانب المحادثة، اضغط «{prepareOffer}».',
        },
        look: 'prepare',
        press: 'prepare',
        then: { form: true },
      },
      {
        say: {
          en: 'Choose the item and the quantity. The price comes from the catalogue, so nobody types it wrong. Then press “{quote}”.',
          ar: 'اختر العنصر والكمية. يأتي السعر من الكتالوج، فلا يكتبه أحد خطأً. ثم اضغط «{quote}».',
        },
        look: 'form',
        press: 'check-offer',
        then: { quoted: true },
      },
      {
        say: {
          en: 'Press “{copyDraft}”. The offer and its payment link go into your reply.',
          ar: 'اضغط «{copyDraft}». يُضاف العرض ورابط الدفع إلى ردك.',
        },
        look: 'use-link',
        press: 'use-link',
        then: { attached: true, pane: 'chat' },
      },
      {
        say: {
          en: 'Nothing has gone out yet. Read the reply, then send it.',
          ar: 'لم يُرسل شيء بعد. اقرأ الرد ثم أرسله.',
        },
        look: 'send',
        press: 'send',
        then: {
          attached: false,
          sent: 'link',
          reached: 2,
          quoted: false,
          form: false,
          stage: 'Awaiting payment',
        },
      },
      {
        say: {
          en: 'The sale now waits for the payment. The line moves on by itself when the money is confirmed.',
          ar: 'تنتظر عملية البيع الآن الدفع. يتقدم الخط من تلقاء نفسه عند تأكيد المبلغ.',
        },
        look: 'thread',
        show: { pane: 'side' },
      },
    ],
    practice: {
      start,
      tasks: [
        {
          ask: { en: 'Prepare an offer for Sara.', ar: 'جهّز عرضًا لسارة.' },
          press: 'prepare',
          hint: {
            en: 'Start with the offer. Its button stands beside the chat.',
            ar: 'ابدأ بالعرض. زره بجانب المحادثة.',
          },
          then: { form: true },
        },
        {
          ask: { en: 'Check the offer.', ar: 'تحقق من العرض.' },
          press: 'check-offer',
          hint: {
            en: 'The offer is not ready yet. Check it first.',
            ar: 'العرض ليس جاهزًا بعد. تحقق منه أولًا.',
          },
          then: { quoted: true },
        },
        {
          ask: {
            en: 'Put the offer and its payment link into your reply.',
            ar: 'ضع العرض ورابط الدفع في ردك.',
          },
          press: 'use-link',
          hint: {
            en: 'That would leave out the payment link, and Sara wants to pay online.',
            ar: 'بهذا لا يُرسل رابط الدفع، وسارة تريد الدفع إلكترونيًا.',
          },
          then: { attached: true, pane: 'chat' },
        },
        {
          ask: { en: 'Send it.', ar: 'أرسله.' },
          press: 'send',
          hint: {
            en: 'The offer is in your reply. Now send the reply.',
            ar: 'العرض في ردك. أرسل الرد الآن.',
          },
          then: {
            attached: false,
            sent: 'link',
            reached: 2,
            quoted: false,
            form: false,
            stage: 'Awaiting payment',
          },
        },
      ],
    },
    check: {
      ask: {
        en: 'Sara writes “I have paid”, but the sale still says “{awaiting}”. What do you do?',
        ar: 'تكتب سارة «لقد دفعت»، لكن عملية البيع ما زالت «{awaiting}». ماذا تفعل؟',
      },
      answers: [
        {
          text: {
            en: 'Deliver now, she said she paid',
            ar: 'أسلّم الآن، فقد قالت إنها دفعت',
          },
          because: {
            en: 'A message is not a payment. Wait until the payment is confirmed.',
            ar: 'الرسالة ليست دفعة. انتظر حتى يتأكد الدفع.',
          },
        },
        {
          text: {
            en: 'Wait until the payment is confirmed',
            ar: 'أنتظر حتى يتأكد الدفع',
          },
          right: true,
          because: {
            en: 'Right. Deliver when the sale says “{paidStage}”.',
            ar: 'صحيح. سلّم عندما تصبح حالة البيع «{paidStage}».',
          },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'offers',
          say: {
            en: 'Offers stand here. A customer without an opportunity needs one first: press “{addDeal}”.',
            ar: 'العروض هنا. إذا لم تكن للعميل فرصة، فأضف واحدة أولًا: اضغط «{addDeal}».',
          },
          wait: {
            en: 'Open a conversation. On a small screen, then press “{customerAndOffers}” at its top.',
            ar: 'افتح محادثة. وعلى الشاشة الصغيرة اضغط بعدها «{customerAndOffers}» في أعلاها.',
          },
        },
      ],
    },
  },
  opportunity: {
    pages: {
      side: {
        title: sara,
        nav: 'inbox',
        blocks: [
          parts,
          { text: 'noOffer', quiet: true, when: 'empty' },
          { button: 'addDeal', icon: 'plus', at: 'add', when: 'empty' },
          {
            card: 'addDeal',
            at: 'form',
            when: 'form',
            parts: [
              { field: 'dealName', fill: 'name', at: 'name' },
              {
                choice: 'intentAsk',
                chosen: 'intent',
                at: 'intents',
                options: [
                  { at: 'buy', label: 'intentBuy' },
                  { at: 'access', label: 'intentAccess' },
                  { at: 'question', label: 'intentQuestion' },
                ],
              },
              {
                choice: 'firstTask',
                chosen: 'first',
                at: 'first',
                options: [
                  { at: 'none', label: 'noneForNow' },
                  { at: 'tomorrow', label: 'tomorrow' },
                  { at: 'time', label: 'specificTime' },
                ],
              },
              { button: 'addDeal', main: true, at: 'save' },
            ],
          },
          {
            card: { from: 'name' },
            end: ['plain', 'new'],
            at: 'deal',
            when: 'saved',
            parts: [
              { thread: 'New' },
              {
                rows: [
                  { title: 'dealOwner', end: omar },
                  { title: 'repSource', end: w('Instagram ad', 'إعلان إنستغرام') },
                  { title: 'dealNext', end: 'tomorrow' },
                ],
              },
            ],
          },
          {
            card: null,
            at: 'twin',
            when: 'twin',
            parts: [
              { text: 'twinFound', quiet: true },
              { button: 'twinMark', icon: 'copy', at: 'mark' },
            ],
          },
        ],
      },
    },
    start: { page: 'side', tab: 'sale', empty: true, first: 'none' },
    scenes: [
      {
        say: w(
          'An opportunity is one thing that a customer may buy. Sara asks about a lamp and has none yet. Press “{addDeal}”.',
          'الفرصة هي شيء واحد قد يشتريه العميل. تسأل سارة عن مصباح وليست لها فرصة بعد. اضغط «{addDeal}».',
        ),
        look: 'add',
        press: 'add',
        then: { form: true, empty: false },
      },
      {
        say: w(
          'Give it a name that says what it is about. Then choose what she wants.',
          'اكتب اسمًا يوضح موضوعها، ثم اختر ما تريده سارة.',
        ),
        look: 'form',
        show: { name: lamp },
        press: 'buy',
        then: { intent: 'buy' },
      },
      {
        say: w(
          'You can plan the first follow-up here. It reminds you, and Sara gets nothing.',
          'يمكنك جدولة المتابعة الأولى هنا. تذكّرك أنت، ولا يصل إلى سارة شيء.',
        ),
        look: 'first',
        press: 'tomorrow',
        then: { first: 'tomorrow' },
      },
      {
        say: w(
          'Save it. It belongs to whoever holds the chat, and it keeps the place where she came from.',
          'احفظها. تُنسب إلى من يتولى المحادثة، وتحتفظ بالمصدر الذي جاءت منه.',
        ),
        look: 'save',
        press: 'save',
        then: { form: false, saved: true },
      },
      {
        say: w(
          'She may have several, one for each wish. The same item twice? “{twinMark}” keeps the second out of the numbers.',
          'قد تكون لها عدة فرص، واحدة لكل طلب. المنتج نفسه مرتين؟ «{twinMark}» تستبعد الثانية من الأرقام.',
        ),
        look: 'twin',
        show: { twin: true },
      },
    ],
    practice: {
      start: { page: 'side', tab: 'sale', empty: true, first: 'none' },
      tasks: [
        {
          ask: w(
            'Sara also asks about a desk. Start an opportunity.',
            'تسأل سارة أيضًا عن مكتب. ابدأ فرصة جديدة.',
          ),
          press: 'add',
          hint: w('The button stands under the three parts.', 'الزر أسفل الأقسام الثلاثة.'),
          then: { form: true, empty: false },
        },
        {
          ask: w('Give it a name, then note that she wants to buy.', 'اكتب اسمًا، ثم حدد أنها تريد الشراء.'),
          press: 'buy',
          into: 'name',
          writes: w('Write a name first, such as the item.', 'اكتب اسمًا أولًا، مثل اسم المنتج.'),
          hint: w('Choose the answer below the name.', 'اختر الإجابة أسفل الاسم.'),
          then: { intent: 'buy' },
        },
        {
          ask: w('Remind yourself tomorrow morning.', 'اجعل التذكير غدًا صباحًا.'),
          press: 'tomorrow',
          hint: w('The times stand under “{firstTask}”.', 'المواعيد تحت «{firstTask}».'),
          then: { first: 'tomorrow' },
        },
        {
          ask: w('Save the opportunity.', 'احفظ الفرصة.'),
          press: 'save',
          hint: w('Use the button at the end of the form.', 'استخدم الزر في نهاية النموذج.'),
          then: { form: false, saved: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'offers',
          say: w(
            'The opportunities of this customer stand here, each with its owner and its next follow-up.',
            'فرص هذا العميل هنا، ومع كل فرصة المسؤول عنها ومتابعتها التالية.',
          ),
          wait: openChat,
        },
        {
          at: '{addDeal}',
          say: w(
            'This opens the form. Nothing is saved until you press the button at its end.',
            'يفتح هذا النموذج. لا يُحفظ شيء حتى تضغط الزر في نهايته.',
          ),
          wait: w('Open the part “{groupSale}” beside the chat.', 'افتح قسم «{groupSale}» بجانب المحادثة.'),
        },
      ],
    },
  },
  'deal-stages': {
    pages: {
      side: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: lamp,
            at: 'deal',
            parts: [
              { state: ['plain', 'new'], when: 'fresh' },
              { thread: 'New', when: 'fresh', at: 'line' },
              { state: ['good', 'interested'], when: 'warm' },
              { thread: 'Interested', when: 'warm', at: 'line' },
              { state: ['bad', 'lost'], when: 'gone' },
              { thread: 'Lost', when: 'gone', at: 'line' },
              { button: 'markInterested', at: 'warm', when: 'fresh' },
              { button: 'markLost', icon: 'close', at: 'lose', unless: 'gone' },
              { button: 'reopen', icon: 'undo', at: 'reopen', when: 'gone' },
              {
                choice: 'markLost',
                chosen: 'why',
                at: 'reasons',
                when: 'reasons',
                options: [
                  { at: 'price', label: 'lossPrice' },
                  { at: 'timing', label: 'lossTiming' },
                  { at: 'silent', label: 'lossNoReply' },
                  { at: 'other', label: 'lossAlternative' },
                ],
              },
            ],
          },
          {
            line: [{ text: 'moved' }, { button: 'undo', icon: 'undo', at: 'undo' }],
            at: 'notice',
            when: 'moved',
          },
        ],
      },
      more: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: lamp,
            end: ['plain', 'new'],
            parts: [
              {
                card: 'leaveOut',
                at: 'out',
                parts: [
                  {
                    choice: 'leaveOutAs',
                    chosen: 'kind',
                    options: [
                      { at: 'support', label: 'aSupportMatter' },
                      { at: 'double', label: 'aDuplicate' },
                    ],
                  },
                  { field: 'leaveOutReason', value: w('Asks about an old order', 'يسأل عن طلب قديم') },
                  { button: 'leaveOutSave', at: 'out-save' },
                ],
              },
              {
                rows: [
                  { title: 'staffTask', icon: 'calendar' },
                  { title: 'dealSourceFix', icon: 'edit' },
                  {
                    title: 'dealGive',
                    note: w('For owners and managers', 'للمالك والمشرفين'),
                    icon: 'users',
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'side', fresh: true },
    scenes: [
      {
        say: w(
          'The line shows how far the sale is. Sara likes the lamp, so press “{markInterested}”.',
          'يبيّن الخط إلى أين وصلت عملية البيع. أعجب المصباح سارة، فاضغط «{markInterested}».',
        ),
        look: 'deal',
        press: 'warm',
        then: { fresh: false, warm: true, moved: true },
      },
      {
        say: w(
          'A wrong press? “{undo}” works for ten minutes. With more stages of your own, you choose yours from a list.',
          'ضغطت خطأً؟ «{undo}» متاح لعشر دقائق. وإن أضاف نشاطك مراحل أخرى، تختار المرحلة من قائمة.',
        ),
        look: 'notice',
      },
      {
        say: w(
          'She does not buy after all? Press “{markLost}”. Offer and payment stages are never set by hand.',
          'لن تشتري في النهاية؟ اضغط «{markLost}». أما مراحل العرض والدفع فلا تُحدد يدويًا أبدًا.',
        ),
        look: 'deal',
        show: { moved: false },
        press: 'lose',
        then: { reasons: true },
      },
      {
        say: w(
          'Choose the true reason. Its planned reminders stop too, and “{reopen}” brings the sale back.',
          'اختر السبب الحقيقي. تتوقف تذكيراتها المجدولة أيضًا، وتعود الفرصة بزر «{reopen}».',
        ),
        look: 'reasons',
        press: 'price',
        then: { why: 'price', reasons: false, warm: false, gone: true },
      },
      {
        say: w(
          'A duplicate or a support matter is no lost sale. Leave it out, and reports count it apart. “{countAgain}” takes that back.',
          'الفرصة المكررة أو طلب الدعم ليس بيعًا خاسرًا. استبعدها فتحسبها التقارير وحدها. «{countAgain}» يتراجع عن ذلك.',
        ),
        look: 'out',
        show: { page: 'more', kind: 'support' },
      },
    ],
    practice: {
      start: { page: 'side', fresh: true },
      tasks: [
        {
          ask: w(
            'Sara writes that she loves the lamp. Note it.',
            'تكتب سارة أن المصباح أعجبها كثيرًا. سجّل ذلك.',
          ),
          press: 'warm',
          hint: w('One button under the line says exactly this.', 'أحد الزرين أسفل الخط يقول هذا بالضبط.'),
          then: { fresh: false, warm: true },
        },
        {
          ask: w(
            'She bought a lamp elsewhere. Close the opportunity.',
            'اشترت مصباحًا من مكان آخر. أغلق الفرصة.',
          ),
          press: 'lose',
          hint: w(
            'The sale did not work out, so it closes as lost.',
            'لم يتم البيع، لذا تُغلق الفرصة كمفقودة.',
          ),
          then: { reasons: true },
        },
        {
          ask: w('Choose the reason that fits.', 'اختر السبب المناسب.'),
          press: 'other',
          hint: w('She took the lamp of another shop.', 'أخذت مصباحًا من متجر آخر.'),
          then: { why: 'other', reasons: false, warm: false, gone: true },
        },
        {
          ask: w(
            'A week later she wants yours after all. Bring the sale back.',
            'بعد أسبوع عادت تريد مصباحك. أعد الفرصة.',
          ),
          press: 'reopen',
          hint: w(
            'You need no new opportunity. Open this one again.',
            'لا تحتاج إلى فرصة جديدة. افتح هذه من جديد.',
          ),
          then: { gone: false, warm: true, why: undefined },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{markLost}',
          say: w(
            'The reasons stand behind this button. Choose one only when the sale is really over.',
            'الأسباب خلف هذا الزر. اختر سببًا فقط عندما ينتهي البيع فعلًا.',
          ),
          wait: openDeal,
        },
        {
          at: '{leaveOut}',
          say: w(
            'It asks for a reason first. Near it you correct where a customer came from, and owners and managers give the sale to somebody else.',
            'يطلب سببًا أولًا. وبجانبه تصحح مصدر العميل، ويسند المالك والمشرفون الفرصة إلى شخص آخر.',
          ),
          wait: openDeal,
        },
      ],
    },
  },
  offer: {
    pages: {
      form: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            card: 'prepareOffer',
            unless: 'picked',
            parts: [
              {
                at: 'items',
                rows: [
                  {
                    title: lamp,
                    note: w('12 in stock', 'المتوفر 12'),
                    state: ['good', 'fitSuits'],
                    end: { money: 32000 },
                    at: 'lamp',
                  },
                  {
                    title: desk,
                    note: w('Ask how wide the room is', 'اسأل عن عرض الغرفة'),
                    state: ['wait', 'fitUnsure'],
                    end: { money: 86000 },
                    at: 'desk',
                  },
                  { title: bookcase, note: 'blockedStock', state: ['bad', 'fitBlocked'], at: 'bookcase' },
                ],
              },
            ],
          },
          {
            card: lamp,
            when: 'picked',
            parts: [
              { field: 'quantity', fill: 'count', at: 'many' },
              { field: 'deliverTo', value: w('12 Garden Street', '12 شارع الحديقة') },
              {
                line: [
                  { button: 'addItem', icon: 'plus', at: 'another' },
                  { button: 'quote', main: true, at: 'check' },
                ],
              },
            ],
          },
        ],
      },
      checked: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            card: w('Oak lamp × 2', 'مصباح بلوط × 2'),
            at: 'offer',
            parts: [
              {
                rows: [
                  {
                    title: lamp,
                    note: w('Usually 360.00 each', 'السعر المعتاد 360.00 للواحد'),
                    end: { money: 64000 },
                  },
                  { title: 'payDelivery', end: { money: 3000 } },
                ],
              },
              {
                text: w('Price holds until tomorrow, 10:12', 'السعر ثابت حتى الغد 10:12'),
                at: 'holds',
              },
              { button: 'copyDraft', main: true, at: 'link' },
              { button: 'attachOffer', at: 'plain' },
            ],
          },
        ],
      },
      reply: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { message: w('Two lamps, please.', 'أريد مصباحين من فضلك.'), from: 'customer' },
          {
            card: 'attachedOffer',
            at: 'attached',
            unless: 'sent',
            parts: [
              { rows: [{ title: w('Oak lamp × 2', 'مصباح بلوط × 2'), end: { money: 67000 } }] },
              {
                line: [
                  { button: 'remove', icon: 'close', at: 'drop' },
                  { button: w('Send', 'إرسال'), main: true, icon: 'send', at: 'send' },
                ],
              },
            ],
          },
          {
            message: w('Two oak lamps. Pay here: example.com/pay', 'مصباحا بلوط. ادفع هنا: example.com/pay'),
            from: 'team',
            when: 'sent',
            at: 'out',
          },
          { thread: 'Awaiting payment', when: 'sent' },
        ],
      },
    },
    start: { page: 'form' },
    scenes: [
      {
        say: w(
          'Karim wants two lamps. The list shows what suits him first, and what you still have to ask him.',
          'يريد كريم مصباحين. تعرض القائمة ما يناسبه أولًا، وما عليك أن تسأله عنه.',
        ),
        look: 'items',
        press: 'lamp',
        then: { picked: true, count: '1' },
      },
      {
        say: w(
          'Set the quantity, such as items or seats. You cannot type a price or a discount: both come from the catalogue or your website.',
          'حدد الكمية، مثل عدد القطع أو المقاعد. لا يمكنك كتابة سعر أو خصم، فكلاهما من الكتالوج أو من موقعك.',
        ),
        look: 'many',
        show: { count: '2' },
        press: 'check',
        then: { page: 'checked' },
      },
      {
        say: w(
          'Read the time. A catalogue price holds for 24 hours, or less if it ends sooner. A website sets its own time.',
          'اقرأ الوقت. يبقى سعر الكتالوج ثابتًا 24 ساعة، أو أقل إن كان ينتهي قبلها. والموقع يحدد وقته بنفسه.',
        ),
        look: 'holds',
      },
      {
        say: w(
          '“{copyDraft}” puts the offer and its payment link into your reply. “{attachOffer}” leaves out the link.',
          '«{copyDraft}» يضيف العرض ورابط الدفع إلى ردك. أما «{attachOffer}» فيضيف العرض دون الرابط.',
        ),
        look: 'offer',
        press: 'link',
        then: { page: 'reply' },
      },
      {
        say: w(
          'Until you send it, remove it here and check a new one. After that, only closing the sale as lost closes the payment page.',
          'قبل الإرسال يمكنك إزالته من هنا وإعداد غيره. وبعده لا تُغلق صفحة الدفع إلا بإغلاق الفرصة كمفقودة.',
        ),
        look: 'attached',
      },
    ],
    practice: {
      start: { page: 'form' },
      tasks: [
        {
          ask: w('Karim wants two oak lamps. Choose the item.', 'يريد كريم مصباحي بلوط. اختر المنتج.'),
          press: 'lamp',
          hint: w('It is the item that suits him.', 'إنه المنتج الذي يناسبه.'),
          then: { picked: true },
        },
        {
          ask: w('Write how many, then check the offer.', 'اكتب العدد، ثم تحقق من العرض.'),
          press: 'check',
          into: 'count',
          writes: w('Write the quantity first.', 'اكتب الكمية أولًا.'),
          hint: w('The offer needs a check before you can use it.', 'يحتاج العرض إلى التحقق قبل استخدامه.'),
          then: { page: 'checked' },
        },
        {
          ask: w(
            'He wants to pay online. Put the right version into your reply.',
            'يريد الدفع عبر الإنترنت. ضع النسخة المناسبة في ردك.',
          ),
          press: 'link',
          hint: w('That version has no payment link.', 'هذه النسخة بلا رابط دفع.'),
          then: { page: 'reply' },
        },
        {
          ask: w('Send it.', 'أرسله.'),
          press: 'send',
          hint: w('The offer waits in your reply.', 'العرض ينتظر في ردك.'),
          then: { sent: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{prepareOffer}',
          say: w(
            'This opens the form. Checking an offer sends nothing to the customer.',
            'يفتح هذا النموذج. التحقق من العرض لا يرسل شيئًا إلى العميل.',
          ),
          wait: openDeal,
        },
        {
          at: '{quote}',
          say: w(
            'It shows the total and how long it holds. If the website knows several accounts, choose the customer’s first.',
            'يعرض الإجمالي ومدة ثباته. وإن كان للعميل عدة حسابات على الموقع، فاختر الحساب أولًا.',
          ),
          wait: w('Open “{prepareOffer}” first.', 'افتح «{prepareOffer}» أولًا.'),
        },
      ],
    },
  },
  'customer-sees': {
    pages: {
      pay: {
        title: w('Your order from Noor Home', 'طلبك من نور هوم'),
        frame: 'customer',
        blocks: [
          {
            card: null,
            at: 'order',
            parts: [
              {
                rows: [
                  { title: lamp, end: { money: 32000 } },
                  { title: 'payDelivery', end: { money: 3000 } },
                  { title: 'payTotal', end: { money: 35000 } },
                ],
              },
              { text: w('Pay before 12 March, 18:00', 'ادفع قبل 12 مارس، 18:00'), at: 'before' },
              { button: 'payNow', main: true, at: 'pay' },
              { text: 'payLeaving', quiet: true },
            ],
          },
        ],
      },
      done: {
        title: w('Your order from Noor Home', 'طلبك من نور هوم'),
        frame: 'customer',
        blocks: [
          {
            card: 'payDone',
            at: 'paid',
            unless: 'shipped',
            parts: [{ text: 'payDoneDelivery' }, { thread: 'Paid' }],
          },
          {
            card: 'payShipped',
            at: 'track',
            when: 'shipped',
            parts: [
              {
                rows: [
                  { title: 'payCarrier', end: w('Our own van', 'سيارتنا') },
                  {
                    title: 'payTracking',
                    note: w('Press to copy', 'اضغط للنسخ'),
                    end: w('NH-4821', 'NH-4821'),
                    at: 'number',
                  },
                ],
              },
              { thread: 'Paid' },
            ],
          },
        ],
      },
      stop: {
        title: w('Stop automatic messages from Noor Home?', 'أتريد إيقاف الرسائل التلقائية من نور هوم؟'),
        frame: 'customer',
        blocks: [
          {
            text: w(
              'This covers offers, follow-ups and surveys, by email and in every chat.',
              'يشمل ذلك العروض والمتابعات والاستبيانات، بالبريد وفي كل محادثة.',
            ),
            at: 'covers',
          },
          { button: 'leaveMessagesGo', main: true, at: 'leave' },
        ],
      },
      stopped: {
        title: 'leaveDone',
        frame: 'customer',
        blocks: [
          {
            text: w(
              'Noor Home will send you no more automatic messages. You can still write and get an answer.',
              'لن يرسل إليك نور هوم رسائل تلقائية بعد الآن. يمكنك الكتابة في أي وقت وسيصلك رد.',
            ),
          },
        ],
      },
    },
    start: { page: 'pay' },
    scenes: [
      {
        say: w(
          'The link in your offer opens this page. Sara needs no account and no app. She sees how long the price holds.',
          'يفتح رابط العرض هذه الصفحة. لا تحتاج سارة إلى حساب ولا إلى تطبيق، وترى مدة ثبات السعر.',
        ),
        look: 'order',
      },
      {
        say: w(
          'One button takes her to the payment page of your business. The app never sees her card.',
          'زر واحد ينقلها إلى صفحة الدفع الخاصة بنشاطك. لا يرى التطبيق بطاقتها أبدًا.',
        ),
        look: 'pay',
        press: 'pay',
        then: { page: 'done' },
      },
      {
        say: w(
          'Once the payment is confirmed the same page says so by itself. She can open the link again whenever she likes.',
          'عند تأكيد الدفع تعرض الصفحة نفسها ذلك تلقائيًا. ويمكنها فتح الرابط مرة أخرى متى شاءت.',
        ),
        look: 'paid',
      },
      {
        say: w(
          'When you mark the order as sent out, the carrier and the tracking number appear here.',
          'عندما تسجل خروج الطلب للتوصيل، تظهر هنا شركة الشحن ورقم التتبع.',
        ),
        look: 'track',
        show: { shipped: true },
      },
      {
        say: w(
          'Automatic emails carry a link to this page. One press stops them everywhere, and she can still write to you.',
          'في كل رسالة بريد تلقائية رابط لهذه الصفحة. ضغطة واحدة توقفها في كل القنوات، ويبقى بإمكانها مراسلتك.',
        ),
        look: 'leave',
        show: { page: 'stop' },
        press: 'leave',
        then: { page: 'stopped' },
      },
    ],
    practice: {
      start: { page: 'pay' },
      tasks: [
        {
          ask: w('Be the customer for a moment. Go on to pay.', 'كن العميل للحظة. تابع إلى الدفع.'),
          press: 'pay',
          hint: w('There is only one button on this page.', 'في هذه الصفحة زر واحد فقط.'),
          then: { page: 'done', shipped: true },
        },
        {
          ask: w('Your lamp is on its way. Copy the tracking number.', 'مصباحك في الطريق. انسخ رقم التتبع.'),
          press: 'number',
          hint: w('Press the line with the number.', 'اضغط السطر الذي فيه الرقم.'),
          then: { page: 'stop' },
        },
        {
          ask: w(
            'An email brought you here. Stop the automatic messages.',
            'وصلت إلى هنا من رسالة بريد. أوقف الرسائل التلقائية.',
          ),
          press: 'leave',
          hint: w('One press is enough. Nobody asks why.', 'تكفي ضغطة واحدة. لا يسأل أحد عن السبب.'),
          then: { page: 'stopped' },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{showCheckout}',
          say: w(
            'See the item, the amount and how far the payment is. The customer’s own page also says when an offer ended, closed or was refunded.',
            'شاهد المنتج والمبلغ وإلى أين وصل الدفع. وتخبر صفحة العميل أيضًا إن انتهى العرض أو أُغلق أو استُرد مبلغه.',
          ),
          wait: w(
            'Open a conversation in which an offer was sent. The button stands on its order.',
            'افتح محادثة أُرسل فيها عرض. الزر موجود على الطلب.',
          ),
        },
      ],
    },
  },
  'record-payment': {
    pages: {
      order: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            card: desk,
            at: 'order',
            parts: [
              { rows: [{ title: w('Order 1042', 'الطلب 1042'), end: { money: 86000 } }] },
              { state: ['wait', 'awaiting'], unless: 'paid' },
              { thread: 'Awaiting payment', unless: 'paid' },
              { state: ['good', 'paidStage'], when: 'paid' },
              { thread: 'Paid', when: 'paid' },
              { button: 'recordPayment', icon: 'coins', at: 'record', when: 'open' },
              {
                state: ['wait', w('Waits for a second person to confirm it', 'تنتظر تأكيد شخص ثانٍ')],
                icon: 'clock',
                at: 'waiting',
                when: 'waiting',
              },
            ],
          },
          {
            card: 'recordPayment',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'paymentMethod',
                chosen: 'method',
                options: [
                  { at: 'bank', label: 'payBank' },
                  { at: 'cash', label: 'payCash' },
                  { at: 'card', label: 'payCard' },
                ],
              },
              { field: 'paymentReference', fill: 'ref', at: 'ref' },
              { field: 'paymentDate', value: { date: '2026-03-12' } },
              { button: 'recordPayment', main: true, at: 'save' },
            ],
          },
        ],
      },
      review: {
        title: 'toReview',
        nav: 'sales',
        blocks: [
          {
            card: w('Karim Adel, order 1042', 'كريم عادل، الطلب 1042'),
            at: 'claim',
            parts: [
              {
                rows: [
                  { title: 'payBank', note: w('TR-88213', 'TR-88213'), end: { money: 86000 } },
                  { title: w('Recorded by Omar', 'سجّلها عمر'), end: { date: '2026-03-12' } },
                ],
              },
              { button: 'confirmPayment', main: true, at: 'confirm' },
            ],
          },
        ],
      },
    },
    start: { page: 'order', open: true },
    scenes: [
      {
        say: w(
          'Karim paid by bank transfer and not through the link. On his order, press “{recordPayment}”.',
          'دفع كريم بتحويل بنكي وليس عبر الرابط. في طلبه، اضغط «{recordPayment}».',
        ),
        look: 'order',
        press: 'record',
        then: { form: true, open: false },
      },
      {
        say: w(
          'Choose how he paid and copy the reference of the transfer. The same reference counts only once.',
          'اختر كيف دفع، وانقل مرجع التحويل. لا يُحسب المرجع نفسه إلا مرة واحدة.',
        ),
        look: 'form',
        show: { method: 'bank', ref: 'TR-88213' },
        press: 'save',
        then: { form: false, waiting: true },
      },
      {
        say: w(
          'Nobody asked for the amount: it is the full price of the order. Now the payment waits, and the order is still unpaid.',
          'لم يُطلب المبلغ لأنه سعر الطلب كاملًا. الدفعة الآن في الانتظار، والطلب ما زال غير مدفوع.',
        ),
        look: 'waiting',
      },
      {
        say: w(
          'Somebody who may check payments looks for the money. You confirm your own only when nobody else can.',
          'يبحث عن المبلغ شخص يحق له مراجعة المدفوعات. ولا تؤكد دفعة سجلتها بنفسك إلا إن لم يوجد غيرك.',
        ),
        look: 'claim',
        show: { page: 'review' },
        press: 'confirm',
        then: { page: 'order', waiting: false, paid: true },
      },
      {
        say: w(
          'Only now is it a sale, and you can deliver. A payment on your website is confirmed without anybody.',
          'الآن فقط أصبحت عملية بيع ويمكنك التسليم. أما الدفع على موقعك فيتأكد دون تدخل أحد.',
        ),
        look: 'order',
      },
    ],
    practice: {
      start: { page: 'order', open: true },
      tasks: [
        {
          ask: w('Karim paid in the shop. Start to record it.', 'دفع كريم في المتجر. ابدأ تسجيل الدفعة.'),
          press: 'record',
          hint: w('The button stands on his order.', 'الزر موجود على طلبه.'),
          then: { form: true, open: false },
        },
        {
          ask: w('He paid in cash. Choose it.', 'دفع نقدًا. اختر ذلك.'),
          press: 'cash',
          hint: w('Look under “{paymentMethod}”.', 'انظر تحت «{paymentMethod}».'),
          then: { method: 'cash' },
        },
        {
          ask: w(
            'Write the number of the receipt, R-204, then record it.',
            'اكتب رقم الإيصال R-204، ثم سجّل الدفعة.',
          ),
          press: 'save',
          into: 'ref',
          writes: w('The reference is still empty.', 'ما زال المرجع فارغًا.'),
          hint: w('Use the button at the end of the form.', 'استخدم الزر في نهاية النموذج.'),
          then: { form: false, waiting: true },
        },
      ],
    },
    check: {
      ask: w(
        'You recorded a transfer an hour ago. The order says that it waits. Karim wants his desk today. What do you do?',
        'سجّلت تحويلًا قبل ساعة، والطلب يقول إنه في الانتظار. يريد كريم مكتبه اليوم. ماذا تفعل؟',
      ),
      answers: [
        {
          text: w('Deliver, because the payment is recorded', 'أسلّم الطلب، فالدفعة مسجلة'),
          because: w(
            'Recorded is not confirmed. If the money never came, the desk is gone.',
            'التسجيل ليس تأكيدًا. إن لم يصل المال، فقد ذهب المكتب.',
          ),
        },
        {
          text: w('Record it once more', 'أسجلها مرة أخرى'),
          because: w(
            'One record is enough. A second one brings the money no closer.',
            'يكفي تسجيل واحد. والثاني لا يعجّل وصول المال.',
          ),
        },
        {
          text: w('Ask for the check, and deliver after it', 'أطلب مراجعتها، وأسلّم بعد التأكيد'),
          right: true,
          because: w(
            'Right. Deliver once the order says “{paidStage}”.',
            'صحيح. سلّم عندما تصبح حالة الطلب «{paidStage}».',
          ),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{recordPayment}',
          say: w(
            'Use it only for money that a customer really paid. If a payment is refused, the reason shows on the order.',
            'استخدمه فقط لمال دفعه العميل فعلًا. وإن رُفضت الدفعة، يظهر السبب على الطلب.',
          ),
          wait: openUnpaid,
        },
      ],
    },
  },
  'says-paid': {
    pages: {
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          {
            message: w('I have paid. Here is a screenshot.', 'لقد دفعت. هذه صورة الشاشة.'),
            from: 'customer',
            meta: { time: '10:12' },
            at: 'message',
          },
          { button: 'saysPaid', icon: 'coins', at: 'says', unless: 'claimed' },
          {
            card: w('Order 1043', 'الطلب 1043'),
            at: 'order',
            parts: [
              { state: ['wait', 'awaiting'], unless: 'found' },
              { text: 'claimSent', quiet: true, when: 'looking', at: 'looking' },
              { button: 'proofAdd', icon: 'image', at: 'proof', when: 'asks' },
              {
                rows: [
                  {
                    title: w('Screenshot from Mona', 'صورة من منى'),
                    note: { time: '10:12' },
                    icon: 'image',
                    state: ['plain', 'proofUse'],
                    at: 'picture',
                  },
                ],
                when: 'choosing',
                at: 'pictures',
              },
              {
                rows: [{ title: w('Screenshot from Mona', 'صورة من منى'), icon: 'image' }],
                when: 'added',
              },
              { text: 'proofHelp', quiet: true, when: 'added', at: 'helps' },
              { state: ['good', 'paidStage'], when: 'found' },
              { thread: 'Paid', when: 'found' },
            ],
          },
        ],
      },
    },
    start: { page: 'chat' },
    scenes: [
      {
        say: w(
          'Mona sends a screenshot. A picture is no payment: it can be old, changed, or belong to another order.',
          'أرسلت منى صورة شاشة. الصورة ليست دفعة: قد تكون قديمة أو معدّلة أو تخص طلبًا آخر.',
        ),
        look: 'message',
      },
      {
        say: w(
          'Press “{saysPaid}”. Whoever checks payments is told, and reminders to pay stop at once.',
          'اضغط «{saysPaid}». يُبلَّغ من يراجع المدفوعات، وتتوقف تذكيرات الدفع فورًا.',
        ),
        look: 'says',
        press: 'says',
        then: { claimed: true, looking: true, asks: true },
      },
      {
        say: w(
          '“{proofAdd}” adds her picture from this chat. It helps them to find the money.',
          '«{proofAdd}» يضيف صورتها من هذه المحادثة. تساعد من يبحث عن المبلغ.',
        ),
        look: 'order',
        press: 'proof',
        then: { asks: false, choosing: true },
      },
      {
        say: w(
          'Whatever you add, the order stays unpaid until somebody finds the payment.',
          'مهما أضفت، يبقى الطلب غير مدفوع حتى يجد أحد الدفعة.',
        ),
        look: 'order',
        press: 'picture',
        then: { choosing: false, added: true },
      },
      {
        say: w(
          'Found: the sale is confirmed and you can deliver. Not found: the order says why, and reminders go on.',
          'إن وُجدت، يتأكد البيع ويمكنك التسليم. وإن لم توجد، يذكر الطلب السبب وتعود التذكيرات.',
        ),
        look: 'order',
        show: { found: true, looking: false, added: false },
      },
    ],
    practice: {
      start: { page: 'chat' },
      tasks: [
        {
          ask: w('Mona writes that she paid. Pass it on.', 'تكتب منى أنها دفعت. انقل ذلك إلى المراجع.'),
          press: 'says',
          hint: w('The button repeats what she says.', 'الزر يكرر ما تقوله.'),
          then: { claimed: true, looking: true, asks: true },
        },
        {
          ask: w('Help the search with her screenshot.', 'ساعد في البحث بصورة الشاشة التي أرسلتها.'),
          press: 'proof',
          hint: w('The button stands on the order.', 'الزر موجود على الطلب.'),
          then: { asks: false, choosing: true },
        },
        {
          ask: w('Use the picture that she sent.', 'استخدم الصورة التي أرسلتها.'),
          press: 'picture',
          hint: w('Pictures of this chat stand on the order.', 'صور هذه المحادثة موجودة على الطلب.'),
          then: { choosing: false, added: true },
        },
      ],
    },
    check: {
      ask: w(
        'The screenshot shows the right amount and a green tick. Mona is at the door. When does she get her order?',
        'تُظهر الصورة المبلغ الصحيح وعلامة خضراء. منى عند الباب. متى تستلم طلبها؟',
      ),
      answers: [
        {
          text: w('Now, the amount is right', 'الآن، فالمبلغ صحيح'),
          because: w(
            'A picture can be made in a minute. Only the money in your account counts.',
            'يمكن صنع صورة في دقيقة. لا يُحسب إلا المال الذي وصل إلى حسابك.',
          ),
        },
        {
          text: w('When the order says “{paidStage}”', 'عندما تصبح حالة الطلب «{paidStage}»'),
          right: true,
          because: w(
            'Right. Tell her that somebody is looking for the payment now.',
            'صحيح. أخبرها أن أحد الزملاء يبحث عن الدفعة الآن.',
          ),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{saysPaid}',
          say: w(
            'Press it only when the customer said so. It stops reminders and calls a colleague. With several unpaid orders it asks which one.',
            'اضغطه فقط إن قال العميل ذلك، فهو يوقف التذكيرات ويستدعي زميلًا. وإن وُجدت عدة طلبات غير مدفوعة، يسأل عن أيها.',
          ),
          wait: openUnpaid,
        },
      ],
    },
  },
  delivery: {
    pages: {
      goods: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: lamp,
            at: 'order',
            parts: [
              { state: ['good', 'paidStage'], unless: 'done' },
              { thread: 'Paid', unless: 'done' },
              { state: ['good', 'fulfilled'], when: 'done' },
              { thread: 'Fulfilled', when: 'done' },
              { button: 'markSent', icon: 'box', at: 'out', when: 'ready' },
              { field: 'carrier', fill: 'carrier', when: 'form' },
              { field: 'tracking', fill: 'track', at: 'track', when: 'form' },
              { button: 'markSent', main: true, at: 'save', when: 'form' },
              {
                rows: [
                  { title: w('Sent out today', 'خرج للتوصيل اليوم'), note: { from: 'track' }, icon: 'box' },
                ],
                when: 'shipped',
              },
              { button: 'markDelivered', main: true, at: 'arrived', when: 'moving' },
            ],
          },
        ],
      },
      access: {
        title: mona,
        nav: 'inbox',
        blocks: [
          {
            card: w('Interior design course', 'دورة تصميم داخلي'),
            at: 'order',
            parts: [
              { state: ['good', 'paidStage'], unless: 'on' },
              { state: ['good', 'activeStage'], when: 'on' },
              { field: 'accessLastDay', value: { date: '2026-06-30' }, at: 'last' },
              { text: 'accessLastDayHelp', quiet: true },
              { button: 'markActive', main: true, at: 'active', unless: 'on' },
              { button: 'accessChangeEnd', icon: 'calendar', at: 'change', when: 'on' },
            ],
          },
        ],
      },
      person: {
        title: mona,
        nav: 'inbox',
        blocks: [
          parts,
          {
            card: 'linkedAccounts',
            at: 'accounts',
            parts: [
              {
                rows: [
                  { title: w('m...@example.com', 'm...@example.com'), note: 'linkedBySignIn', icon: 'link' },
                ],
              },
              {
                line: [
                  { button: 'findAccount', icon: 'search', at: 'find' },
                  { button: 'askSignIn', icon: 'send', at: 'ask' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'goods', ready: true },
    scenes: [
      {
        say: w(
          'These steps appear once the order is paid. The lamp leaves the shop, so press “{markSent}”.',
          'تظهر هذه الخطوات بعد دفع الطلب. خرج المصباح من المتجر، فاضغط «{markSent}».',
        ),
        look: 'order',
        press: 'out',
        then: { ready: false, form: true },
      },
      {
        say: w(
          'Add the carrier and the tracking number if you have them. Sara sees both on her payment page.',
          'أضف شركة الشحن ورقم التتبع إن وُجدا. ترى سارة الاثنين في صفحة الدفع.',
        ),
        look: 'order',
        show: { carrier: w('Our own van', 'سيارتنا'), track: 'NH-4821' },
        press: 'save',
        then: { form: false, shipped: true, moving: true },
      },
      {
        say: w(
          'Press “{markDelivered}” only when she has it. This cannot be undone.',
          'لا تضغط «{markDelivered}» إلا بعد أن تستلمه. لا يمكن التراجع عن ذلك.',
        ),
        look: 'order',
        press: 'arrived',
        then: { moving: false, done: true },
      },
      {
        say: w(
          'A course or a subscription has “{markActive}” instead. Set the last day if it ends. You can change that day later.',
          'الدورة أو الاشتراك له زر «{markActive}» بدلًا من ذلك. حدد آخر يوم إن كان ينتهي، ويمكنك تغييره لاحقًا.',
        ),
        look: 'order',
        show: { page: 'access' },
        press: 'active',
        then: { on: true },
      },
      {
        say: w(
          'Your website gives the access? Then it reports by itself. Under “{groupPerson}”, link the account that is really hers.',
          'هل يمنح موقعك الاشتراك؟ عندها يبلّغ عنه بنفسه. تحت «{groupPerson}»، اربط الحساب الذي يخصها فعلًا.',
        ),
        look: 'accounts',
        show: { page: 'person', tab: 'person' },
      },
    ],
    practice: {
      start: { page: 'goods', ready: true },
      tasks: [
        {
          ask: w('Sara’s lamp goes out today. Start with that.', 'يخرج مصباح سارة اليوم. ابدأ بذلك.'),
          press: 'out',
          hint: w('Use the button on her order.', 'استخدم الزر الموجود على طلبها.'),
          then: { ready: false, form: true },
        },
        {
          ask: w('Add the tracking number NH-4821 and save.', 'أضف رقم التتبع NH-4821 واحفظ.'),
          press: 'save',
          into: 'track',
          writes: w('Write the number first, so Sara can follow it.', 'اكتب الرقم أولًا لتتابع سارة طلبها.'),
          hint: w('The button stands under the number.', 'الزر أسفل الرقم.'),
          then: { form: false, shipped: true, moving: true },
        },
        {
          ask: w(
            'Sara writes that the lamp is on her table. Finish the order.',
            'تكتب سارة أن المصباح على طاولتها. أنهِ الطلب.',
          ),
          press: 'arrived',
          hint: w('She has it, so one button remains.', 'استلمته، وبقي زر واحد.'),
          then: { moving: false, done: true, page: 'access' },
        },
        {
          ask: w(
            'Next, Mona has paid for a course. Turn on her access.',
            'التالي: دفعت منى ثمن دورة. فعّل اشتراكها.',
          ),
          press: 'active',
          hint: w('The button stands under the last day.', 'الزر أسفل آخر يوم.'),
          then: { on: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{copyOrder}',
          say: w(
            'This order belongs to the open chat. Once paid, its next step stands below. If that comes late, a case opens for whoever sold it.',
            'هذا الطلب يخص المحادثة المفتوحة. بعد دفعه تظهر خطوته التالية أسفله. وإن تأخرت، تُفتح حالة لمن باعه.',
          ),
          wait: w(
            'Open a conversation with an order. On a small screen, then press “{customerAndOffers}”.',
            'افتح محادثة فيها طلب. وعلى الشاشة الصغيرة اضغط بعدها «{customerAndOffers}».',
          ),
        },
        {
          at: '{groupPerson}',
          say: w(
            'Press here to see who the customer is and which accounts are linked.',
            'اضغط هنا لترى من هو العميل والحسابات المربوطة به.',
          ),
          wait: w(
            'Open a conversation. On a small screen, then press “{customerAndOffers}”.',
            'افتح محادثة. وعلى الشاشة الصغيرة اضغط بعدها «{customerAndOffers}».',
          ),
        },
        {
          at: '{linkedAccounts}',
          say: w(
            'Two people can share a number. If you are not sure, ask the customer to sign in with a link that works once.',
            'قد يستخدم شخصان الرقم نفسه. إن لم تكن متأكدًا، فاطلب من العميل تسجيل الدخول برابط يعمل مرة واحدة.',
          ),
          wait: w(
            'Press “{groupPerson}” beside the chat. This part is there when your website is connected.',
            'اضغط «{groupPerson}» بجانب المحادثة. يظهر هذا القسم عندما يكون موقعك مربوطًا.',
          ),
        },
      ],
    },
  },
  refund: {
    pages: {
      order: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: lamp,
            at: 'order',
            parts: [
              { state: ['good', 'paidStage'], unless: 'back' },
              { rows: [{ title: 'payCash', note: { date: '2026-03-12' }, end: { money: 32000 } }] },
              { state: ['bad', 'payRefunded'], when: 'back', at: 'back' },
              { button: 'recordRefund', icon: 'undo', at: 'refund', when: 'open' },
            ],
          },
          {
            card: 'recordRefund',
            at: 'form',
            when: 'form',
            parts: [
              { field: w('Refund amount', 'مبلغ الاسترداد'), value: { money: 32000 } },
              { field: 'refundReference', value: w('R-377', 'R-377') },
              { field: 'refundWhy', fill: 'why', at: 'why' },
              { button: 'recordRefund', danger: true, at: 'save' },
            ],
          },
        ],
      },
      numbers: {
        title: 'targetsTitle',
        nav: 'sales',
        blocks: [
          {
            figures: [
              { label: 'targetReceipts', value: { money: 82000 } },
              { label: 'targetRefunds', value: { money: 32000 } },
              { label: 'targetNet', value: { money: 50000 } },
            ],
            at: 'figures',
          },
        ],
      },
    },
    start: { page: 'order', open: true },
    scenes: [
      {
        say: w(
          'Sara brought the lamp back. First give her the money, the way she paid. The app does not send any.',
          'أعادت سارة المصباح. أعد إليها المال أولًا بالطريقة التي دفعت بها. التطبيق لا يرسل أي مال.',
        ),
        look: 'order',
      },
      {
        say: w(
          'Then write it down. This button is only on orders whose payment was recorded by hand. A website reports its own refunds.',
          'ثم سجّل ذلك. يظهر هذا الزر فقط في الطلبات التي سُجلت دفعتها يدويًا. أما الموقع فيبلّغ عن استرداداته بنفسه.',
        ),
        look: 'order',
        press: 'refund',
        then: { open: false, form: true },
      },
      {
        say: w(
          'Write the amount, a reference and the reason. A part of it is fine, but never more than what is left.',
          'اكتب المبلغ والمرجع والسبب. يمكن أن يكون جزءًا من المبلغ، ولا يتجاوز المتبقي أبدًا.',
        ),
        look: 'form',
        show: { why: w('Came back undamaged', 'أُعيد سليمًا') },
      },
      {
        say: w(
          'Read it once more before you press. There is no undo here, and the log keeps your name and the reason.',
          'اقرأه مرة أخرى قبل الضغط. لا يوجد تراجع هنا، ويحفظ السجل اسمك والسبب.',
        ),
        look: 'form',
        press: 'save',
        then: { form: false, back: true },
      },
      {
        say: w(
          'The money leaves the results of the day on which the order was paid, and Sara’s page says that it was refunded.',
          'يُخصم المبلغ من نتائج اليوم الذي دُفع فيه الطلب، وتخبر صفحة سارة بأن المبلغ استُرد.',
        ),
        look: 'figures',
        show: { page: 'numbers' },
      },
    ],
    practice: {
      start: { page: 'order', open: true },
      tasks: [
        {
          ask: w('You gave Sara her cash back. Write it down.', 'أعدت إلى سارة نقودها. سجّل ذلك.'),
          press: 'refund',
          hint: w('The button stands on the paid order.', 'الزر موجود على الطلب المدفوع.'),
          then: { open: false, form: true },
        },
        {
          ask: w('Write why, then record the refund.', 'اكتب السبب، ثم سجّل الاسترداد.'),
          press: 'save',
          into: 'why',
          writes: w(
            'A refund needs a reason that others understand.',
            'يحتاج الاسترداد إلى سبب يفهمه الآخرون.',
          ),
          hint: w('Only the reason is still missing.', 'لم يبقَ سوى السبب.'),
          then: { form: false, back: true },
        },
      ],
    },
    check: {
      ask: w(
        'You press “{recordRefund}” for 320. What happens to the customer’s money?',
        'تضغط «{recordRefund}» بمبلغ 320. ماذا يحدث لمال العميل؟',
      ),
      answers: [
        {
          text: w('It goes back to the customer by itself', 'يعود إلى العميل تلقائيًا'),
          because: w(
            'No. The app only notes it, and the customer would wait in vain.',
            'لا. التطبيق يسجل ذلك فقط، وسينتظر العميل دون جدوى.',
          ),
        },
        {
          text: w('Nothing. I have to give it back myself', 'لا شيء. عليّ أن أعيده بنفسي'),
          right: true,
          because: w(
            'Right. Give the money back first, then record it with its reference.',
            'صحيح. أعد المال أولًا، ثم سجّله مع مرجعه.',
          ),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{recordRefund}',
          say: w(
            'It opens the form. Fill it in only after the money went back.',
            'يفتح هذا النموذج. املأه فقط بعد إعادة المال.',
          ),
          wait: w(
            'Open a conversation with a paid order whose payment was recorded by hand. Others do not have this button.',
            'افتح محادثة فيها طلب مدفوع سُجلت دفعته يدويًا. لا يظهر هذا الزر في غيره.',
          ),
        },
      ],
    },
  },
  'follow-up': {
    pages: {
      chat: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            message: w('I measure the room, then I decide.', 'سأقيس الغرفة ثم أقرر.'),
            from: 'customer',
            meta: { time: '16:40' },
          },
          { button: 'followUp', icon: 'calendar', at: 'open', when: 'free' },
          {
            card: 'followUp',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'chooseTime',
                chosen: 'when',
                at: 'times',
                options: [
                  { at: 'later', label: 'laterToday' },
                  { at: 'tomorrow', label: 'tomorrow' },
                  { at: 'time', label: 'specificTime' },
                ],
              },
              { field: 'taskNote', fill: 'note', at: 'note' },
              {
                choice: 'reminderOwner',
                chosen: 'who',
                at: 'who',
                options: [
                  { at: 'me', label: 'me' },
                  { at: 'lina', label: lina },
                ],
              },
              { button: 'task', main: true, at: 'save' },
            ],
          },
          {
            card: 'otherTasks',
            at: 'planned',
            when: 'saved',
            parts: [
              {
                rows: [
                  {
                    title: { from: 'note' },
                    note: 'tomorrow',
                    icon: 'calendar',
                    state: ['wait', 'scheduled'],
                  },
                ],
              },
              {
                line: [
                  { button: 'reschedule', at: 'move' },
                  { button: 'cancelTask', at: 'cancel' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'chat', free: true, when: 'tomorrow', who: 'me' },
    scenes: [
      {
        say: w(
          'Karim needs a day. Press “{followUp}” at the top of the chat, so that nobody has to remember it.',
          'يحتاج كريم إلى يوم. اضغط «{followUp}» أعلى المحادثة، فلا يضطر أحد إلى تذكّر ذلك.',
        ),
        look: 'open',
        press: 'open',
        then: { free: false, form: true, when: 'later' },
      },
      {
        say: w(
          'Choose the time. “{laterToday}” is in one hour, “{tomorrow}” is at 9:00, on the clock of your business.',
          'اختر الموعد. «{laterToday}» بعد ساعة، و«{tomorrow}» عند 9:00 حسب توقيت نشاطك.',
        ),
        look: 'times',
        press: 'tomorrow',
        then: { when: 'tomorrow' },
      },
      {
        say: w(
          'Write what should happen next. Whoever opens it tomorrow then knows it without reading the chat.',
          'اكتب الخطوة التالية. من يفتحها غدًا يعرف المطلوب دون قراءة المحادثة.',
        ),
        look: 'note',
        show: { note: w('Ask for the width of the room', 'اسأل عن عرض الغرفة') },
      },
      {
        say: w(
          'It reminds you, and leads or managers may choose a colleague. Karim gets no message from it.',
          'يصل التذكير إليك، ويمكن للمشرفين وقادة الفرق اختيار زميل. ولا تصل إلى كريم أي رسالة.',
        ),
        look: 'who',
        press: 'save',
        then: { form: false, saved: true },
      },
      {
        say: w(
          'It now stands beside the chat and under “{tasks}”. To move or cancel it you give a reason, and the old time stays visible.',
          'تجدها الآن بجانب المحادثة وفي «{tasks}». لنقلها أو إلغائها تكتب السبب، ويبقى الموعد القديم ظاهرًا.',
        ),
        look: 'planned',
      },
    ],
    practice: {
      start: { page: 'chat', free: true, when: 'later', who: 'me' },
      tasks: [
        {
          ask: w('Plan to come back to Karim.', 'خطط للعودة إلى كريم.'),
          press: 'open',
          hint: w('The button with the calendar.', 'الزر الذي عليه التقويم.'),
          then: { free: false, form: true },
        },
        {
          ask: w('Tomorrow morning suits him.', 'يناسبه صباح الغد.'),
          press: 'tomorrow',
          hint: w('Three times stand under “{chooseTime}”.', 'تحت «{chooseTime}» ثلاثة مواعيد.'),
          then: { when: 'tomorrow' },
        },
        {
          ask: w('Write what to do then, and schedule it.', 'اكتب ما ستفعله حينها، ثم جدولها.'),
          press: 'save',
          into: 'note',
          writes: w(
            'Write one line first. Tomorrow you will be glad of it.',
            'اكتب سطرًا واحدًا أولًا. سيفيدك غدًا.',
          ),
          hint: w('The button stands at the end of the form.', 'الزر في نهاية النموذج.'),
          then: { form: false, saved: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{followUp}',
          say: w('It opens a small form. Nothing is planned yet.', 'يفتح نموذجًا صغيرًا. لم يُجدول شيء بعد.'),
          wait: w(
            'Open any conversation in the list. The next step appears as soon as it is open.',
            'افتح أي محادثة من القائمة. تظهر الخطوة التالية عند فتحها.',
          ),
        },
        {
          at: '{task}',
          say: w(
            'This plans it for real. Close the form if you have nothing to plan now.',
            'هذا الزر يجدولها فعلًا. أغلق النموذج إن لم يكن لديك ما تجدوله الآن.',
          ),
          wait: w('Press “{followUp}” at the top of the chat.', 'اضغط «{followUp}» أعلى المحادثة.'),
        },
      ],
    },
  },
  tasks: {
    pages: {
      tasks: {
        title: 'tasks',
        nav: 'tasks',
        blocks: [
          {
            card: 'tasksOverdue',
            at: 'late',
            unless: 'finished',
            parts: [
              {
                rows: [
                  {
                    title: karim,
                    person: true,
                    note: w('Ask for the width of the room', 'اسأل عن عرض الغرفة'),
                    state: ['bad', w('Late by 2 days', 'التأخير: يومان')],
                    at: 'karim',
                  },
                ],
              },
              {
                line: [
                  { button: 'done', icon: 'check', at: 'done' },
                  { button: 'reschedule', icon: 'calendar', at: 'late-move' },
                ],
                unless: 'form',
              },
              { field: 'taskWords', fill: 'words', when: 'form' },
              {
                choice: 'taskHow',
                chosen: 'how',
                at: 'how',
                when: 'form',
                options: [
                  { at: 'reached', label: 'taskReached' },
                  { at: 'silent', label: 'taskNoReply' },
                  { at: 'handled', label: 'taskHandled' },
                  { at: 'else', label: 'taskOther' },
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
                    title: mona,
                    person: true,
                    note: w('Send her the colours', 'أرسل إليها الألوان'),
                    end: { time: '15:00' },
                    unless: 'moved',
                  },
                  {
                    title: mona,
                    person: true,
                    note: w('Send her the colours', 'أرسل إليها الألوان'),
                    end: { date: '2026-03-13' },
                    when: 'moved',
                  },
                ],
              },
              { button: 'reschedule', icon: 'calendar', at: 'move', when: 'free' },
              { field: 'newTime', value: { date: '2026-03-13' }, when: 'moving' },
              { field: 'taskWhyMove', fill: 'why', at: 'why', when: 'moving' },
              { button: 'moveTaskSave', main: true, at: 'move-save', when: 'moving' },
            ],
          },
        ],
      },
    },
    start: { page: 'tasks', free: true },
    scenes: [
      {
        say: w(
          'Late follow-ups come first, then today, then later. Start at the top.',
          'تأتي المتابعات المتأخرة أولًا، ثم اليوم، ثم ما بعده. ابدأ من الأعلى.',
        ),
        look: 'late',
      },
      {
        say: w(
          'Press the name to open the chat and do the work. Then come back and press “{done}”.',
          'اضغط الاسم لفتح المحادثة وإنجاز العمل. ثم عد واضغط «{done}».',
        ),
        look: 'karim',
        press: 'done',
        then: { form: true },
      },
      {
        say: w(
          'One press on the result finishes it. A few words for the team are optional.',
          'ضغطة واحدة على النتيجة تنهيها. ويمكنك إضافة كلمات تفيد الفريق.',
        ),
        look: 'how',
        press: 'reached',
        then: { how: 'reached', form: false, finished: true },
      },
      {
        say: w(
          'Not now? “{reschedule}” asks for a new time and a reason. The earlier time stays visible.',
          'ليس الآن؟ يطلب «{reschedule}» موعدًا جديدًا وسببًا. ويبقى الموعد السابق ظاهرًا.',
        ),
        look: 'today',
        press: 'move',
        then: { free: false, moving: true, why: w('She is travelling', 'منى مسافرة') },
      },
      {
        say: w(
          'You see your own follow-ups and those that nobody has. Leads, managers and owners see those of others too.',
          'ترى متابعاتك وما ليس له مسؤول. ويرى قادة الفرق والمشرفون والمالك متابعات غيرهم أيضًا.',
        ),
        look: 'today',
        show: { moving: false, moved: true },
      },
    ],
    practice: {
      start: { page: 'tasks', free: true },
      tasks: [
        {
          ask: w('You spoke with Karim. Finish his follow-up.', 'تحدثت مع كريم. أنهِ متابعته.'),
          press: 'done',
          hint: w('He is the late one, at the top.', 'متابعته هي المتأخرة في الأعلى.'),
          then: { form: true },
        },
        {
          ask: w('Say what came of it.', 'حدد ماذا كانت النتيجة.'),
          press: 'reached',
          hint: w(
            'You reached him, so choose the answer that says so.',
            'تواصلت معه، فاختر الإجابة التي تقول ذلك.',
          ),
          then: { how: 'reached', form: false, finished: true },
        },
        {
          ask: w('Mona is away today. Give her another day.', 'منى غير متاحة اليوم. حدد لها يومًا آخر.'),
          press: 'move',
          hint: w('The button stands under her name.', 'الزر أسفل اسمها.'),
          then: { free: false, moving: true },
        },
        {
          ask: w('Write why, then save the change.', 'اكتب السبب، ثم احفظ التغيير.'),
          press: 'move-save',
          into: 'why',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          hint: w('The button stands under the reason.', 'الزر أسفل السبب.'),
          then: { moving: false, moved: true },
        },
      ],
    },
    real: {
      href: '/tasks',
      stops: [
        {
          at: '{done}',
          say: w(
            'It asks what came of the follow-up. Your answer finishes it, so press one only when it is done.',
            'يسأل ماذا كانت نتيجة المتابعة. إجابتك تنهيها، فلا تضغط إجابة إلا بعد إنجازها.',
          ),
          wait: w(
            'No follow-up is planned at the moment. Plan one from any chat with “{followUp}”.',
            'لا توجد متابعة مجدولة الآن. جدول واحدة من أي محادثة عبر «{followUp}».',
          ),
        },
        {
          at: '{reschedule}',
          say: w('Another time, with a reason.', 'موعد آخر مع ذكر السبب.'),
          wait: w('It stands beside “{done}” on each follow-up.', 'يظهر بجانب «{done}» في كل متابعة.'),
        },
      ],
    },
  },
  later: {
    pages: {
      side: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: 'followupsHere',
            at: 'list',
            parts: [
              { text: 'nothingPlanned', quiet: true, when: 'empty' },
              { button: 'writeLater', icon: 'clock', at: 'write', when: 'empty' },
              {
                rows: [
                  { title: { from: 'text' }, note: 'tomorrow', icon: 'clock', state: ['wait', 'scheduled'] },
                ],
                when: 'planned',
              },
              {
                line: [
                  { button: 'cancelMessage', icon: 'close', at: 'cancel' },
                  { button: 'holdAll', icon: 'pause', at: 'hold' },
                ],
                when: 'planned',
              },
            ],
          },
          {
            card: 'writeLater',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'sendWhen',
                chosen: 'when',
                at: 'times',
                options: [
                  { at: 'later', label: 'laterToday' },
                  { at: 'tomorrow', label: 'tomorrow' },
                  { at: 'time', label: 'specificTime' },
                ],
              },
              { field: 'whichWording', value: 'ownWording' },
              { field: 'messageLater', fill: 'text', at: 'text' },
              { button: 'checkMessage', at: 'check', unless: 'checked' },
              {
                state: ['good', w('Goes tomorrow, 9:00', 'تخرج غدًا 9:00')],
                icon: 'clock',
                at: 'verdict',
                when: 'checked',
              },
              { button: 'planMessage', main: true, at: 'plan', when: 'checked' },
            ],
          },
        ],
      },
      agree: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: 'agreeFollowup',
            at: 'agree',
            parts: [
              { field: 'agreePurpose', value: lamp },
              {
                field: 'agreeMessage',
                value: w('Yes, write to me on Friday at 5', 'نعم، راسلني يوم الجمعة الساعة 5'),
              },
              { field: 'agreeWhen', value: w('Friday, 17:00', 'الجمعة، 17:00') },
              { button: 'agreeSave', main: true, at: 'agree-save' },
            ],
          },
        ],
      },
    },
    start: { page: 'side', empty: true, when: 'later' },
    scenes: [
      {
        say: w(
          'This message goes to the customer by itself. If Sara answers or pays before that, it stops.',
          'تخرج هذه الرسالة إلى العميل تلقائيًا. وإن ردت سارة أو دفعت قبل ذلك، تتوقف.',
        ),
        look: 'list',
        press: 'write',
        then: { form: true, empty: false },
      },
      {
        say: w(
          'Choose the time and write it, or take an approved template. Then press “{checkMessage}”.',
          'اختر الموعد واكتب الرسالة، أو خذ قالبًا معتمدًا. ثم اضغط «{checkMessage}».',
        ),
        look: 'form',
        show: {
          when: 'tomorrow',
          text: w('Good morning Sara, the lamp is here.', 'صباح الخير سارة، وصل المصباح.'),
        },
        press: 'check',
        then: { checked: true },
      },
      {
        say: w(
          'The check tells you what will happen: it goes, it waits, it becomes a task for you, or it cannot go, and why.',
          'تخبرك المراجعة بما سيحدث: تخرج، أو تنتظر، أو تصبح مهمة لك، أو لا تخرج، مع السبب.',
        ),
        look: 'verdict',
        press: 'plan',
        then: { form: false, planned: true },
      },
      {
        say: w(
          'You can cancel it until it goes. “{holdAll}” stops everything planned in this chat until you release it.',
          'يمكنك إلغاؤها قبل خروجها. ويوقف «{holdAll}» كل ما هو مجدول في هذه المحادثة حتى تلغي التعليق.',
        ),
        look: 'list',
      },
      {
        say: w(
          'Sara named the time herself? “{agreeFollowup}” keeps the message in which she said yes, and goes by her clock.',
          'هل حددت سارة الموعد بنفسها؟ يحفظ «{agreeFollowup}» الرسالة التي وافقت فيها، ويتبع توقيتها.',
        ),
        look: 'agree',
        show: { page: 'agree' },
      },
    ],
    practice: {
      start: { page: 'side', empty: true, when: 'later' },
      tasks: [
        {
          ask: w('It is late. Write to Sara for tomorrow.', 'الوقت متأخر. اكتب إلى سارة لترسل غدًا.'),
          press: 'write',
          hint: w('Start in the part for later messages.', 'ابدأ من قسم الرسائل اللاحقة.'),
          then: { form: true, empty: false },
        },
        {
          ask: w('Choose tomorrow morning.', 'اختر صباح الغد.'),
          press: 'tomorrow',
          hint: w('Three times stand under “{sendWhen}”.', 'تحت «{sendWhen}» ثلاثة مواعيد.'),
          then: { when: 'tomorrow' },
        },
        {
          ask: w('Write a short message, then check it.', 'اكتب رسالة قصيرة، ثم راجعها.'),
          press: 'check',
          into: 'text',
          writes: w('Write the message first.', 'اكتب الرسالة أولًا.'),
          hint: w('The check comes before the plan.', 'المراجعة تأتي قبل الجدولة.'),
          then: { checked: true },
        },
        {
          ask: w('It will go at 9:00. Plan it.', 'ستخرج عند 9:00. جدولها.'),
          press: 'plan',
          hint: w('The button stands under the answer of the check.', 'الزر أسفل نتيجة المراجعة.'),
          then: { form: false, planned: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{writeLater}',
          say: w(
            'What you plan here goes to a real customer. The check itself sends nothing.',
            'ما تجدوله هنا يصل إلى عميل حقيقي. أما المراجعة نفسها فلا ترسل شيئًا.',
          ),
          wait: w(
            'Open a conversation that you hold and that is not closed. Then look under “{groupSale}”.',
            'افتح محادثة تتولاها وليست مغلقة، ثم انظر تحت «{groupSale}».',
          ),
        },
        {
          at: '{agreeFollowup}',
          say: w(
            'Only for a time that the customer said yes to. Each customer can have one, and it stops when they reply.',
            'فقط لموعد وافق عليه العميل. لكل عميل موعد واحد، ويتوقف إذا رد.',
          ),
          wait: w(
            'It stands below “{writeLater}”, once the customer has written something.',
            'يظهر أسفل «{writeLater}» بعد أن يكتب العميل شيئًا.',
          ),
        },
      ],
    },
  },
  board: {
    pages: {
      sales: {
        title: 'sales',
        nav: 'sales',
        blocks: [
          {
            choice: null,
            chosen: 'view',
            at: 'views',
            options: [
              { at: 'list', label: 'asList' },
              { at: 'board', label: 'asBoard' },
            ],
          },
          {
            figures: [
              { label: 'openOffers', value: { money: 86000 } },
              { label: 'awaiting', value: { money: 32000 } },
              { label: 'received', value: { money: 95000 } },
            ],
            at: 'figures',
            unless: 'cards',
          },
          {
            rows: [
              { title: lamp, note: sara, state: ['plain', 'new'] },
              { title: desk, note: karim, state: ['good', 'offered'] },
            ],
            unless: 'cards',
          },
          { button: 'dealFilters', icon: 'filter', at: 'filter', when: 'cards' },
          {
            at: 'board',
            when: 'cards',
            board: [
              {
                title: 'new',
                cards: [
                  { title: lamp, note: sara, end: 'tomorrow', at: 'sara', unless: 'moved' },
                  { title: bookcase, note: mona, state: ['wait', 'noFollowup'], at: 'mona' },
                ],
              },
              {
                title: 'interested',
                cards: [{ title: lamp, note: sara, end: 'tomorrow', at: 'sara', when: 'shows' }],
              },
              {
                title: 'offered',
                cards: [{ title: desk, note: karim, end: { money: 86000 }, at: 'karim', unless: 'idle' }],
              },
            ],
          },
          {
            line: [{ text: 'moved' }, { button: 'undo', icon: 'undo', at: 'undo' }],
            at: 'notice',
            when: 'notice',
          },
        ],
      },
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          {
            card: bookcase,
            parts: [
              { state: ['wait', 'noFollowup'] },
              { button: 'followUp', icon: 'calendar', at: 'follow' },
            ],
          },
        ],
      },
    },
    start: { page: 'sales', view: 'list' },
    scenes: [
      {
        say: w(
          '“{sales}” starts with the money in open offers, awaited and received. Then choose between a list and a board.',
          'تبدأ «{sales}» بمبالغ العروض المفتوحة والمنتظرة والمستلمة. ثم اختر بين قائمة ولوحة.',
        ),
        look: 'figures',
        press: 'board',
        then: { view: 'board', cards: true },
      },
      {
        say: w(
          'Each stage holds its own cards. Sara likes the lamp, so drag her card to “{interested}”. On a phone, use the menu on the card.',
          'لكل مرحلة بطاقاتها. أعجب المصباح سارة، فاسحب بطاقتها إلى «{interested}». وعلى الهاتف استخدم قائمة البطاقة.',
        ),
        look: 'board',
        press: 'sara',
        then: { moved: true, shows: true, notice: true },
      },
      {
        say: w(
          'You can move cards to “{new}”, “{interested}” or “{lost}”, which asks for the reason. Offers and payments fill the rest.',
          'يمكنك نقل البطاقات إلى «{new}» أو «{interested}» أو «{lost}» التي تطلب السبب. أما الباقي فتملؤه العروض والمدفوعات.',
        ),
        look: 'notice',
      },
      {
        say: w(
          'A card with “{noFollowup}” stands still, because nobody has planned a next step. Its name opens the chat.',
          'البطاقة التي عليها «{noFollowup}» واقفة، فلم يخطط أحد خطوتها التالية. اضغط اسمها لفتح المحادثة.',
        ),
        look: 'mona',
        show: { notice: false },
      },
      {
        say: w(
          '“{dealFilters}” finds them all at once: by owner, item, source, stage or date, or “{repIdle}”.',
          '«{dealFilters}» تجدها كلها دفعة واحدة: حسب المسؤول أو المنتج أو المصدر أو المرحلة أو التاريخ، أو «{repIdle}».',
        ),
        look: 'filter',
        press: 'filter',
        then: { idle: true, shows: false },
      },
    ],
    practice: {
      start: { page: 'sales', view: 'list' },
      tasks: [
        {
          ask: w('Show the opportunities as a board.', 'اعرض الفرص على لوحة.'),
          press: 'board',
          hint: w('The two views stand at the top.', 'طريقتا العرض في الأعلى.'),
          then: { view: 'board', cards: true },
        },
        {
          ask: w(
            'Sara says yes to the lamp. Press her card to move it on.',
            'توافق سارة على المصباح. اضغط بطاقتها لنقلها.',
          ),
          press: 'sara',
          hint: w('Her card stands in the first stage.', 'بطاقتها في المرحلة الأولى.'),
          then: { moved: true, shows: true, notice: true },
        },
        {
          ask: w('Which one has no next step? Press it.', 'أي فرصة ليست لها خطوة تالية؟ اضغطها.'),
          press: 'mona',
          hint: w('Look for the card that says so.', 'ابحث عن البطاقة التي تقول ذلك.'),
          then: { page: 'chat' },
        },
      ],
    },
    real: {
      href: '/sales',
      stops: [
        {
          at: '{asBoard}',
          say: w(
            'Switch to the board here. It stays when you load the page again.',
            'انتقل إلى اللوحة من هنا. وتبقى بعد تحديث الصفحة.',
          ),
          wait: w('The sales are still loading.', 'ما زالت المبيعات تُحمَّل.'),
        },
        {
          at: '{dealFilters}',
          say: w(
            'Combine what you look for. “{clearChoices}” shows everything again.',
            'اجمع ما تبحث عنه. ويعيد «{clearChoices}» عرض الكل.',
          ),
          wait: w('The sales are still loading.', 'ما زالت المبيعات تُحمَّل.'),
        },
      ],
    },
  },
  'ask-sale': {
    pages: {
      order: {
        title: sara,
        nav: 'inbox',
        blocks: [
          {
            card: lamp,
            end: ['good', 'paidStage'],
            at: 'order',
            parts: [
              {
                rows: [
                  { title: w('Sold by Lina', 'بيع بواسطة لينا'), end: { money: 32000 }, unless: 'mine' },
                  { title: w('Sold by Omar', 'بيع بواسطة عمر'), end: { money: 32000 }, when: 'mine' },
                ],
              },
              { button: 'ownerAsk', icon: 'exchange', at: 'ask', when: 'open' },
              { state: ['wait', 'ownerSent'], icon: 'clock', at: 'sent', when: 'sent' },
            ],
          },
          {
            card: 'ownerAsk',
            at: 'form',
            when: 'form',
            parts: [
              {
                choice: 'ownerTo',
                chosen: 'to',
                options: [
                  { at: 'omar', label: omar },
                  { at: 'huda', label: huda },
                ],
              },
              { field: 'ownerWhy', fill: 'why', at: 'why' },
              { text: 'ownerAskHelp', quiet: true },
              { button: 'ownerSend', main: true, at: 'send' },
            ],
          },
        ],
      },
      manager: {
        title: 'ownerRequests',
        nav: 'sales',
        blocks: [
          {
            card: lamp,
            at: 'request',
            parts: [
              {
                rows: [
                  { title: w('From Lina to Omar', 'من لينا إلى عمر'), end: { money: 32000 } },
                  { title: { from: 'why' }, icon: 'note' },
                ],
              },
              {
                line: [
                  { button: 'ownerApprove', main: true, at: 'yes' },
                  { button: 'ownerRefuse', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
      results: {
        title: 'targetsTitle',
        nav: 'sales',
        blocks: [
          {
            card: 'targetPeople',
            at: 'both',
            parts: [
              {
                bars: [
                  { label: omar, value: { money: 214000 }, size: 0.8 },
                  { label: lina, value: { money: 150000 }, size: 0.56 },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'order', open: true },
    scenes: [
      {
        say: w(
          'A sale counts for whoever owned it when it was paid. Omar did the work, but Lina’s name is on it. He opens “{ownerAsk}”.',
          'تُحسب عملية البيع لصاحبها عند الدفع. عمر أنجز العمل، لكنها باسم لينا. يفتح «{ownerAsk}».',
        ),
        look: 'order',
        press: 'ask',
        then: { open: false, form: true },
      },
      {
        say: w(
          'He chooses who sold it and writes why. Say what was done and when, so that a manager can check it.',
          'يختر من باعها ويكتب السبب. اذكر ما أُنجز ومتى، ليتمكن المشرف من التحقق.',
        ),
        look: 'form',
        show: { to: 'omar', why: w('I visited Sara on Monday', 'زرتُ سارة يوم الاثنين') },
        press: 'send',
        then: { form: false, sent: true },
      },
      {
        say: w(
          'Nothing changes yet. You can ask only for a paid sale, and one request at a time.',
          'لا يتغير شيء بعد. يمكنك الطلب لعملية بيع مدفوعة فقط، وطلب واحد في كل مرة.',
        ),
        look: 'sent',
      },
      {
        say: w(
          'A manager who did not ask for it and does not gain by it decides. Omar gets a notice, and the answer stands on the order.',
          'يقرر مشرف لم يطلب التغيير ولا يستفيد منه. يصل إلى عمر إشعار، ويظهر الجواب على الطلب.',
        ),
        look: 'request',
        show: { page: 'manager' },
        press: 'yes',
        then: { page: 'results' },
      },
      {
        say: w(
          'After a yes the sale moves in the results of both people. A commission month that is closed stays as it was.',
          'بعد الموافقة تنتقل عملية البيع في نتائج الشخصين. أما شهر العمولة المغلق فيبقى كما كان.',
        ),
        look: 'both',
      },
    ],
    practice: {
      start: { page: 'order', open: true },
      tasks: [
        {
          ask: w(
            'You are Omar and you sold this lamp. Ask for the sale.',
            'أنت عمر، وأنت من باع هذا المصباح. اطلب نسبة العملية إليك.',
          ),
          press: 'ask',
          hint: w('The button stands on the paid order.', 'الزر موجود على الطلب المدفوع.'),
          then: { open: false, form: true },
        },
        {
          ask: w('Choose who sold it.', 'اختر من باعها.'),
          press: 'omar',
          hint: w('In this practice you are Omar.', 'أنت عمر في هذا التدريب.'),
          then: { to: 'omar' },
        },
        {
          ask: w(
            'Write a reason that a manager can check, then ask.',
            'اكتب سببًا يمكن للمشرف التحقق منه، ثم أرسل الطلب.',
          ),
          press: 'send',
          into: 'why',
          writes: w('Write first what you did and when.', 'اكتب أولًا ماذا فعلت ومتى.'),
          hint: w('The button stands at the end of the form.', 'الزر في نهاية النموذج.'),
          then: { form: false, sent: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{ownerAsk}',
          say: w(
            'Look first at whose sale it is, then ask only if it is wrong.',
            'انظر أولًا باسم من العملية، ولا تطلب التغيير إلا إذا كان الاسم خطأً.',
          ),
          wait: w(
            'Open a conversation with a paid order. The button stands on it, below “{groupSale}”.',
            'افتح محادثة فيها طلب مدفوع. الزر موجود على الطلب، تحت «{groupSale}».',
          ),
        },
      ],
    },
  },
  'my-results': {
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
              { at: 'day', label: 'targetDay' },
              { at: 'week', label: 'targetWeek' },
              { at: 'month', label: 'targetMonth' },
            ],
          },
          {
            card: 'targetNet',
            at: 'own',
            when: 'month',
            parts: [
              {
                bars: [{ label: w('Of 3,280.00', 'من 3,280.00'), value: { percent: 64 }, size: 0.64 }],
              },
              {
                rows: [
                  { title: 'targetDeals', end: 3, at: 'deals' },
                  { title: 'targetNet', end: { money: 210000 }, at: 'net' },
                  { title: 'targetLeft', end: { money: 118000 }, at: 'left' },
                ],
              },
            ],
          },
          {
            card: 'targetNet',
            unless: 'month',
            parts: [
              {
                bars: [{ label: w('Of 800.00', 'من 800.00'), value: { percent: 40 }, size: 0.4 }],
              },
            ],
          },
          {
            card: 'commissionTitle',
            at: 'commission',
            when: 'month',
            parts: [
              { rows: [{ title: 'targetNet', end: { money: 8400 } }] },
              { text: 'commissionEstimate', quiet: true },
            ],
          },
        ],
      },
      behind: {
        title: 'targetDeals',
        nav: 'sales',
        blocks: [
          {
            card: null,
            at: 'sold',
            parts: [
              {
                rows: [
                  { title: lamp, note: sara, end: { money: 32000 } },
                  { title: desk, note: karim, end: { money: 86000 } },
                  { title: bookcase, note: mona, end: { money: 92000 } },
                ],
              },
            ],
          },
        ],
      },
      work: {
        title: 'resMine',
        nav: 'sales',
        blocks: [
          {
            figures: [
              { label: w('Typical first reply', 'أول رد في العادة'), value: { minutes: 6 } },
              { label: w('Messages sent', 'الرسائل المرسلة'), value: 184 },
              { label: w('Follow-ups done', 'المتابعات المنجزة'), value: 27 },
            ],
            at: 'work',
          },
        ],
      },
    },
    start: { page: 'targets', period: 'week' },
    scenes: [
      {
        say: w(
          'Your paid sales stand here against your target. Choose a day, a week or a month.',
          'مبيعاتك المدفوعة هنا مقابل هدفك. اختر يومًا أو أسبوعًا أو شهرًا.',
        ),
        look: 'periods',
        press: 'month',
        then: { period: 'month', month: true },
      },
      {
        say: w(
          'The bar shows how much you have reached, and “{targetLeft}” what is missing until the month ends.',
          'يبيّن الشريط ما حققته، و«{targetLeft}» ما ينقصك حتى نهاية الشهر.',
        ),
        look: 'own',
      },
      {
        say: w(
          'On the real page the numbers are underlined. Press one to see the sales that it counts.',
          'في الصفحة الحقيقية تحت الأرقام خط. اضغط رقمًا لترى المبيعات التي يحسبها.',
        ),
        look: 'own',
        press: 'deals',
        then: { page: 'behind' },
      },
      {
        say: w(
          'Commission is an estimate until the owner closes the month. A refund lowers the day on which its order was paid.',
          'العمولة تقديرية حتى يغلق المالك الشهر. ويخفض الاسترداد نتيجة اليوم الذي دُفع فيه الطلب.',
        ),
        look: 'commission',
        show: { page: 'targets' },
      },
      {
        say: w(
          '“{sales}” also has “{resMine}”, or “{resTitle}” for leads and above: replies, hours, messages and follow-ups.',
          'في «{sales}» أيضًا «{resMine}»، أو «{resTitle}» لقادة الفرق ومن فوقهم: الردود والساعات والرسائل والمتابعات.',
        ),
        look: 'work',
        show: { page: 'work' },
      },
    ],
    practice: {
      start: { page: 'targets', period: 'week' },
      tasks: [
        {
          ask: w('Show the whole month.', 'اعرض الشهر كاملًا.'),
          press: 'month',
          hint: w('The periods stand at the top.', 'المدد في الأعلى.'),
          then: { period: 'month', month: true },
        },
        {
          ask: w(
            'Which sales make up your number of deals? Open them.',
            'ما المبيعات التي يتكون منها عدد صفقاتك؟ افتحها.',
          ),
          press: 'deals',
          hint: w('Press the number under “{targetDeals}”.', 'اضغط الرقم تحت «{targetDeals}».'),
          then: { page: 'behind' },
        },
      ],
    },
    real: {
      href: '/sales/targets',
      stops: [
        {
          at: '{targetMonth}',
          say: w(
            'Commission belongs to a month. Without a target you still see what you sold. A manager or the owner can set one.',
            'العمولة تُحسب للشهر. ودون هدف ترى ما بعته أيضًا. ويمكن للمشرف أو المالك تحديد هدف.',
          ),
          wait: w('The results are still loading.', 'ما زالت النتائج تُحمَّل.'),
        },
        {
          at: '{repHow}',
          say: w(
            'A sale is missing, or counts for somebody else? The rules stand here.',
            'تنقصك عملية بيع أو حُسبت لغيرك؟ القواعد هنا.',
          ),
          wait: w('It stands at the end of the page.', 'تجده في نهاية الصفحة.'),
        },
      ],
    },
  },
} satisfies Lessons;
