import { w, type Lessons } from '../content.ts';

const openAny = {
  en: 'Open any conversation in the list. The next step appears as soon as it is open.',
  ar: 'افتح أي محادثة من القائمة. تظهر الخطوة التالية بمجرد فتحها.',
};
const yes = {
  en: 'Yes, it is still here. You can pay online with a link.',
  ar: 'نعم، ما زالت متوفرة. ويمكنك الدفع إلكترونيًا عبر رابط.',
};
const heads = {
  en: 'She wants to pay online today. Please keep one for her.',
  ar: 'تريد الدفع إلكترونيًا اليوم. احتفظي لها بواحدة من فضلك.',
};

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const omar = w('Omar', 'عمر');
const lina = w('Lina', 'لينا');
const lampAsked = w('Is the oak lamp still there?', 'هل مصباح البلوط ما زال متوفرًا؟');
const thanks = w('Thank you, all is well.', 'شكرًا، كل شيء على ما يرام.');
const tomorrow = w('Tomorrow between 10 and 12.', 'غدًا بين 10 و12.');
const onWhatsApp = w('Send on WhatsApp', 'إرسال عبر واتساب');
const delivery = w('We deliver from Sunday to Thursday.', 'نوصل من الأحد إلى الخميس.');
const deliveryToMona = w(
  'Hello Mona. We deliver from Sunday to Thursday. Does Sunday suit you?',
  'مرحبًا منى. نوصل من الأحد إلى الخميس. هل يناسبك الأحد؟',
);
const lampWords = w('Oak lamp, 45 cm high.', 'مصباح بلوط، ارتفاعه 45 سم.');
const oakLink = w('How to clean oak: https://example.com/oak', 'تنظيف خشب البلوط: https://example.com/oak');
const drawer = w('Yes, the desk has one wide drawer.', 'نعم، للمكتب درج عريض واحد.');
const paidBefore = w('He had this price in writing since Sunday.', 'كان لديه هذا السعر مكتوبًا منذ الأحد.');

export const content = {
  today: {
    screen: 'today',
    start: { first: 'sara' },
    scenes: [
      {
        say: {
          en: 'Today puts one customer on top: the one who has waited longest for a reply.',
          ar: 'تضع صفحة اليوم عميلًا واحدًا في الأعلى: من انتظر الرد أطول وقت.',
        },
        look: 'next',
      },
      {
        say: {
          en: 'Below the message you see why this chat matters. The customer may be new, may have asked for a person, or may say they paid.',
          ar: 'تحت الرسالة ترى سبب أهمية المحادثة. قد يكون العميل جديدًا، أو طلب التحدث إلى موظف، أو أبلغ عن الدفع.',
        },
        look: 'why',
      },
      {
        say: {
          en: 'The others wait under it, in the order you should answer them.',
          ar: 'ينتظر الآخرون تحته، بالترتيب الذي ترد عليهم به.',
        },
        look: 'others',
      },
      {
        say: {
          en: 'Press Reply, and the chat opens, ready for your answer.',
          ar: 'اضغط زر الرد، فتفتح المحادثة جاهزة لإجابتك.',
        },
        look: 'reply',
        press: 'reply',
        then: { opened: true },
      },
      {
        say: {
          en: 'When nobody waits, this page says so and leads you to your follow-ups.',
          ar: 'عندما لا ينتظر أحد، تخبرك الصفحة بذلك وتقودك إلى متابعاتك.',
        },
        look: 'next',
        show: { opened: false, first: undefined },
      },
    ],
    practice: {
      start: { first: 'sara' },
      tasks: [
        {
          ask: {
            en: 'Open the customer you should answer first.',
            ar: 'افتح محادثة العميل الذي ترد عليه أولًا.',
          },
          press: 'reply',
          hint: {
            en: 'This person has not waited as long as Sara. Start with the panel on top.',
            ar: 'لم ينتظر هذا العميل بقدر سارة. ابدأ باللوحة التي في الأعلى.',
          },
          then: { opened: true },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: 'next-up',
          say: {
            en: 'Your own next customer stands here. When everyone has a reply, it says so.',
            ar: 'هنا يظهر العميل التالي لديك. وعندما يُرد على الجميع، تخبرك اللوحة بذلك.',
          },
          wait: {
            en: 'Today is still loading.',
            ar: 'ما زالت صفحة اليوم قيد التحميل.',
          },
        },
      ],
    },
  },
  'take-chat': {
    screen: 'chat',
    start: { list: true, open: false, pane: 'list' },
    scenes: [
      {
        say: {
          en: 'A chat marked “{sharedQueue}” belongs to nobody yet. Everyone who sees it here can take it.',
          ar: 'المحادثة التي تحمل عبارة «{sharedQueue}» ليست لدى أحد بعد. يمكن لكل من يراها هنا استلامها.',
        },
        look: 'mark',
      },
      {
        say: {
          en: 'Open it first and read what the customer wants.',
          ar: 'افتحها أولًا واقرأ ما يريده العميل.',
        },
        look: 'row-sara',
        press: 'row-sara',
        then: { open: true, pane: 'chat' },
      },
      {
        say: {
          en: 'Press “{take}”. Now two people cannot answer the same customer.',
          ar: 'اضغط «{take}». بهذا لا يرد شخصان على العميل نفسه.',
        },
        look: 'take',
        press: 'take',
        then: { taken: true },
      },
      {
        say: {
          en: 'The chat is yours now, and your team sees your name on it.',
          ar: 'أصبحت المحادثة لديك، ويرى فريقك اسمك عليها.',
        },
        look: 'holder',
      },
    ],
    practice: {
      start: { list: true, open: false, pane: 'list' },
      tasks: [
        {
          ask: { en: 'Open Sara’s chat.', ar: 'افتح محادثة سارة.' },
          press: 'row-sara',
          hint: {
            en: 'That is another customer. Look for Sara Khaled in the list.',
            ar: 'هذا عميل آخر. ابحث عن سارة خالد في القائمة.',
          },
          then: { open: true, pane: 'chat' },
        },
        {
          ask: { en: 'Make it yours.', ar: 'اجعلها لديك.' },
          press: 'take',
          hint: {
            en: 'First make the chat yours. The button stands at the top of the chat.',
            ar: 'استلم المحادثة أولًا. الزر في أعلى المحادثة.',
          },
          then: { taken: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'inbox-quick',
          say: {
            en: '“{quickReply}” shows everyone who waits. “{quickMine}” shows only your own chats.',
            ar: 'تعرض «{quickReply}» كل من ينتظر. وتعرض «{quickMine}» محادثاتك فقط.',
          },
          wait: {
            en: 'The inbox is still loading.',
            ar: 'ما زال الوارد قيد التحميل.',
          },
        },
        {
          at: 'take',
          say: {
            en: 'This is the button. Press it only if you want to answer this customer.',
            ar: 'هذا هو الزر. اضغطه فقط إذا كنت ستتولى الرد على هذا العميل.',
          },
          wait: {
            en: 'Open a chat marked “{sharedQueue}”. The button appears at its top.',
            ar: 'افتح محادثة تحمل عبارة «{sharedQueue}». يظهر الزر في أعلاها.',
          },
        },
      ],
    },
  },
  reply: {
    screen: 'chat',
    start: { taken: true },
    scenes: [
      {
        say: {
          en: 'Read the last message first. Sara asks two things, so your reply should answer both.',
          ar: 'اقرأ آخر رسالة أولًا. تسأل سارة عن أمرين، فليُجب ردك عن كليهما.',
        },
        look: 'message',
      },
      {
        say: {
          en: 'Here you see how long you can still write. On WhatsApp the time ends 24 hours after the customer’s last message.',
          ar: 'هنا ترى الوقت المتبقي للكتابة. في واتساب ينتهي الوقت بعد 24 ساعة من آخر رسالة للعميل.',
        },
        look: 'time-left',
      },
      {
        say: {
          en: 'Write your reply in the box. It is kept as a draft if you go to another page.',
          ar: 'اكتب ردك في المربع. يُحفظ كمسودة إذا انتقلت إلى صفحة أخرى.',
        },
        look: 'composer',
        then: { writing: yes },
      },
      {
        say: {
          en: 'The button names the channel. Press it, and your reply goes to Sara.',
          ar: 'يذكر الزر اسم القناة. اضغطه، فيصل ردك إلى سارة.',
        },
        look: 'send',
        press: 'send',
        then: { writing: undefined, sent: yes, reached: 2 },
      },
      {
        say: {
          en: 'The line under your reply fills up: sent, delivered, read. If a message fails, the reason stands there.',
          ar: 'يمتلئ الخط تحت ردك: أُرسلت، ثم وصلت، ثم قُرئت. وإذا فشل الإرسال يظهر السبب هناك.',
        },
        look: 'sent',
      },
    ],
    practice: {
      start: { taken: true },
      tasks: [
        {
          ask: {
            en: 'Write an answer to Sara and send it.',
            ar: 'اكتب إجابة لسارة وأرسلها.',
          },
          press: 'send',
          writes: {
            en: 'The box is still empty. Write a few words to Sara first.',
            ar: 'المربع ما زال فارغًا. اكتب بضع كلمات لسارة أولًا.',
          },
          hint: {
            en: 'That one is for your team. Sara gets your words with the send button.',
            ar: 'هذا الزر لفريقك. تصل كلماتك إلى سارة بزر الإرسال.',
          },
          then: ({ draft }) => ({ sent: draft, reached: 2 }),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'reply-box',
          say: {
            en: 'Write here. With an empty box, the key / opens your saved replies.',
            ar: 'اكتب هنا. عندما يكون المربع فارغًا، يفتح المفتاح / الردود المحفوظة.',
          },
          wait: openAny,
        },
        {
          at: 'send',
          say: {
            en: 'This sends to the real customer. Ctrl and Enter do the same.',
            ar: 'هذا الزر يرسل إلى العميل الفعلي. ويمكنك أيضًا الضغط على Ctrl مع Enter.',
          },
          wait: openAny,
        },
      ],
    },
  },
  'private-note': {
    screen: 'chat',
    start: { taken: true },
    scenes: [
      {
        say: {
          en: 'You need help from a colleague, and the customer must not see it. Turn on “{note}”.',
          ar: 'تحتاج إلى مساعدة زميل دون أن يرى العميل ذلك. شغّل «{note}».',
        },
        look: 'note',
        press: 'note',
        then: { note: true },
      },
      {
        say: {
          en: 'The box changes colour and says that only your team sees this. Check it before you write.',
          ar: 'يتغير لون المربع ويخبرك أن فريقك وحده يرى الملاحظة. تأكد من ذلك قبل الكتابة.',
        },
        look: 'composer',
        then: { writing: heads },
      },
      {
        say: {
          en: 'Call a colleague by name, and they get a notice that leads here.',
          ar: 'نادِ زميلًا باسمه، فيصله إشعار يقوده إلى هنا.',
        },
        look: 'call',
        press: 'call',
        then: { called: true },
      },
      {
        say: {
          en: 'Save the note. It stands in the chat for your team, and nothing goes to Sara.',
          ar: 'احفظ الملاحظة. تبقى في المحادثة لفريقك، ولا يصل شيء إلى سارة.',
        },
        look: 'save-note',
        press: 'save-note',
        then: { noted: heads, note: false, writing: undefined },
      },
    ],
    practice: {
      start: { taken: true },
      tasks: [
        {
          ask: {
            en: 'Switch from reply to private note.',
            ar: 'انتقل من الرد إلى الملاحظة الخاصة.',
          },
          press: 'note',
          hint: {
            en: 'That would write to Sara. Turn on “{note}” first.',
            ar: 'بهذا تكتب إلى سارة. شغّل «{note}» أولًا.',
          },
          then: { note: true },
        },
        {
          ask: {
            en: 'Write a note for your team and save it.',
            ar: 'اكتب ملاحظة لفريقك واحفظها.',
          },
          press: 'save-note',
          writes: {
            en: 'The note is still empty. Write a few words for your team.',
            ar: 'الملاحظة ما زالت فارغة. اكتب بضع كلمات لفريقك.',
          },
          hint: {
            en: 'Your note is not saved yet. Use the save button.',
            ar: 'لم تُحفظ ملاحظتك بعد. استخدم زر الحفظ.',
          },
          then: ({ draft }) => ({ noted: draft, note: false }),
        },
      ],
    },
    check: {
      ask: {
        en: 'You wrote a private note, but the box is white and the button says Send. What happens if you press it?',
        ar: 'كتبت ملاحظة خاصة، لكن المربع أبيض والزر يقول «إرسال». ماذا يحدث إذا ضغطته؟',
      },
      answers: [
        {
          text: { en: 'My team gets the note', ar: 'تصل الملاحظة إلى فريقي' },
          because: {
            en: 'The Send button always writes to the customer. A note has its own colour and its own save button.',
            ar: 'زر الإرسال يكتب إلى العميل دائمًا. للملاحظة لونها الخاص وزر حفظ خاص بها.',
          },
        },
        {
          text: {
            en: 'The customer gets my words',
            ar: 'تصل كلماتي إلى العميل',
          },
          right: true,
          because: {
            en: 'Right. Look at the colour and the button before you press.',
            ar: 'صحيح. انظر إلى اللون والزر قبل أن تضغط.',
          },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'note',
          say: {
            en: 'The switch stands under the box. Your reply and your note are kept as two separate drafts.',
            ar: 'المفتاح تحت المربع. يُحفظ ردك وملاحظتك كمسودتين منفصلتين.',
          },
          wait: openAny,
        },
      ],
    },
  },
  busy: {
    pages: {
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          { state: ['good', 'availableNow'], unless: 'away', at: 'state' },
          { state: ['wait', 'awayNow'], when: 'away', at: 'state' },
          { button: 'goAway', unless: 'away', at: 'away' },
          { button: 'comeBack', when: 'away', main: true, at: 'back' },
          {
            board: [
              {
                title: w('You', 'أنت'),
                cards: [
                  { title: sara, note: w('Your chat', 'محادثتك'), person: true, at: 'mine' },
                  { title: karim, note: w('New', 'جديدة'), person: true, when: 'again', at: 'karim' },
                ],
              },
              {
                title: omar,
                cards: [{ title: mona, note: w('New', 'جديدة'), person: true, when: 'wrote', at: 'mona' }],
              },
            ],
          },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w(
          'This line in the inbox says whether new conversations come to you. You find it on Today too.',
          'يوضح هذا السطر في الوارد هل تصلك المحادثات الجديدة. وتجده أيضًا في صفحة اليوم.',
        ),
        look: 'state',
      },
      {
        say: w(
          'You leave your desk for a while. Press “{goAway}”.',
          'ستترك مكتبك لبعض الوقت. اضغط «{goAway}».',
        ),
        look: 'away',
        press: 'away',
        then: { away: true },
      },
      {
        say: w(
          'Mona writes now, and her chat goes to Omar. Colleagues who hand over a chat see that you are busy.',
          'تكتب منى الآن فتذهب محادثتها إلى عمر. ومن يسلّم محادثة من زملائك يرى أنك مشغول.',
        ),
        look: 'mona',
        show: { wrote: true },
      },
      {
        say: w(
          'The chats you have stay with you. If a customer waits and you are gone for longer, hand that chat over first.',
          'تبقى محادثاتك لديك. إذا كان عميل ينتظر وستغيب طويلًا، فسلّم محادثته أولًا.',
        ),
        look: 'mine',
      },
      {
        say: w(
          'Press “{comeBack}” when you return. If you forget it, new chats keep going to others.',
          'اضغط «{comeBack}» عند عودتك. إذا نسيت، تستمر المحادثات الجديدة في الذهاب إلى غيرك.',
        ),
        look: 'back',
        press: 'back',
        then: { away: false, again: true },
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w('You go to a meeting. Stop new chats.', 'ستدخل اجتماعًا. أوقف المحادثات الجديدة.'),
          press: 'away',
          hint: w('The button is under the line about new chats.', 'الزر تحت سطر المحادثات الجديدة.'),
          then: { away: true, wrote: true },
        },
        {
          ask: w('You are back. Take new chats again.', 'لقد عدت. استقبل المحادثات الجديدة من جديد.'),
          press: 'back',
          hint: w('Look where you pressed before.', 'انظر إلى المكان الذي ضغطته من قبل.'),
          then: { away: false, again: true },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: '{goAway}',
          say: w(
            'Pressing it takes effect at once. Your team sees that you are busy.',
            'يسري الضغط عليه فورًا، ويرى فريقك أنك مشغول.',
          ),
          wait: w(
            'The button is here while you are at work and not on a break, and when others work with you. If you use shifts, start yours first.',
            'يظهر الزر أثناء عملك خارج الاستراحة، وإذا كان معك زملاء. إن كنتم تستخدمون الورديات فابدأ ورديتك أولًا.',
          ),
        },
      ],
    },
  },
  shift: {
    pages: {
      shift: {
        title: 'shift',
        blocks: [
          {
            card: 'shiftOff',
            unless: 'on',
            at: 'off',
            parts: [
              { text: 'shiftOffHelp', quiet: true },
              { button: 'shiftStart', icon: 'play', main: true, at: 'start' },
            ],
          },
          {
            card: w('On shift since 9:00 AM', 'في وردية منذ 9:00 ص'),
            when: 'on',
            at: 'on',
            parts: [
              { state: ['good', 'availableNow'], unless: 'break', at: 'open' },
              { state: ['wait', 'shiftBreakNow'], when: 'break', icon: 'pause', at: 'paused' },
              {
                line: [
                  { button: 'shiftBreak', icon: 'pause', unless: 'break', at: 'break' },
                  { button: 'shiftReturn', icon: 'play', main: true, when: 'break', at: 'return' },
                  { button: 'shiftEnd', icon: 'stop', at: 'end' },
                ],
              },
            ],
          },
          {
            card: w('Today', 'اليوم'),
            when: 'ended',
            at: 'day',
            parts: [
              {
                figures: [
                  { label: 'shiftNet', value: { minutes: 450 } },
                  { label: 'shiftBreaks', value: { minutes: 30 } },
                  { label: 'shiftLost', value: { minutes: 4 }, note: 'shiftLostHelp' },
                ],
              },
            ],
          },
          {
            rows: [
              { title: 'shiftKept', icon: 'history', when: 'ended', at: 'kept' },
              { title: 'shiftWhat', icon: 'info', at: 'what' },
            ],
          },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w(
          'Signing in does not start your shift. Until you start it, no new conversation comes to you.',
          'تسجيل الدخول لا يبدأ ورديتك. لا تصلك أي محادثة جديدة حتى تبدأها.',
        ),
        look: 'off',
        press: 'start',
        then: { on: true },
      },
      {
        say: w(
          'For lunch or prayer press “{shiftBreak}”. New chats go to others until you press “{shiftReturn}”.',
          'للغداء أو الصلاة اضغط «{shiftBreak}». تذهب المحادثات الجديدة إلى غيرك حتى تضغط «{shiftReturn}».',
        ),
        look: 'on',
        press: 'break',
        then: { break: true },
      },
      {
        say: w(
          'Signing out or closing the app does not end the shift. Press “{shiftEnd}” before you go.',
          'تسجيل الخروج أو إغلاق التطبيق لا ينهي الوردية. اضغط «{shiftEnd}» قبل أن تغادر.',
        ),
        look: 'end',
        show: { break: false },
        press: 'end',
        then: { on: false, ended: true },
      },
      {
        say: w(
          'Below you find your hours day by day. A lost connection is shown, and it is not taken off your time.',
          'في الأسفل تجد ساعاتك يومًا بيوم. يظهر انقطاع الاتصال، لكنه لا يُخصم من وقتك.',
        ),
        look: 'day',
      },
      {
        say: w(
          '“{shiftWhat}” lists what is kept. Your place, screen and keys are not. Your managers see the same page as you.',
          'توضح «{shiftWhat}» ما يُحفظ. لا يُسجّل مكانك ولا شاشتك ولا ما تكتبه. ويرى مديروك الصفحة نفسها.',
        ),
        look: 'what',
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w('You begin work. Start your shift.', 'ستبدأ العمل. ابدأ ورديتك.'),
          press: 'start',
          hint: w('The button is in the first box.', 'الزر في المربع الأول.'),
          then: { on: true },
        },
        {
          ask: w('Go to lunch.', 'اذهب إلى الغداء.'),
          press: 'break',
          hint: w('You come back later, so do not end the shift.', 'ستعود لاحقًا، فلا تنهِ الوردية.'),
          then: { break: true },
        },
        {
          ask: w('Lunch is over. Go on working.', 'انتهى الغداء. تابع العمل.'),
          press: 'return',
          hint: w('It is where the break button was.', 'هو في مكان زر الاستراحة.'),
          then: { break: false },
        },
        {
          ask: w('Your day is done. Go home.', 'انتهى يومك. اذهب إلى البيت.'),
          press: 'end',
          hint: w('Signing out is not enough.', 'تسجيل الخروج لا يكفي.'),
          then: { on: false, ended: true },
        },
      ],
    },
    check: {
      ask: w(
        'You sign out at 5:00 PM and press nothing else. What happens to your shift?',
        'سجّلت خروجك الساعة 5:00 م ولم تضغط شيئًا آخر. ماذا يحدث لورديتك؟',
      ),
      answers: [
        {
          text: w('It ends at 5:00 PM', 'تنتهي الساعة 5:00 م'),
          because: w(
            'Signing out and ending a shift are two things. The app cannot know that you went home.',
            'تسجيل الخروج وإنهاء الوردية أمران مختلفان. لا يعرف التطبيق أنك ذهبت إلى البيت.',
          ),
        },
        {
          text: w('It stays open', 'تبقى مفتوحة'),
          right: true,
          because: w(
            'Right. You would have to ask for a correction, so press “{shiftEnd}” first.',
            'صحيح. ستحتاج إلى طلب تصحيح، لذلك اضغط «{shiftEnd}» أولًا.',
          ),
        },
        {
          text: w('It turns into a break', 'تتحول إلى استراحة'),
          because: w(
            'A break starts only when you press its button.',
            'لا تبدأ الاستراحة إلا إذا ضغطت زرها.',
          ),
        },
      ],
    },
    real: {
      href: '/shift',
      stops: [
        {
          at: '{shiftWhat}',
          say: w('Open it once and read what is kept about you.', 'افتحه مرة واقرأ ما يُحفظ عنك.'),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{shiftEnd}',
          say: w(
            'This ends your real shift, so press it only when you stop working. On a computer it also stands on top of every page.',
            'ينهي هذا ورديتك الحقيقية، فاضغطه فقط عندما تتوقف عن العمل. على الكمبيوتر تجده أيضًا أعلى كل صفحة.',
          ),
          wait: w(
            'You are not on a shift. When your work begins, press “{shiftStart}”, and this button appears.',
            'لست في وردية. عندما يبدأ عملك اضغط «{shiftStart}» فيظهر هذا الزر.',
          ),
        },
      ],
    },
  },
  'shift-fix': {
    pages: {
      shift: {
        title: 'shift',
        blocks: [
          {
            card: w('Yesterday', 'أمس'),
            at: 'day',
            parts: [
              { text: 'shiftForgotten', unless: 'sent', at: 'left' },
              { button: 'shiftAsk', icon: 'edit', unless: 'sent', at: 'ask' },
              {
                state: ['wait', 'shiftStillWaiting'],
                icon: 'clock',
                when: 'sent',
                unless: 'approved',
                at: 'waits',
              },
              {
                state: ['good', w('Huda approved it', 'وافقت هدى على التصحيح')],
                icon: 'check',
                when: 'approved',
                at: 'approved',
              },
              {
                rows: [
                  { title: 'shiftBefore', note: w('9:00 AM to 11:40 PM', 'من 9:00 ص إلى 11:40 م') },
                  {
                    title: 'shiftAfter',
                    note: w('9:00 AM to 5:00 PM', 'من 9:00 ص إلى 5:00 م'),
                    when: 'sent',
                  },
                ],
              },
            ],
          },
        ],
      },
      fix: {
        title: 'shiftAsk',
        blocks: [
          {
            sides: [
              [{ field: 'shiftAskStart', value: { time: '09:00' } }],
              [
                { field: 'shiftAskEnd', value: { time: '23:40' }, unless: 'ends' },
                { field: 'shiftAskEnd', value: { time: '17:00' }, when: 'ends' },
              ],
            ],
            at: 'times',
          },
          { button: 'shiftAddBreak', icon: 'plus', unless: 'pause', at: 'add' },
          {
            sides: [
              [{ field: 'shiftFrom', value: { time: '13:00' } }],
              [{ field: 'shiftUntil', value: { time: '13:30' } }],
            ],
            when: 'pause',
            at: 'pause',
          },
          { field: 'shiftAskReason', fill: 'why', tall: true, at: 'why' },
          { button: 'shiftAskSend', main: true, at: 'send' },
        ],
      },
    },
    start: { page: 'shift' },
    scenes: [
      {
        say: w(
          'You forgot to end yesterday’s shift. The day says so here, and Today reminds you.',
          'نسيت إنهاء وردية أمس. يوضح اليوم ذلك هنا، وتذكّرك به صفحة اليوم.',
        ),
        look: 'left',
      },
      {
        say: w(
          'Press “{shiftAsk}” on that day. A shift that is still running cannot be corrected, so end it first.',
          'اضغط «{shiftAsk}» في ذلك اليوم. لا يمكن تصحيح وردية ما زالت جارية، فأنهِها أولًا.',
        ),
        look: 'ask',
        press: 'ask',
        then: { page: 'fix' },
      },
      {
        say: w(
          'Put in the real times. If you forgot a break, add it too. It has to lie inside the shift.',
          'اكتب الأوقات الحقيقية. إذا نسيت استراحة فأضفها أيضًا. يجب أن تقع داخل الوردية.',
        ),
        look: 'add',
        show: { ends: true },
        press: 'add',
        then: { pause: true },
      },
      {
        say: w(
          'Say what happened. The request does not go without a reason.',
          'اذكر ما حدث. لا يُرسل الطلب دون سبب.',
        ),
        look: 'why',
        show: { why: w('I closed the laptop and went home.', 'أغلقت الحاسوب وذهبت إلى البيت.') },
        press: 'send',
        then: { page: 'shift', sent: true },
      },
      {
        say: w(
          'An owner or a manager decides, and you read the answer here. The first times stay on file beside the new ones.',
          'يقرر المالك أو مدير، وتقرأ الجواب هنا. تبقى الأوقات الأولى محفوظة بجانب الجديدة.',
        ),
        look: 'day',
        show: { approved: true },
      },
    ],
    practice: {
      start: { page: 'shift' },
      tasks: [
        {
          ask: w(
            'You left at 5:00 PM yesterday. Begin to put it right.',
            'غادرت أمس الساعة 5:00 م. ابدأ التصحيح.',
          ),
          press: 'ask',
          hint: w('The button stands on that day.', 'الزر موجود في ذلك اليوم.'),
          then: { page: 'fix', ends: true },
        },
        {
          ask: w('Write what happened, then send it.', 'اكتب ما حدث ثم أرسله.'),
          press: 'send',
          writes: w('Write the reason first.', 'اكتب السبب أولًا.'),
          into: 'why',
          hint: w('The button is under the reason.', 'الزر تحت السبب.'),
          then: { page: 'shift', sent: true },
        },
      ],
    },
    real: {
      href: '/shift',
      stops: [
        {
          at: '{shiftAsk}',
          say: w(
            'Use it for a wrong start, a wrong end or a missing break. One request at a time for each shift.',
            'استخدمه لبداية أو نهاية خاطئة أو استراحة ناقصة. طلب واحد في كل مرة لكل وردية.',
          ),
          wait: w(
            'It stands beside each shift that has ended. You have none yet.',
            'يظهر بجانب كل وردية انتهت. ليست لديك وردية منتهية بعد.',
          ),
        },
      ],
    },
  },
  'inbox-order': {
    pages: {
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          {
            choice: null,
            chosen: 'list',
            at: 'lists',
            options: [
              { at: 'all', label: 'quickAll' },
              { at: 'open', label: 'quickReply' },
              { at: 'mine', label: 'quickMine' },
            ],
          },
          { field: 'searchShort', fill: 'find', at: 'search' },
          { heading: 'groupWaiting' },
          {
            at: 'waiting',
            rows: [
              {
                title: karim,
                note: w('I paid this morning.', 'دفعت هذا الصباح.'),
                end: { minutes: 125 },
                state: ['wait', 'whyClaim'],
                at: 'karim',
              },
              {
                title: sara,
                note: lampAsked,
                end: { minutes: 40 },
                state: ['plain', 'whyNew'],
                unless: 'find',
                at: 'sara',
              },
            ],
          },
          { heading: 'groupRest', unless: 'short' },
          {
            at: 'rest',
            unless: 'short',
            rows: [{ title: mona, note: w('Thank you.', 'شكرًا لك.'), at: 'mona' }],
          },
        ],
      },
      karim: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { button: 'nextWaiting', icon: 'arrow', at: 'next' },
          { message: w('I paid this morning.', 'دفعت هذا الصباح.'), from: 'customer' },
          {
            message: w('Thank you, Karim. I check it now.', 'شكرًا يا كريم. سأتحقق الآن.'),
            from: 'team',
            meta: 'sentState',
          },
        ],
      },
      sara: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { state: ['plain', 'whyNew'] },
          { message: lampAsked, from: 'customer' },
          { field: 'replyHint', tall: true, at: 'box' },
        ],
      },
    },
    start: { page: 'inbox', list: 'all' },
    scenes: [
      {
        say: w(
          'Customers who wait for a reply stand on top. The one who has waited longest comes first.',
          'من ينتظر الرد يظهر في الأعلى. ويأتي أولًا من انتظر أطول وقت.',
        ),
        look: 'waiting',
      },
      {
        say: w(
          'A mark tells you more: the customer is new, says they paid, asked for a person or has an open case.',
          'تخبرك العلامة بالمزيد: العميل جديد، أو أبلغ عن الدفع، أو طلب موظفًا، أو لديه حالة مفتوحة.',
        ),
        look: 'karim',
      },
      {
        say: w(
          'Under “{groupRest}” are the chats that need no reply now. The newest is first.',
          'تحت «{groupRest}» المحادثات التي لا تحتاج إلى رد الآن. الأحدث أولًا.',
        ),
        look: 'rest',
      },
      {
        say: w(
          '“{quickReply}” hides the answered chats. “{quickMine}” shows the ones you handle.',
          'تخفي «{quickReply}» المحادثات التي رُد عليها. وتعرض «{quickMine}» ما تتولاه أنت.',
        ),
        look: 'lists',
        press: 'open',
        then: { list: 'open', short: true },
      },
      {
        say: w(
          'Search finds a name, phone number, subject, order number or payment reference.',
          'يجد البحث الاسم أو رقم الهاتف أو الموضوع أو رقم الطلب أو مرجع الدفع.',
        ),
        look: 'search',
        show: { find: w('Karim', 'كريم') },
      },
    ],
    practice: {
      start: { page: 'inbox', list: 'all' },
      tasks: [
        {
          ask: w('Hide the chats that need no reply.', 'أخفِ المحادثات التي لا تحتاج إلى رد.'),
          press: 'open',
          hint: w('Use the three lists on top.', 'استخدم القوائم الثلاث في الأعلى.'),
          then: { list: 'open', short: true },
        },
        {
          ask: w('Open the customer who has waited longest.', 'افتح محادثة من انتظر أطول وقت.'),
          press: 'karim',
          hint: w('The longest wait is the first in the list.', 'الأطول انتظارًا هو الأول في القائمة.'),
          then: { page: 'karim' },
        },
        {
          ask: w(
            'Karim has his answer. Go on to the next customer.',
            'حصل كريم على رده. انتقل إلى العميل التالي.',
          ),
          press: 'next',
          hint: w('You do not need to go back to the list.', 'لا تحتاج إلى العودة إلى القائمة.'),
          then: { page: 'sara' },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'inbox-quick',
          say: w(
            'Start each morning with “{quickReply}”, and work from the top down.',
            'ابدأ كل صباح من «{quickReply}» واعمل من الأعلى إلى الأسفل.',
          ),
          wait: w('The list is still loading.', 'ما زالت القائمة تُحمَّل.'),
        },
        {
          at: '{nextWaiting}',
          say: w(
            'It opens the next customer who waits, so you do not go back to the list.',
            'يفتح العميل التالي المنتظر دون العودة إلى القائمة.',
          ),
          wait: openAny,
        },
      ],
    },
  },
  filters: {
    pages: {
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          { button: 'filters', icon: 'filter', at: 'open', unless: 'panel' },
          {
            card: 'filters',
            when: 'panel',
            at: 'panel',
            parts: [
              {
                choice: 'queue',
                chosen: 'view',
                at: 'queue',
                options: [
                  { at: 'late', label: 'viewLate' },
                  { at: 'fresh', label: 'newEnquiries' },
                  { at: 'likely', label: 'likelyBuyers' },
                ],
              },
              { field: 'channel', value: w('WhatsApp', 'واتساب'), when: 'more', at: 'channel' },
              { field: 'viewName', fill: 'name', when: 'view', unless: 'kept', at: 'name' },
              { button: 'saveView', when: 'view', unless: 'kept', at: 'save' },
              { state: ['good', 'viewSaved'], when: 'kept', at: 'kept' },
            ],
          },
          {
            line: [
              { button: 'viewLate', icon: 'close', at: 'chip' },
              { button: 'clearChoices', at: 'clear' },
            ],
            when: 'view',
            at: 'chips',
          },
          {
            at: 'list',
            rows: [
              { title: karim, note: 'replyLate', person: true, end: { minutes: 125 } },
              { title: sara, note: lampAsked, person: true, end: { minutes: 12 }, unless: 'view' },
              { title: mona, note: w('Thank you.', 'شكرًا لك.'), person: true, unless: 'view' },
            ],
          },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w('Press “{filters}” beside the search box.', 'اضغط «{filters}» بجانب مربع البحث.'),
        look: 'open',
        press: 'open',
        then: { panel: true },
      },
      {
        say: w(
          'Choose the chats you want, for example “{viewLate}”. The list gets shorter at once.',
          'اختر المحادثات التي تريدها، مثل «{viewLate}». تقصر القائمة فورًا.',
        ),
        look: 'queue',
        press: 'late',
        then: { view: 'late' },
      },
      {
        say: w(
          'You can add more: a channel, a stage, a label, an item. A filter never shows chats that you may not open.',
          'يمكنك إضافة المزيد: قناة أو مرحلة أو تصنيف أو عنصر. لا يعرض الفلتر أبدًا محادثات لا يحق لك فتحها.',
        ),
        look: 'channel',
        show: { more: true },
      },
      {
        say: w(
          'Give it a name and save it. Next time you pick it under “{savedView}”. Words in the search box are not saved.',
          'سمِّه واحفظه. في المرة القادمة تختاره من «{savedView}». كلمات مربع البحث لا تُحفظ.',
        ),
        look: 'name',
        show: { name: w('Late on WhatsApp', 'المتأخر على واتساب') },
        press: 'save',
        then: { kept: true },
      },
      {
        say: w(
          '“{clearChoices}” brings back every chat, and your view stays saved. Only you see it, unless an owner or manager shares theirs.',
          'يعيد «{clearChoices}» كل المحادثات ويبقى عرضك محفوظًا. تراه أنت وحدك، ويمكن للمالك أو المدير مشاركة عرضه.',
        ),
        look: 'chips',
        show: { panel: false },
        press: 'clear',
        then: { view: false },
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w('Open the filters.', 'افتح الفلاتر.'),
          press: 'open',
          hint: w('The button stands above the list.', 'الزر فوق القائمة.'),
          then: { panel: true },
        },
        {
          ask: w('Show the customers whose reply is overdue.', 'اعرض العملاء الذين تأخر الرد عليهم.'),
          press: 'late',
          hint: w('Look at the first field.', 'انظر إلى الحقل الأول.'),
          then: { view: 'late' },
        },
        {
          ask: w('Name this view and keep it.', 'سمِّ هذا العرض واحفظه.'),
          press: 'save',
          writes: w('Give the view a name first.', 'اكتب اسم العرض أولًا.'),
          into: 'name',
          hint: w('The save button is under the name.', 'زر الحفظ تحت الاسم.'),
          then: { kept: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{filters}',
          say: w(
            'Try one filter. It changes only what you see, and “{clearChoices}” undoes it. You remove a saved view here too.',
            'جرّب فلترًا واحدًا. يغيّر ما تراه أنت فقط، ويلغيه «{clearChoices}». ومن هنا تزيل أيضًا عرضًا محفوظًا.',
          ),
          wait: w('The list is still loading.', 'ما زالت القائمة تُحمَّل.'),
        },
      ],
    },
  },
  'read-chat': {
    pages: {
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          { heading: 'groupWaiting' },
          {
            at: 'marks',
            rows: [
              {
                title: karim,
                note: w('I paid this morning.', 'دفعت هذا الصباح.'),
                end: { minutes: 125 },
                state: ['wait', 'whyClaim'],
                at: 'karim',
              },
              {
                title: sara,
                note: lampAsked,
                end: { minutes: 40 },
                state: ['plain', 'whyNew'],
                at: 'sara',
              },
              {
                title: mona,
                note: w('My bookcase came with a scratch.', 'وصلت خزانة الكتب وبها خدش.'),
                end: { minutes: 15 },
                state: ['bad', 'whyCase'],
                at: 'mona',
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
            sides: [
              [
                {
                  state: ['bad', w('Waiting 2 h · Reply overdue', 'ينتظر منذ ساعتين · تأخر الرد')],
                  icon: 'clock',
                },
                {
                  text: w('21 hr 50 min left to reply', 'الوقت المتبقي للرد: 21 س 50 د'),
                  quiet: true,
                },
              ],
            ],
            at: 'time',
          },
          {
            line: [
              { text: 'handledByYou', quiet: true },
              { button: 'summary', at: 'summary' },
            ],
            at: 'who',
          },
          {
            card: 'summary',
            when: 'open',
            at: 'told',
            parts: [
              {
                rows: [
                  { title: 'summaryNote', note: w('Wants delivery on Sunday.', 'يريد التوصيل يوم الأحد.') },
                  { title: 'summaryOffer', note: w('Desk', 'مكتب'), end: { money: 150000 } },
                ],
              },
            ],
          },
          {
            sides: [
              [
                {
                  text: w('Omar took the conversation · 9:40 AM', 'استلم عمر المحادثة · 9:40 ص'),
                  quiet: true,
                },
                {
                  text: w('Omar closed the conversation · 11:05 AM', 'أغلق عمر المحادثة · 11:05 ص'),
                  quiet: true,
                },
                { text: 'threadCustomerWrote', quiet: true },
              ],
            ],
            at: 'lines',
          },
          {
            message: w('I paid this morning.', 'دفعت هذا الصباح.'),
            from: 'customer',
            meta: { time: '12:10' },
          },
          { state: ['wait', 'saysPaid'], icon: 'coins', at: 'paid' },
          {
            message: w('Thank you. I check it now.', 'شكرًا. سأتحقق الآن.'),
            from: 'team',
            meta: 'deliveredState',
            when: 'answered',
            at: 'reply',
          },
        ],
      },
    },
    start: { page: 'inbox' },
    scenes: [
      {
        say: w(
          'The marks in the list prepare you. Sara is new here, Mona has an open case, and Karim says he paid.',
          'تهيئك العلامات في القائمة. سارة عميلة جديدة، ولمنى حالة مفتوحة، وكريم يقول إنه دفع.',
        ),
        look: 'marks',
        press: 'karim',
        then: { page: 'chat' },
      },
      {
        say: w(
          '“{replyLate}” means the wait is longer than your business wants. Below is the time this channel still lets you write.',
          'تعني «{replyLate}» أن الانتظار تجاوز ما يريده نشاطك. وتحتها الوقت الذي ما زالت القناة تسمح لك فيه بالكتابة.',
        ),
        look: 'time',
      },
      {
        say: w(
          'The thin lines say who took the chat, who closed it, and when it opened again.',
          'توضح السطور الرفيعة من استلم المحادثة ومن أغلقها ومتى فُتحت مجددًا.',
        ),
        look: 'lines',
      },
      {
        say: w(
          '“{saysPaid}” is only what the customer wrote. Do not confirm the payment until it is checked.',
          'عبارة «{saysPaid}» هي كلام العميل فقط. لا تؤكد الدفعة قبل التحقق منها.',
        ),
        look: 'paid',
      },
      {
        say: w(
          'Under your reply you see how far it got: sent, delivered or read. Replies by the AI agent are marked too.',
          'تحت ردك ترى أين وصل: أُرسل أو وصل أو قُرئ. وردود المساعد الآلي عليها علامة أيضًا.',
        ),
        look: 'reply',
        show: { answered: true },
      },
    ],
    practice: {
      start: { page: 'inbox' },
      tasks: [
        {
          ask: w('One customer says he paid. Open his chat.', 'أبلغ أحد العملاء عن الدفع. افتح محادثته.'),
          press: 'karim',
          hint: w('Read the marks at the end of each line.', 'اقرأ العلامات في نهاية كل سطر.'),
          then: { page: 'chat' },
        },
        {
          ask: w(
            'See what your team noted, without reading the whole chat.',
            'اعرف ما دوّنه فريقك دون قراءة المحادثة كلها.',
          ),
          press: 'summary',
          hint: w('Look near the name of the customer.', 'انظر قرب اسم العميل.'),
          then: { open: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{summary}',
          say: w(
            'It shows the last private note, the offer and the next follow-up. The customer sees none of it.',
            'يعرض آخر ملاحظة خاصة والعرض والمتابعة التالية. لا يرى العميل شيئًا منها.',
          ),
          wait: openAny,
        },
        {
          at: '{groupChat}',
          say: w(
            'Here you see who had the chat, and how long the customer waited with each person.',
            'هنا ترى من تولى المحادثة، وكم انتظر العميل مع كل شخص.',
          ),
          wait: openAny,
        },
      ],
    },
  },
  'not-sent': {
    pages: {
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('When does my desk come?', 'متى يصل مكتبي؟'), from: 'customer' },
          { message: tomorrow, from: 'team', unless: 'arrived' },
          { message: tomorrow, from: 'team', meta: 'sentState', when: 'arrived' },
          {
            card: null,
            when: 'failed',
            at: 'failed',
            parts: [
              { state: ['bad', 'failedState'], icon: 'alert' },
              { text: 'refusedBusy' },
              { button: 'sendAgain', at: 'again' },
            ],
          },
          {
            card: null,
            when: 'unsure',
            at: 'unsure',
            parts: [
              { state: ['wait', 'unsureState'], icon: 'alert' },
              { text: 'unsureHelp' },
              {
                line: [
                  { button: 'lookAgain', at: 'look' },
                  { button: 'itArrived', at: 'arrived' },
                  { button: 'sendAgain', at: 'twice' },
                ],
                at: 'choices',
              },
            ],
          },
          {
            message: w('Thank you, see you tomorrow.', 'شكرًا، أراكم غدًا.'),
            from: 'customer',
            when: 'thanks',
            at: 'thanks',
          },
          {
            card: null,
            when: 'changed',
            at: 'changed',
            parts: [
              { text: 'changed' },
              { button: 'reviewLatest', at: 'reviewed' },
              {
                field: 'replyHint',
                value: w('Is the morning good for you?', 'هل يناسبك الصباح؟'),
              },
            ],
          },
        ],
      },
    },
    start: { failed: true },
    scenes: [
      {
        say: w(
          '“{failedState}” means the customer did not get your message. The reason stands under it.',
          'تعني «{failedState}» أن رسالتك لم تصل إلى العميل. والسبب مكتوب تحتها.',
        ),
        look: 'failed',
      },
      {
        say: w(
          'Do what the reason asks, here to wait a minute. Then press “{sendAgain}”. It goes out at once.',
          'افعل ما يطلبه السبب، وهو هنا الانتظار دقيقة. ثم اضغط «{sendAgain}» فتُرسل فورًا.',
        ),
        look: 'again',
        press: 'again',
        then: { failed: false, arrived: true },
      },
      {
        say: w(
          '“{unsureState}” is different. The line broke while sending, so the customer may have the message already.',
          'أما «{unsureState}» فمختلفة. انقطع الاتصال أثناء الإرسال، وربما وصلت الرسالة إلى العميل.',
        ),
        look: 'unsure',
        show: { unsure: true, arrived: false },
      },
      {
        say: w(
          'Press “{lookAgain}” first, or “{itArrived}” if you know it did. Sending again can give the customer the same words twice.',
          'اضغط «{lookAgain}» أولًا، أو «{itArrived}» إذا كنت متأكدًا. قد يستلم العميل الكلام نفسه مرتين إذا أعدت الإرسال.',
        ),
        look: 'choices',
        press: 'look',
        then: { unsure: false, arrived: true },
      },
      {
        say: w(
          'If the customer writes while you type, your reply waits. Read the new message, confirm it, then send.',
          'إذا كتب العميل وأنت تكتب، ينتظر ردك. اقرأ الرسالة الجديدة وأكّد ذلك، ثم أرسل.',
        ),
        look: 'changed',
        show: { thanks: true, changed: true },
      },
    ],
    practice: {
      start: { failed: true },
      tasks: [
        {
          ask: w('You waited a minute. Try it once more.', 'انتظرت دقيقة. حاول مرة أخرى.'),
          press: 'again',
          hint: w('The button is under the reason.', 'الزر تحت السبب.'),
          then: { failed: false, unsure: true, thanks: true },
        },
        {
          ask: w(
            'Now the app is not sure. Read what Sara wrote, then choose.',
            'التطبيق غير متأكد الآن. اقرأ ما كتبته سارة ثم اختر.',
          ),
          press: 'arrived',
          hint: w('Sara answers your message, so she has it.', 'سارة ترد على رسالتك، إذن وصلتها.'),
          then: { unsure: false, arrived: true },
        },
      ],
    },
    check: {
      ask: w(
        'A payment link shows “{unsureState}”. What do you do first?',
        'يظهر على رابط دفع «{unsureState}». ماذا تفعل أولًا؟',
      ),
      answers: [
        {
          text: w('I send it again, to be safe', 'أرسله مجددًا للاحتياط'),
          because: w(
            'The customer may get two links and wonder which one to pay.',
            'قد يستلم العميل رابطين ولا يعرف أيهما يدفع.',
          ),
        },
        {
          text: w('I find out whether it arrived', 'أتحقق هل وصل'),
          right: true,
          because: w(
            'Right. Press “{lookAgain}”, or look at the chat on the channel itself.',
            'صحيح. اضغط «{lookAgain}»، أو انظر إلى المحادثة في القناة نفسها.',
          ),
        },
        {
          text: w('I close the conversation', 'أغلق المحادثة'),
          because: w(
            'Then nobody notices if the customer never got the link.',
            'عندها لن ينتبه أحد إذا لم يصل الرابط إلى العميل.',
          ),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: 'reply-box',
          say: w(
            'A message that did not go stays above this box, with its reason and its buttons.',
            'تبقى الرسالة التي لم تُرسل فوق هذا المربع مع سببها وأزرارها.',
          ),
          wait: openAny,
        },
      ],
    },
  },
  'saved-replies': {
    pages: {
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          { message: w('Do you deliver on Friday?', 'هل توصلون يوم الجمعة؟'), from: 'customer' },
          { message: { from: 'sent' }, from: 'team', meta: 'sentState', when: 'sent', at: 'sent' },
          { button: 'manageReplies', icon: 'comments', unless: 'list', at: 'open' },
          {
            card: 'manageReplies',
            when: 'list',
            at: 'list',
            parts: [
              { heading: w('Delivery days', 'أيام التوصيل') },
              { text: delivery, quiet: true },
              { button: w('Insert into draft', 'إدراج في المسودة'), at: 'days' },
              { heading: w('Returns', 'الإرجاع') },
              {
                text: w('You can return an item for 14 days.', 'يمكنك إرجاع المنتج خلال 14 يومًا.'),
                quiet: true,
              },
              { button: w('Insert into draft', 'إدراج في المسودة'), at: 'returns' },
            ],
          },
          { field: 'replyHint', fill: 'words', tall: true, at: 'box' },
          { button: onWhatsApp, icon: 'send', main: true, at: 'send' },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w(
          'Mona asks what many people ask. Press “{manageReplies}”. On a phone it is under “{replyTools}”.',
          'تسأل منى ما يسأله كثيرون. اضغط «{manageReplies}». على الهاتف تجدها تحت «{replyTools}».',
        ),
        look: 'open',
        press: 'open',
        then: { list: true },
      },
      {
        say: w(
          'Find the one that fits and insert it. The customer gets nothing yet.',
          'اختر الرد المناسب وأدرجه. لا يصل شيء إلى العميل بعد.',
        ),
        look: 'list',
        press: 'days',
        then: { list: false, words: delivery },
      },
      {
        say: w(
          'The words come after what you already wrote. Change them until they answer this customer.',
          'تأتي الكلمات بعد ما كتبته أنت. عدّلها حتى تجيب هذا العميل.',
        ),
        look: 'box',
        show: { words: deliveryToMona },
        press: 'send',
        then: { words: undefined, sent: deliveryToMona },
      },
      {
        say: w(
          'On a computer there is a shorter way: type / in the empty box, and the list opens.',
          'على الكمبيوتر توجد طريقة أقصر: اكتب / في المربع الفارغ فتُفتح القائمة.',
        ),
        look: 'box',
        show: { words: '/', list: true },
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w('Look for a ready answer.', 'ابحث عن رد جاهز.'),
          press: 'open',
          hint: w('The button is above the reply box.', 'الزر فوق مربع الرد.'),
          then: { list: true },
        },
        {
          ask: w('Insert the reply that answers Mona.', 'أدرج الرد الذي يجيب منى.'),
          press: 'days',
          hint: w('She asks about a day of delivery.', 'هي تسأل عن يوم التوصيل.'),
          then: { list: false, words: delivery },
        },
        {
          ask: w('The words fit. Send them.', 'الكلمات مناسبة. أرسلها.'),
          press: 'send',
          hint: w('The send button is under the box.', 'زر الإرسال تحت المربع.'),
          then: { words: undefined, sent: delivery },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{manageReplies}',
          say: w(
            'Open it and read what your business has ready. An owner adds new ones in the settings.',
            'افتحها واقرأ ما جهّزه نشاطك. يضيف المالك ردودًا جديدة من الإعدادات.',
          ),
          wait: openAny,
        },
      ],
    },
  },
  'approved-files': {
    pages: {
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('Can I see the oak lamp?', 'هل يمكنني رؤية مصباح البلوط؟'), from: 'customer' },
          {
            sides: [
              [
                { drop: w('Oak lamp', 'مصباح بلوط'), icon: 'image' },
                { message: { from: 'sent' }, from: 'team', meta: 'sentState' },
              ],
            ],
            when: 'sent',
            at: 'sent',
          },
          { button: 'approvedPick', icon: 'image', unless: 'list', at: 'open' },
          {
            card: 'approvedPick',
            when: 'list',
            at: 'list',
            parts: [
              {
                sides: [
                  [
                    { drop: w('Oak lamp', 'مصباح بلوط'), icon: 'image', unless: 'over' },
                    { button: 'useInReply', unless: 'over', at: 'picture' },
                  ],
                  [
                    {
                      rows: [
                        {
                          title: w('How to clean oak', 'تنظيف خشب البلوط'),
                          note: w('example.com/oak', 'example.com/oak'),
                          icon: 'link',
                        },
                      ],
                    },
                    { button: 'approvedPickLink', at: 'link' },
                  ],
                ],
              },
            ],
          },
          {
            state: ['plain', w('Oak lamp', 'مصباح بلوط')],
            icon: 'image',
            when: 'attached',
            at: 'attached',
          },
          { field: 'replyHint', fill: 'words', tall: true, at: 'box' },
          { button: onWhatsApp, icon: 'send', main: true, at: 'send' },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w(
          'Your business keeps approved pictures and links ready. They are under “{approvedPick}”.',
          'يحتفظ نشاطك بصور وروابط معتمدة جاهزة. تجدها في «{approvedPick}».',
        ),
        look: 'open',
        press: 'open',
        then: { list: true },
      },
      {
        say: w(
          '“{useInReply}” puts the picture and its words into your reply.',
          'يضع «{useInReply}» الصورة وكلماتها في ردك.',
        ),
        look: 'picture',
        press: 'picture',
        then: { list: false, attached: true, words: lampWords },
      },
      {
        say: w(
          'Nothing is sent before you press send. Until then you can change the words or remove the picture.',
          'لا يُرسل شيء قبل أن تضغط الإرسال. حتى ذلك الحين يمكنك تعديل الكلمات أو إزالة الصورة.',
        ),
        look: 'send',
        press: 'send',
        then: { attached: false, words: undefined, sent: lampWords },
      },
      {
        say: w(
          'A link goes in with its title. If the customer needs something to open it, that is written there too.',
          'يدخل الرابط مع عنوانه. وإذا احتاج العميل إلى شيء ليفتحه، يُكتب ذلك أيضًا.',
        ),
        look: 'link',
        show: { list: true },
        press: 'link',
        then: { list: false, words: oakLink },
      },
      {
        say: w(
          'When a picture or link is out of date, it leaves this list. A reply that still holds it is not accepted.',
          'عندما تنتهي مدة صورة أو رابط، يختفي من هذه القائمة. ولا يُقبل رد ما زال يحمله.',
        ),
        look: 'list',
        show: { list: true, over: true, words: undefined },
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w('Find the approved picture.', 'ابحث عن الصورة المعتمدة.'),
          press: 'open',
          hint: w('Look above the reply box.', 'انظر فوق مربع الرد.'),
          then: { list: true },
        },
        {
          ask: w('Sara wants to see the lamp. Put it in your reply.', 'تريد سارة رؤية المصباح. ضعه في ردك.'),
          press: 'picture',
          hint: w('She asked for a picture, not for a link.', 'طلبت صورة وليس رابطًا.'),
          then: { list: false, attached: true, words: lampWords },
        },
        {
          ask: w('Send it.', 'أرسله.'),
          press: 'send',
          hint: w('The send button is under the box.', 'زر الإرسال تحت المربع.'),
          then: { attached: false, words: undefined, sent: lampWords },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{approvedPick}',
          say: w(
            'Look here before you search your own phone for a picture.',
            'انظر هنا قبل أن تبحث عن صورة في هاتفك.',
          ),
          wait: openAny,
        },
      ],
    },
  },
  suggestion: {
    pages: {
      chat: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { message: w('Does the desk have a drawer?', 'هل للمكتب درج؟'), from: 'customer' },
          { message: { from: 'sent' }, from: 'team', meta: 'aiDraftEdited', when: 'sent', at: 'sent' },
          { message: { from: 'asIs' }, from: 'team', meta: 'aiDraft', when: 'asIs' },
          {
            card: 'suggestTitle',
            when: 'ready',
            at: 'draft',
            parts: [
              { text: drawer },
              {
                sides: [
                  [
                    { text: 'suggestSources', quiet: true },
                    {
                      rows: [{ title: w('Desk: size and parts', 'المكتب: المقاس والأجزاء'), icon: 'check' }],
                    },
                  ],
                ],
                at: 'sources',
              },
              {
                line: [
                  { button: 'suggestUse', main: true, at: 'use' },
                  { button: 'suggestAgain', at: 'other' },
                  { button: 'suggestInArabic', at: 'arabic' },
                  { button: 'suggestDiscard', at: 'discard' },
                ],
              },
            ],
          },
          {
            card: 'suggestTitle',
            when: 'stuck',
            at: 'stuck',
            parts: [
              { state: ['wait', 'helpPolicy'], icon: 'help' },
              { button: w('Hand over to Delivery', 'تسليم إلى فريق التوصيل'), icon: 'route', at: 'pass' },
            ],
          },
          { button: 'suggestReply', icon: 'draft', unless: 'ready', at: 'ask' },
          { field: 'replyHint', fill: 'words', tall: true, at: 'box' },
          { button: onWhatsApp, icon: 'send', main: true, at: 'send' },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w(
          'Press “{suggestReply}”. The app reads the chat and writes a draft for you. The customer sees nothing of it.',
          'اضغط «{suggestReply}». يقرأ التطبيق المحادثة ويكتب لك مسودة. لا يرى العميل شيئًا منها.',
        ),
        look: 'ask',
        press: 'ask',
        then: { ready: true },
      },
      {
        say: w(
          '“{suggestSources}” names the approved answers and prices it used. If it names none, check every fact yourself.',
          'توضح «{suggestSources}» الإجابات والأسعار المعتمدة التي استخدمها. إذا كانت فارغة فراجع كل معلومة بنفسك.',
        ),
        look: 'sources',
      },
      {
        say: w(
          '“{suggestUse}” copies it into your box. Read it, change it, and send it as your own answer.',
          'ينسخه «{suggestUse}» إلى مربعك. اقرأه وعدّله ثم أرسله ردًا منك.',
        ),
        look: 'use',
        press: 'use',
        then: { ready: false, words: drawer },
      },
      {
        say: w(
          'After sending, your team sees that AI helped with the words. The customer does not see this mark.',
          'بعد الإرسال يرى فريقك أن الذكاء الاصطناعي ساعد في الصياغة. لا يرى العميل هذه العلامة.',
        ),
        look: 'sent',
        show: {
          words: undefined,
          sent: w('Yes, Karim. It has one wide drawer.', 'نعم يا كريم. له درج عريض واحد.'),
        },
      },
      {
        say: w(
          'If no approved answer fits, it says so, and you answer yourself. A topic of another team can be handed over here.',
          'إذا لم توجد إجابة معتمدة، يخبرك بذلك وتجيب أنت. ويمكن تسليم موضوع يخص فريقًا آخر من هنا.',
        ),
        look: 'stuck',
        show: { sent: undefined, stuck: true },
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w('Let the app write a first draft.', 'دع التطبيق يكتب مسودة أولى.'),
          press: 'ask',
          hint: w('The button is above the reply box.', 'الزر فوق مربع الرد.'),
          then: { ready: true },
        },
        {
          ask: w(
            'It names its source and it is right. Take it into your reply.',
            'ذكر المصدر والمعلومة صحيحة. خذه إلى ردك.',
          ),
          press: 'use',
          hint: w('The draft has to get into your box.', 'يجب أن تنتقل المسودة إلى مربعك.'),
          then: { ready: false, words: drawer },
        },
        {
          ask: w('You have read it. Send it.', 'لقد قرأته. أرسله.'),
          press: 'send',
          hint: w('The send button is under the box.', 'زر الإرسال تحت المربع.'),
          then: { words: undefined, asIs: drawer },
        },
      ],
    },
    check: {
      ask: w(
        'The draft names a price, and there is no source under it. What do you do?',
        'تذكر المسودة سعرًا ولا يوجد تحتها مصدر. ماذا تفعل؟',
      ),
      answers: [
        {
          text: w('Send it, the app knows the prices', 'أرسلها، فالتطبيق يعرف الأسعار'),
          because: w(
            'Without a source the price may be wrong, and the customer will hold you to it.',
            'بلا مصدر قد يكون السعر خاطئًا، وسيطالبك العميل به.',
          ),
        },
        {
          text: w('Look the price up first', 'أتحقق من السعر أولًا'),
          right: true,
          because: w(
            'Right. You send the reply, so you answer for each number in it.',
            'صحيح. أنت من يرسل الرد، فأنت مسؤول عن كل رقم فيه.',
          ),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{suggestReply}',
          say: w(
            'Try it on a real question. Nothing leaves until you send it.',
            'جرّبه على سؤال حقيقي. لا يخرج شيء حتى ترسله.',
          ),
          wait: w(
            'Open a conversation that you handle. The button is there when an owner has turned on AI help.',
            'افتح محادثة تتولاها أنت. يظهر الزر إذا شغّل المالك مساعدة الذكاء الاصطناعي.',
          ),
        },
      ],
    },
  },
  files: {
    pages: {
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          {
            message: w('Can you show me the bookcase?', 'هل يمكنك أن تريني خزانة الكتب؟'),
            from: 'customer',
            unless: 'got',
          },
          { drop: w('bookcase.jpg', 'bookcase.jpg'), icon: 'image', when: 'sent', at: 'sent' },
          {
            card: 'voiceNote',
            when: 'got',
            at: 'got',
            parts: [
              {
                line: [
                  { button: w('Play 0:12', 'تشغيل 0:12'), icon: 'play' },
                  { button: 'downloadFile', icon: 'download' },
                ],
              },
              {
                text: w(
                  '“Please bring it on Sunday after five.”',
                  '«من فضلكم أحضروها يوم الأحد بعد الخامسة.»',
                ),
              },
              { text: 'wordsMachine', quiet: true },
              { button: 'wordsCorrect', at: 'correct' },
            ],
          },
          { state: ['plain', w('bookcase.jpg', 'bookcase.jpg')], icon: 'image', when: 'file', at: 'file' },
          { state: ['plain', 'voiceNote'], icon: 'mic', when: 'voice', at: 'voice' },
          {
            card: w('Recording 0:07', 'جارٍ التسجيل 0:07'),
            when: 'recording',
            at: 'recording',
            parts: [
              {
                line: [
                  { button: 'stopRecording', icon: 'stop', main: true, at: 'stop' },
                  { button: 'discardRecording', at: 'drop' },
                ],
              },
            ],
          },
          { field: 'replyHint', fill: 'words', tall: true, unless: 'got', at: 'box' },
          {
            line: [
              { button: 'attachFile', icon: 'attach', at: 'clip' },
              { button: 'recordVoice', icon: 'mic', at: 'mic' },
              { button: onWhatsApp, icon: 'send', main: true, at: 'send' },
            ],
            unless: 'got',
          },
        ],
      },
      team: {
        title: mona,
        nav: 'inbox',
        blocks: [
          {
            card: 'attachments',
            at: 'private',
            parts: [
              { rows: [{ title: w('Signed delivery note', 'إيصال تسليم موقّع'), icon: 'lock' }] },
              { drop: 'chooseFile', icon: 'file' },
              { button: 'addFile' },
              { text: 'fileLimit', quiet: true },
            ],
          },
        ],
      },
    },
    start: { page: 'chat' },
    scenes: [
      {
        say: w(
          'Press the clip to add a file. You can also drop or paste a picture. A reply holds up to 10 files of 16 MB each.',
          'اضغط المشبك لإضافة ملف. ويمكنك أيضًا إفلات صورة أو لصقها. يحمل الرد حتى 10 ملفات، كل منها 16 ميغابايت.',
        ),
        look: 'clip',
        press: 'clip',
        then: { file: true },
      },
      {
        say: w(
          'To speak instead, press the microphone. A voice note can last 5 minutes.',
          'إذا أردت أن تتكلم فاضغط الميكروفون. قد تصل الرسالة الصوتية إلى 5 دقائق.',
        ),
        look: 'mic',
        show: { file: false },
        press: 'mic',
        then: { recording: true },
      },
      {
        say: w(
          '“{stopRecording}” puts it into your reply. Listen to it there. It leaves only when you press send.',
          'يضعها «{stopRecording}» في ردك. استمع إليها هناك. لا تخرج إلا عندما تضغط الإرسال.',
        ),
        look: 'recording',
        press: 'stop',
        then: { recording: false, voice: true },
      },
      {
        say: w(
          'Play what a customer sends, or save it. With AI help its words stand below. Listen before you trust them.',
          'شغّل ما يرسله العميل أو نزّله. مع مساعدة الذكاء الاصطناعي تظهر كلماته تحته. استمع قبل أن تعتمد عليها.',
        ),
        look: 'got',
        show: { voice: false, got: true },
      },
      {
        say: w(
          'Files under “{attachments}” are for your team. The customer never gets them.',
          'الملفات في «{attachments}» لفريقك. لا تصل إلى العميل أبدًا.',
        ),
        look: 'private',
        show: { page: 'team' },
      },
    ],
    practice: {
      start: { page: 'chat' },
      tasks: [
        {
          ask: w('Add a picture of the bookcase.', 'أضف صورة لخزانة الكتب.'),
          press: 'clip',
          hint: w('Look for the clip.', 'ابحث عن المشبك.'),
          then: { file: true },
        },
        {
          ask: w('Send it to Mona.', 'أرسلها إلى منى.'),
          press: 'send',
          hint: w('The picture still waits in your reply.', 'ما زالت الصورة تنتظر في ردك.'),
          then: { file: false, sent: true },
        },
        {
          ask: w('Now say something about it. Start a recording.', 'والآن قل شيئًا عنها. ابدأ التسجيل.'),
          press: 'mic',
          hint: w('Look for the microphone.', 'ابحث عن الميكروفون.'),
          then: { recording: true },
        },
        {
          ask: w('You have finished speaking. Keep the recording.', 'انتهيت من الكلام. احتفظ بالتسجيل.'),
          press: 'stop',
          hint: w('One of the two buttons throws it away.', 'أحد الزرين يحذف التسجيل.'),
          then: { recording: false, voice: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{attachFile}',
          say: w(
            'The file goes out with your next reply. If a file from the customer did not load, “{fileAgain}” stands in its place.',
            'يذهب الملف مع ردك التالي. وإذا لم يُحمَّل ملف من العميل، تجد مكانه «{fileAgain}».',
          ),
          wait: openAny,
        },
        {
          at: '{attachments}',
          say: w(
            'Keep papers here that only your team should see.',
            'احفظ هنا الأوراق التي يجب أن يراها فريقك فقط.',
          ),
          wait: openAny,
        },
      ],
    },
  },
  'hand-over': {
    pages: {
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { state: ['plain', 'handledByYou'], icon: 'user', at: 'yours' },
          { message: w('I want to pay today.', 'أريد الدفع اليوم.'), from: 'customer' },
          {
            card: 'assignment',
            at: 'panel',
            parts: [
              {
                choice: 'handOverTo',
                chosen: 'to',
                at: 'people',
                options: [
                  { at: 'lina', label: lina },
                  { at: 'omar', label: w('Omar (on a break)', 'عمر (في استراحة)') },
                ],
              },
              { field: 'handOverNote', fill: 'why', tall: true, at: 'why' },
              { button: 'handOver', main: true, at: 'go' },
            ],
          },
        ],
      },
      lina: {
        title: w('What Lina sees', 'ما تراه لينا'),
        nav: 'inbox',
        blocks: [
          {
            rows: [
              {
                title: sara,
                person: true,
                note: w('I want to pay today.', 'أريد الدفع اليوم.'),
                end: { minutes: 9 },
              },
            ],
            at: 'row',
          },
          {
            text: w('You handed it to Lina · 2:20 PM', 'سلّمت المحادثة إلى لينا · 2:20 م'),
            quiet: true,
            at: 'line',
          },
          { message: { from: 'why' }, from: 'note', meta: 'note', at: 'told' },
        ],
      },
      omar: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            state: ['plain', w('Handled by Omar', 'المسؤول: عمر')],
            icon: 'user',
            unless: 'taken',
            at: 'his',
          },
          { state: ['good', 'handledByYou'], icon: 'user', when: 'taken', at: 'his' },
          { message: w('Is anybody there?', 'هل من أحد هنا؟'), from: 'customer' },
          {
            card: null,
            unless: 'taken',
            at: 'take',
            parts: [
              { field: 'takeOverReason', fill: 'because', at: 'because' },
              { text: 'teamOnlyNote', quiet: true },
              { button: 'takeOver', main: true, at: 'over' },
            ],
          },
          {
            card: 'handlingTitle',
            when: 'taken',
            at: 'log',
            parts: [
              {
                rows: [
                  { title: omar, icon: 'user', end: { minutes: 55 } },
                  { title: w('You', 'أنت'), icon: 'user', note: { from: 'because' }, end: { minutes: 1 } },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'chat' },
    scenes: [
      {
        say: w(
          'You hand a chat over beside it, under “{groupChat}”. The list says who is busy, on a break or off shift.',
          'تسلّم المحادثة من جانبها، تحت «{groupChat}». توضح القائمة من هو مشغول أو في استراحة أو خارج الوردية.',
        ),
        look: 'people',
        press: 'lina',
        then: { to: 'lina' },
      },
      {
        say: w(
          'Write why, and what Lina has to know. Without this the chat does not move. The customer does not see it.',
          'اكتب السبب وما يجب أن تعرفه لينا. لا تنتقل المحادثة بدونه. لا يراه العميل.',
        ),
        look: 'why',
        show: { why: w('She pays today. Keep one lamp for her.', 'ستدفع اليوم. احتفظي لها بمصباح واحد.') },
        press: 'go',
        then: { page: 'lina' },
      },
      {
        say: w(
          'Lina gets a notice and your note. Sara’s wait goes on, it does not start again. An agent cannot open the chat any more.',
          'يصل إلى لينا إشعار مع ملاحظتك. يستمر انتظار سارة ولا يبدأ من جديد. ولا يستطيع الموظف فتح المحادثة بعد ذلك.',
        ),
        look: 'told',
      },
      {
        say: w(
          'Omar is away and Karim waits. An owner or a manager can take the chat over and must say why. An agent asks Omar for it.',
          'عمر غائب وكريم ينتظر. يستطيع المالك أو المدير نقل المحادثة إليه مع ذكر السبب. أما الموظف فيطلبها من عمر.',
        ),
        look: 'take',
        show: { page: 'omar', because: w('Omar is ill today.', 'عمر مريض اليوم.') },
        press: 'over',
        then: { taken: true },
      },
      {
        say: w(
          'Each move stays in the chat, with the reason and how long the customer waited with each person.',
          'يبقى كل انتقال في المحادثة مع سببه والوقت الذي انتظره العميل مع كل شخص.',
        ),
        look: 'log',
      },
    ],
    practice: {
      start: { page: 'chat' },
      tasks: [
        {
          ask: w(
            'Your day ends. Choose a colleague who is at work.',
            'انتهى يومك. اختر زميلًا موجودًا في العمل.',
          ),
          press: 'lina',
          hint: w('The words beside a name say who is not there.', 'توضح الكلمات بجانب الاسم من ليس موجودًا.'),
          then: { to: 'lina' },
        },
        {
          ask: w('Tell Lina what Sara wants, then hand over.', 'أخبر لينا بما تريده سارة ثم سلّم المحادثة.'),
          press: 'go',
          writes: w('Write the note first.', 'اكتب الملاحظة أولًا.'),
          into: 'why',
          hint: w('The button is under the note.', 'الزر تحت الملاحظة.'),
          then: { page: 'lina' },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{groupChat}',
          say: w(
            'Who has the chat, and handing it over, are in this part.',
            'في هذا القسم ترى من يتولى المحادثة وتسلّمها.',
          ),
          wait: openAny,
        },
        {
          at: '{assignment}',
          say: w(
            'Handing over here is real. Owners and managers can also choose a team or the shared queue.',
            'التسليم هنا حقيقي. ويمكن للمالك والمدير أيضًا اختيار فريق أو القائمة المشتركة.',
          ),
          wait: w('Open “{groupChat}” beside the conversation.', 'افتح «{groupChat}» بجانب المحادثة.'),
        },
      ],
    },
  },
  email: {
    pages: {
      mail: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { heading: w('Size of the desk', 'مقاس المكتب'), at: 'subject' },
          {
            message: w('How wide is the desk?', 'كم عرض المكتب؟'),
            from: 'customer',
            meta: w('Email · 10:12 AM', 'بريد · 10:12 ص'),
          },
          { button: 'mailEarlier', icon: 'history', unless: 'old', at: 'earlier' },
          {
            text: w(
              'Karim, last week: “Do you have this desk in oak?”',
              'كريم، الأسبوع الماضي: «هل لديكم هذا المكتب من خشب البلوط؟»',
            ),
            quiet: true,
            when: 'old',
            at: 'old',
          },
          { message: { from: 'sent' }, from: 'team', meta: 'sentState', when: 'sent', at: 'sent' },
          {
            card: null,
            when: 'back',
            at: 'back',
            parts: [{ state: ['bad', 'mailCameBack'], icon: 'mail' }, { text: 'mailCameBackHelp' }],
          },
          { button: 'mailNoCopies', icon: 'mail', unless: 'open', at: 'copies' },
          {
            card: 'mailNoCopies',
            when: 'open',
            at: 'panel',
            parts: [
              { rows: [{ title: { from: 'added' }, icon: 'mail', when: 'added', at: 'copy' }] },
              { field: 'addCopyTo', fill: 'address', unless: 'added', at: 'address' },
              { button: 'addCopy', unless: 'added', at: 'add' },
              { text: 'mailEnds', quiet: true },
              { text: w('Huda, Noor Home', 'هدى، نور هوم'), at: 'signature' },
            ],
          },
          { field: 'replyHint', fill: 'words', tall: true, at: 'box' },
          { button: w('Send on Email', 'إرسال عبر البريد'), icon: 'send', main: true, at: 'send' },
        ],
      },
    },
    start: {},
    scenes: [
      {
        say: w(
          'An email comes into the same inbox. Its subject stands on top, and your answer keeps it.',
          'يصل البريد إلى الوارد نفسه. يظهر موضوعه في الأعلى، ويحتفظ به ردك.',
        ),
        look: 'subject',
      },
      {
        say: w(
          'Older emails that were quoted are folded away. “{mailEarlier}” opens them.',
          'الرسائل الأقدم المقتبسة مطوية. تفتحها «{mailEarlier}».',
        ),
        look: 'earlier',
        press: 'earlier',
        then: { old: true },
      },
      {
        say: w(
          'Does somebody else need the answer? Add the address here. A reply can copy 10 people, and they see each other.',
          'هل يحتاج شخص آخر إلى الرد؟ أضف عنوانه هنا. يحمل الرد حتى 10 نسخ، ويرى أصحابها بعضهم.',
        ),
        look: 'address',
        show: { old: false, open: true, address: 'sales@example.com' },
        press: 'add',
        then: { added: 'sales@example.com', address: undefined },
      },
      {
        say: w(
          'Do not type your name at the end. Your name and the business signature are added to every email.',
          'لا تكتب اسمك في النهاية. يُضاف اسمك وتوقيع النشاط إلى كل رسالة.',
        ),
        look: 'signature',
      },
      {
        say: w(
          '“{mailCameBack}” means the address did not take your email. Ask for another address or use another channel.',
          'تعني «{mailCameBack}» أن العنوان لم يستلم بريدك. اطلب عنوانًا آخر أو استخدم قناة أخرى.',
        ),
        look: 'back',
        show: {
          open: false,
          added: undefined,
          back: true,
          sent: w('It is 140 cm wide.', 'عرضه 140 سم.'),
        },
      },
    ],
    practice: {
      start: {},
      tasks: [
        {
          ask: w(
            'Karim’s partner needs the answer too. Open the copies.',
            'يحتاج شريك كريم إلى الرد أيضًا. افتح النسخ.',
          ),
          press: 'copies',
          hint: w('The button is above the reply box.', 'الزر فوق مربع الرد.'),
          then: { open: true },
        },
        {
          ask: w('Write partner@example.com and add it.', 'اكتب partner@example.com وأضفه.'),
          press: 'add',
          writes: w('Write the address first.', 'اكتب العنوان أولًا.'),
          into: 'address',
          hint: w('The button is under the address.', 'الزر تحت العنوان.'),
          then: (shown) => ({ added: shown.address, address: undefined }),
        },
        {
          ask: w('Write how wide the desk is, 140 cm, and send.', 'اكتب عرض المكتب، 140 سم، ثم أرسل.'),
          press: 'send',
          writes: w('Write the answer first.', 'اكتب الرد أولًا.'),
          into: 'words',
          hint: w('The send button is under the box.', 'زر الإرسال تحت المربع.'),
          then: (shown) => ({ open: false, sent: shown.words, words: undefined }),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{mailNoCopies}',
          say: w(
            'Check it before each email. The copies of the last email are filled in for you.',
            'راجعها قبل كل رسالة. تُملأ نسخ الرسالة الأخيرة تلقائيًا.',
          ),
          wait: w(
            'Open a conversation that came by email. If the last email had copies, you see their names in this place.',
            'افتح محادثة وصلت عبر البريد. إذا كان في الرسالة الأخيرة نسخ، ترى أسماءها في هذا المكان.',
          ),
        },
      ],
    },
  },
  'close-chat': {
    pages: {
      chat: {
        title: mona,
        nav: 'inbox',
        blocks: [
          { message: { from: 'last' }, from: 'customer' },
          { button: 'closeConversation', icon: 'check', unless: 'closed', at: 'close' },
          {
            card: null,
            when: 'closed',
            at: 'closed',
            parts: [
              { state: ['plain', w('Closed by you, 2:05 PM', 'أغلقتها أنت، 2:05 م')], icon: 'check' },
              {
                line: [
                  { button: 'openAgain', icon: 'undo', at: 'open' },
                  { button: 'nextWaiting', icon: 'arrow', at: 'next' },
                ],
              },
            ],
          },
          { text: 'threadCustomerWrote', quiet: true, when: 'wrote', at: 'line' },
          {
            message: w('One more thing: do you sell lamps?', 'سؤال آخر: هل تبيعون المصابيح؟'),
            from: 'customer',
            when: 'wrote',
          },
          {
            card: 'leadTitle',
            end: ['plain', 'leadNormal'],
            unless: 'high',
            at: 'normal',
            parts: [
              { button: 'leadChange', icon: 'edit', unless: 'edit', at: 'change' },
              {
                choice: null,
                chosen: 'level',
                when: 'edit',
                at: 'levels',
                options: [
                  { at: 'top', label: 'leadHigh' },
                  { at: 'middle', label: 'leadNormal' },
                  { at: 'low', label: 'leadLow' },
                ],
              },
              { field: 'leadWhy', fill: 'why', when: 'edit', at: 'why' },
              { button: 'leadSave', main: true, when: 'edit', at: 'save' },
            ],
          },
          {
            card: 'leadTitle',
            end: ['bad', 'leadHigh'],
            when: 'high',
            at: 'high',
            parts: [
              { text: w('Set by you', 'حددتها أنت'), quiet: true },
              { button: 'leadAuto', at: 'auto' },
            ],
          },
        ],
      },
    },
    start: { last: thanks, level: 'middle' },
    scenes: [
      {
        say: w(
          'Nothing is left to do for Mona. “{closeConversation}” takes her off your list.',
          'لم يبق شيء لمنى. يزيلها «{closeConversation}» من قائمتك.',
        ),
        look: 'close',
        press: 'close',
        then: { closed: true },
      },
      {
        say: w(
          'She is not told that you closed it. Follow-up messages you planned stop. If you ask for ratings, that question is sent later.',
          'لا تُبلَّغ بأنك أغلقتها. تتوقف رسائل المتابعة التي خططت لها. وإن كنتم تطلبون التقييم، يُرسل السؤال لاحقًا.',
        ),
        look: 'closed',
      },
      {
        say: w(
          'When she writes again, the chat opens by itself. You can also press “{openAgain}”.',
          'عندما تكتب مجددًا تُفتح المحادثة وحدها. ويمكنك أيضًا ضغط «{openAgain}».',
        ),
        look: 'line',
        show: { closed: false, wrote: true },
      },
      {
        say: w(
          'The app sets a priority from what customers do. When you know more, press “{leadChange}” and choose.',
          'يحدد التطبيق الأولوية مما يفعله العملاء. عندما تعرف أكثر، اضغط «{leadChange}» واختر.',
        ),
        look: 'levels',
        show: { edit: true },
        press: 'top',
        then: { level: 'top' },
      },
      {
        say: w(
          'Your choice stays until somebody changes it. It moves her up under “{likelyBuyers}”. She does not see it.',
          'يبقى اختيارك حتى يغيّره أحد. ويرفعها في قائمة «{likelyBuyers}». وهي لا تراه.',
        ),
        look: 'save',
        show: { why: w('Buys for a new flat', 'تشتري لشقة جديدة') },
        press: 'save',
        then: { edit: false, high: true },
      },
    ],
    practice: {
      start: {
        last: w('I need three desks this week.', 'أحتاج إلى ثلاثة مكاتب هذا الأسبوع.'),
        level: 'middle',
      },
      tasks: [
        {
          ask: w('This is urgent. Begin to change the priority.', 'هذا عاجل. ابدأ بتغيير الأولوية.'),
          press: 'change',
          hint: w('Look in the part about priority.', 'انظر في قسم الأولوية.'),
          then: { edit: true },
        },
        {
          ask: w('Choose the priority that puts her first.', 'اختر الأولوية التي تضعها أولًا.'),
          press: 'top',
          hint: w('There are three levels.', 'توجد ثلاثة مستويات.'),
          then: { level: 'top' },
        },
        {
          ask: w('Keep your choice.', 'احفظ اختيارك.'),
          press: 'save',
          hint: w('It counts only after you save it.', 'لا يسري إلا بعد حفظه.'),
          then: { edit: false, high: true },
        },
        {
          ask: w(
            'Later the order is done and Mona says thank you. Close the chat.',
            'اكتمل الطلب لاحقًا وشكرتك منى. أغلق المحادثة.',
          ),
          press: 'close',
          hint: w('Look for the check mark.', 'ابحث عن علامة الصح.'),
          then: { last: thanks, closed: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{closeConversation}',
          say: w(
            'Press it when the customer needs nothing more. A closed chat can always be opened again.',
            'اضغطه عندما لا يحتاج العميل إلى شيء آخر. يمكن دائمًا فتح المحادثة المغلقة من جديد.',
          ),
          wait: w(
            'Open any conversation in the list. On a small screen the button is at the end of the customer’s details.',
            'افتح أي محادثة من القائمة. على الشاشة الصغيرة تجد الزر في نهاية تفاصيل العميل.',
          ),
        },
      ],
    },
  },
  comments: {
    pages: {
      list: {
        title: 'comments',
        blocks: [
          {
            choice: null,
            chosen: 'view',
            at: 'views',
            options: [
              { at: 'waiting', label: 'commentsToAnswer' },
              { at: 'mine', label: 'commentsMine' },
              { at: 'all', label: 'commentsAll' },
            ],
          },
          {
            at: 'list',
            rows: [
              {
                title: sara,
                note: w('How much is the oak lamp?', 'كم سعر مصباح البلوط؟'),
                end: { minutes: 130 },
                state: ['wait', 'sharedQueue'],
                at: 'sara',
              },
              {
                title: karim,
                note: w('Call me, here is my number', 'اتصلوا بي، هذا رقمي'),
                end: { minutes: 20 },
                state: ['wait', 'sharedQueue'],
                at: 'karim',
              },
            ],
          },
        ],
      },
      sara: {
        title: sara,
        blocks: [
          {
            message: w('How much is the oak lamp?', 'كم سعر مصباح البلوط؟'),
            from: 'customer',
            at: 'comment',
          },
          { button: 'commentTake', main: true, unless: 'mine', at: 'take' },
          {
            line: [
              { button: 'commentOpenPost', icon: 'link', at: 'post' },
              { button: 'commentDone', icon: 'check', at: 'done' },
            ],
            unless: 'mine',
          },
          { message: { from: 'sent' }, from: 'team', meta: 'commentStateSent', when: 'sent', at: 'sent' },
          {
            card: 'commentWrite',
            when: 'mine',
            unless: 'sent',
            at: 'answer',
            parts: [
              {
                choice: null,
                chosen: 'way',
                at: 'ways',
                options: [
                  { at: 'public', label: 'commentPublic' },
                  { at: 'private', label: 'commentPrivate' },
                ],
              },
              { text: 'commentPublicHint', quiet: true, unless: 'hidden' },
              {
                text: w('One message, until 12 January.', 'رسالة واحدة، حتى 12 يناير.'),
                quiet: true,
                when: 'hidden',
              },
              { field: 'commentWrite', fill: 'words', tall: true, at: 'box' },
              { button: 'suggestReply', icon: 'draft', at: 'draft' },
              { button: 'commentSendPublic', main: true, unless: 'hidden', at: 'open' },
              { button: 'commentSendPrivate', main: true, when: 'hidden', at: 'send' },
            ],
          },
        ],
      },
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          { heading: 'groupWaiting' },
          {
            at: 'chat',
            rows: [
              {
                title: sara,
                person: true,
                note: w('Thank you. Can I pay online?', 'شكرًا. هل يمكنني الدفع إلكترونيًا؟'),
                end: { minutes: 1 },
              },
            ],
          },
        ],
      },
      karim: {
        title: karim,
        blocks: [
          { message: w('Call me: 0000 000', 'اتصلوا بي: ‎0000 000'), from: 'customer' },
          { state: ['bad', 'commentPersonal'], icon: 'alert', unless: 'gone', at: 'warning' },
          { state: ['good', 'commentHidden'], icon: 'eye', when: 'gone', at: 'gone' },
          {
            line: [
              { button: 'commentHide', unless: 'gone', at: 'hide' },
              { button: 'commentUnhide', when: 'gone', at: 'show' },
              { button: 'commentDelete', icon: 'trash', danger: true, at: 'delete' },
            ],
            at: 'buttons',
          },
        ],
      },
    },
    start: { page: 'list', view: 'waiting' },
    scenes: [
      {
        say: w(
          'Here is what people write under your Facebook and Instagram posts and adverts. The longest wait is first.',
          'هنا ما يكتبه الناس تحت منشوراتك وإعلاناتك على فيسبوك وإنستغرام. الأطول انتظارًا أولًا.',
        ),
        look: 'list',
        press: 'sara',
        then: { page: 'sara' },
      },
      {
        say: w(
          'Press “{commentTake}” first. Then your colleagues know, and no automatic answer goes out.',
          'اضغط «{commentTake}» أولًا. عندها يعرف زملاؤك، ولا يخرج رد آلي.',
        ),
        look: 'take',
        press: 'take',
        then: { mine: true, way: 'public' },
      },
      {
        say: w(
          'Everybody reads a public answer. In private you have one message, and only for 7 days after the comment. With AI help, “{suggestReply}” writes a draft.',
          'يقرأ الجميع الرد العلني. أما على الخاص فلك رسالة واحدة، وخلال 7 أيام فقط من التعليق. ومع مساعدة الذكاء الاصطناعي يكتب «{suggestReply}» مسودة.',
        ),
        look: 'answer',
        press: 'private',
        then: { way: 'private', hidden: true },
      },
      {
        say: w(
          'When Sara replies to your private message, a chat opens in the inbox. From there you sell as usual.',
          'عندما ترد سارة على رسالتك الخاصة، تُفتح محادثة في الوارد. ومن هناك تبيع كالمعتاد.',
        ),
        look: 'chat',
        show: { page: 'inbox' },
      },
      {
        say: w(
          'A phone number is there for all to see. Hide it and answer in private. Deleting cannot be undone, so owners and managers do it.',
          'رقم الهاتف ظاهر للجميع. أخفِ التعليق وأجب على الخاص. الحذف لا رجعة فيه، لذلك يقوم به المالك أو المدير.',
        ),
        look: 'buttons',
        show: { page: 'karim' },
        press: 'hide',
        then: { gone: true },
      },
    ],
    practice: {
      start: { page: 'list', view: 'waiting' },
      tasks: [
        {
          ask: w('Open the comment that waits longest.', 'افتح التعليق الأطول انتظارًا.'),
          press: 'sara',
          hint: w('It is the first in the list.', 'هو الأول في القائمة.'),
          then: { page: 'sara' },
        },
        {
          ask: w('Make it yours, so that nobody else answers.', 'اجعله لديك حتى لا يجيب غيرك.'),
          press: 'take',
          hint: w('The button is under the comment.', 'الزر تحت التعليق.'),
          then: { mine: true, way: 'public' },
        },
        {
          ask: w(
            'Sara should get the price for herself. Change the way.',
            'يجب أن يصل السعر إلى سارة وحدها. غيّر الطريقة.',
          ),
          press: 'private',
          hint: w('There are two ways above the box.', 'توجد طريقتان فوق المربع.'),
          then: { way: 'private', hidden: true },
        },
        {
          ask: w('Write the price, 320, and send it.', 'اكتب السعر، 320، ثم أرسله.'),
          press: 'send',
          writes: w('Write your answer first.', 'اكتب ردك أولًا.'),
          into: 'words',
          hint: w('The send button is under the box.', 'زر الإرسال تحت المربع.'),
          then: (shown) => ({ sent: shown.words, words: undefined }),
        },
      ],
    },
    check: {
      ask: w(
        'Someone asks under a post where their order is. You need their phone number. How do you ask?',
        'يسأل شخص تحت منشور عن طلبه، وتحتاج إلى رقم هاتفه. كيف تطلبه؟',
      ),
      answers: [
        {
          text: w('In public, under the comment', 'علنًا تحت التعليق'),
          because: w(
            'Then the number is written where everybody can read it.',
            'عندها يُكتب الرقم حيث يقرؤه الجميع.',
          ),
        },
        {
          text: w('In private', 'على الخاص'),
          right: true,
          because: w(
            'Right. Put everything into that message, because there is only one until the person answers.',
            'صحيح. ضع كل شيء في تلك الرسالة، فهي واحدة فقط حتى يرد الشخص.',
          ),
        },
      ],
    },
    real: {
      href: '/comments',
      stops: [
        {
          at: '{commentsPlatform}',
          say: w(
            'Platform and place narrow the list. “{commentDone}” takes a comment off it, “{commentReopen}” puts it back.',
            'تقصر المنصة والمكان القائمة. يزيل «{commentDone}» التعليق منها ويعيده «{commentReopen}».',
          ),
          wait: w('The comments are still loading.', 'ما زالت التعليقات تُحمَّل.'),
        },
        {
          at: '{commentDone}',
          say: w(
            'Use it when no answer is needed. If an answer shows “{commentStateUnsure}”, look at the post, then press “{commentArrived}” or “{commentAgain}”.',
            'استخدمه عندما لا يلزم رد. إذا ظهر على الرد «{commentStateUnsure}» فانظر إلى المنشور، ثم اضغط «{commentArrived}» أو «{commentAgain}».',
          ),
          wait: w('Open a comment in the list.', 'افتح تعليقًا من القائمة.'),
        },
        {
          at: '{commentMore}',
          say: w(
            'Owners and managers delete a comment here, or erase what is kept about this person. Neither can be undone.',
            'هنا يحذف المالك أو المدير تعليقًا، أو يمحو ما يُحفظ عن هذا الشخص. ولا يمكن التراجع عن أي منهما.',
          ),
          wait: w(
            'Only owners and managers see this button on an open comment.',
            'لا يرى هذا الزر في التعليق المفتوح إلا المالك والمدير.',
          ),
        },
      ],
    },
  },
  'beside-agent': {
    pages: {
      chat: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { state: ['good', 'agentAnswers'], unless: 'mine', at: 'agent' },
          { state: ['plain', 'handledByYou'], icon: 'user', when: 'mine', at: 'you' },
          { message: lampAsked, from: 'customer' },
          {
            message: w('Yes, we have it in stock.', 'نعم، هو متوفر لدينا.'),
            from: 'agent',
            meta: 'aiReply',
            at: 'reply',
          },
          {
            message: w('Can I talk to a person?', 'هل يمكنني التحدث مع شخص؟'),
            from: 'customer',
            when: 'asked',
          },
          { button: 'take', main: true, unless: 'mine', at: 'take' },
          { text: 'agentStopped', quiet: true, when: 'mine', at: 'stopped' },
        ],
      },
      handed: {
        title: karim,
        nav: 'inbox',
        blocks: [
          {
            card: 'agentHandedOver',
            unless: 'back',
            at: 'handed',
            parts: [
              {
                rows: [
                  { title: 'agentWhyHere', note: 'whyPayment', icon: 'help' },
                  { title: 'agentNext', note: 'nextPayment', icon: 'arrow' },
                ],
              },
            ],
          },
          {
            card: 'notesTitle',
            at: 'notes',
            parts: [
              {
                rows: [
                  { title: 'notesIntent', note: w('Buy one desk', 'شراء مكتب واحد') },
                  { title: 'notesDetails', note: w('Lives on the third floor', 'يسكن في الطابق الثالث') },
                ],
              },
              { button: 'notesEdit', icon: 'edit', at: 'edit' },
            ],
          },
          {
            card: 'agentPart',
            at: 'part',
            parts: [
              { text: 'agentStopped', unless: 'back' },
              { state: ['good', 'agentAnswers'], when: 'back' },
              { button: 'agentRestart', unless: 'back', at: 'restart' },
            ],
          },
        ],
      },
    },
    start: { page: 'chat' },
    scenes: [
      {
        say: w(
          '“{agentAnswers}” means you can leave this customer to it. Each of its replies carries a mark for your team.',
          'تعني «{agentAnswers}» أنك تستطيع ترك هذا العميل له. وعلى كل رد منه علامة يراها فريقك.',
        ),
        look: 'agent',
      },
      {
        say: w(
          'To step in, take the conversation. The agent stops at once, so you never both answer.',
          'إذا أردت التدخل فاستلم المحادثة. يتوقف المساعد فورًا، فلا تجيبان معًا.',
        ),
        look: 'take',
        press: 'take',
        then: { mine: true },
      },
      {
        say: w(
          'When it may not go on, it calls your team. Read why it stopped and what to do next before you write.',
          'عندما لا يجوز له الاستمرار يستدعي فريقك. اقرأ سبب توقفه والخطوة التالية قبل أن تكتب.',
        ),
        look: 'handed',
        show: { page: 'handed' },
      },
      {
        say: w(
          'It notes what the customer said. Correct a wrong note: your words stay, and the agent does not write over them.',
          'يدوّن ما قاله العميل. صحّح الملاحظة الخاطئة: تبقى كلماتك ولا يكتب المساعد فوقها.',
        ),
        look: 'notes',
      },
      {
        say: w(
          'Finished? “{agentRestart}” gives the chat back to the agent and to the shared queue. It answers what is still open.',
          'هل انتهيت؟ يعيد «{agentRestart}» المحادثة إلى المساعد وإلى القائمة المشتركة. وهو يرد على ما لم يُجب عنه.',
        ),
        look: 'part',
        press: 'restart',
        then: { back: true },
      },
    ],
    practice: {
      start: { page: 'chat', asked: true },
      tasks: [
        {
          ask: w('Sara wants to talk to a person. Step in.', 'تريد سارة التحدث مع شخص. تدخّل.'),
          press: 'take',
          hint: w('The chat has to be yours first.', 'يجب أن تكون المحادثة لديك أولًا.'),
          then: { page: 'handed' },
        },
        {
          ask: w(
            'You have checked Karim’s payment and told him. Let the agent go on.',
            'تحققت من دفعة كريم وأخبرته. دع المساعد يتابع.',
          ),
          press: 'restart',
          hint: w('Look in the part about the agent.', 'انظر في قسم المساعد.'),
          then: { back: true },
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{groupChat}',
          say: w('The part about the agent is in here.', 'قسم المساعد موجود هنا.'),
          wait: openAny,
        },
        {
          at: '{agentPart}',
          say: w(
            'It says whether the agent answers this customer. The one who has the chat, an owner or a manager can start it again.',
            'يوضح هل يرد المساعد على هذا العميل. ويستطيع من يتولى المحادثة أو المالك أو المدير تشغيله مجددًا.',
          ),
          wait: w(
            'It is there in chats that the agent may answer. Open “{groupChat}”, or try another conversation.',
            'يظهر في المحادثات التي يجوز للمساعد الرد فيها. افتح «{groupChat}» أو جرّب محادثة أخرى.',
          ),
        },
      ],
    },
  },
  shortcuts: {
    pages: {
      inbox: {
        title: 'inbox',
        nav: 'inbox',
        blocks: [
          {
            line: [
              { button: w('J', 'J'), at: 'j' },
              { button: w('K', 'K'), at: 'k' },
              { button: w('R', 'R'), at: 'r' },
              { button: w('N', 'N'), at: 'n' },
              { button: w('T', 'T'), at: 't' },
              { button: w('F', 'F'), at: 'f' },
              { button: w('/', '/'), at: 'slash' },
              { button: w('?', '?'), at: 'help' },
            ],
            at: 'keys',
          },
          {
            at: 'list',
            unless: 'reply',
            rows: [
              {
                title: karim,
                person: true,
                state: ['good', w('Open', 'مفتوحة')],
                unless: 'second',
                at: 'karim',
              },
              { title: karim, person: true, when: 'second' },
              { title: sara, person: true, unless: 'second' },
              { title: sara, person: true, state: ['good', w('Open', 'مفتوحة')], when: 'second', at: 'sara' },
              { title: mona, person: true },
            ],
          },
          { message: lampAsked, from: 'customer', when: 'reply' },
          { message: { from: 'sent' }, from: 'team', meta: 'sentState', when: 'sent', at: 'sent' },
          { field: 'replyHint', fill: 'words', tall: true, when: 'reply', at: 'box' },
          { button: w('Ctrl + Enter', 'Ctrl + Enter'), when: 'reply', at: 'enter' },
        ],
      },
      keys: {
        title: 'keysTitle',
        nav: 'inbox',
        blocks: [
          { text: 'keysHelp', quiet: true },
          { toggle: 'keysOn', on: 'on', at: 'on' },
          {
            at: 'all',
            rows: [
              { title: 'keyNext', end: w('J', 'J') },
              { title: 'keyPrevious', end: w('K', 'K') },
              { title: 'keyReply', end: w('R', 'R') },
              { title: 'keyNote', end: w('N', 'N') },
              { title: 'keyTake', end: w('T', 'T') },
              { title: 'keyFollow', end: w('F', 'F') },
              { title: 'keySaved', end: w('/', '/') },
              { title: 'keySend', end: w('Ctrl Enter', 'Ctrl Enter') },
            ],
          },
        ],
      },
    },
    start: { page: 'inbox', on: true },
    scenes: [
      {
        say: w(
          'Press J to open the next customer in the list, and K to go back one.',
          'اضغط J لفتح العميل التالي في القائمة، وK للعودة إلى السابق.',
        ),
        look: 'list',
        press: 'j',
        then: { second: true },
      },
      {
        say: w(
          'R puts you into the reply box, N into a private note. T takes the chat, and F plans a follow-up.',
          'ينقلك R إلى مربع الرد وN إلى ملاحظة خاصة. ويستلم T المحادثة ويحدد F متابعة.',
        ),
        look: 'keys',
        press: 'r',
        then: { reply: true },
      },
      {
        say: w(
          'Hold Ctrl and press Enter to send. On a Mac it is ⌘ and Enter. Enter alone starts a new line.',
          'اضغط Ctrl مع Enter للإرسال. وعلى أجهزة ماك ⌘ مع Enter. أما Enter وحده فيبدأ سطرًا جديدًا.',
        ),
        look: 'box',
        show: { words: w('Yes, it is in stock.', 'نعم، هو متوفر.') },
        press: 'enter',
        then: { sent: w('Yes, it is in stock.', 'نعم، هو متوفر.'), words: undefined },
      },
      {
        say: w(
          'The / key opens your saved replies in an empty reply. Outside a field it goes to the search of the list.',
          'يفتح / ردودك المحفوظة داخل رد فارغ. وخارج الحقول ينقلك إلى البحث في القائمة.',
        ),
        look: 'slash',
        show: { sent: undefined },
      },
      {
        say: w(
          'Press ? to see all of them. The letters work while you are not typing. You can turn them off on this device.',
          'اضغط ? لترى كل الاختصارات. تعمل الحروف ما دمت لا تكتب. ويمكنك إيقافها على هذا الجهاز.',
        ),
        look: 'on',
        show: { page: 'keys' },
      },
    ],
    practice: {
      start: { page: 'inbox', on: true },
      tasks: [
        {
          ask: w(
            'Go to the next customer. Press the right key.',
            'انتقل إلى العميل التالي. اضغط المفتاح الصحيح.',
          ),
          press: 'j',
          hint: w('J goes on, K goes back.', 'J للتالي وK للسابق.'),
          then: { second: true },
        },
        {
          ask: w('Start a reply to Sara.', 'ابدأ ردًا على سارة.'),
          press: 'r',
          hint: w('Think of the word “reply”.', 'هو الحرف الأول من كلمة reply الإنجليزية.'),
          then: { reply: true },
        },
        {
          ask: w('Write an answer and send it with the keys.', 'اكتب ردًا وأرسله بالمفاتيح.'),
          press: 'enter',
          writes: w('Write the answer first.', 'اكتب الرد أولًا.'),
          into: 'words',
          hint: w('Two keys together send it.', 'مفتاحان معًا يرسلانه.'),
          then: (shown) => ({ sent: shown.words, words: undefined }),
        },
      ],
    },
    real: {
      href: '/inbox',
      stops: [
        {
          at: '{keysTitle}',
          say: w(
            'All the keys are listed here. The ? key opens the same list.',
            'كل المفاتيح مذكورة هنا. ويفتح المفتاح ? القائمة نفسها.',
          ),
          wait: w(
            'This button is there on a computer with a wide window.',
            'يظهر هذا الزر على الكمبيوتر في نافذة عريضة.',
          ),
        },
      ],
    },
  },
  'my-reviews': {
    pages: {
      review: {
        title: 'reviewMineTitle',
        nav: 'today',
        blocks: [
          { button: 'guideTitle', icon: 'check', at: 'guide' },
          {
            card: 'catPrice',
            at: 'finding',
            parts: [
              {
                rows: [
                  { title: 'findingSaid', note: w('The lamp costs 280.', 'سعر المصباح 280.'), icon: 'chat' },
                  { title: 'findingTrue', note: w('The lamp costs 320.', 'سعر المصباح 320.'), icon: 'check' },
                ],
                at: 'both',
              },
              {
                text: w('Lina: “The sale ended on Monday.”', 'لينا: «انتهى التخفيض يوم الاثنين.»'),
                quiet: true,
                at: 'reason',
              },
              {
                line: [
                  { button: 'reviewSeeMessage', icon: 'chat', at: 'see' },
                  { button: 'findingAnswer', icon: 'reply', unless: 'open', at: 'answer' },
                ],
                unless: 'sent',
              },
              { field: 'findingAnswerWords', fill: 'words', tall: true, when: 'open', at: 'box' },
              { button: 'reviewSendAnswer', main: true, when: 'open', at: 'send' },
              { message: { from: 'sent' }, from: 'note', when: 'sent', at: 'sent' },
            ],
          },
        ],
      },
      chat: {
        title: karim,
        nav: 'inbox',
        blocks: [
          { message: w('The lamp costs 280.', 'سعر المصباح 280.'), from: 'team', meta: { time: '11:20' } },
          {
            card: 'correctedTitle',
            at: 'corrected',
            parts: [{ text: 'correctedHelp' }, { button: 'correctedAnswer', at: 'back' }],
          },
          { field: 'replyHint', tall: true, at: 'reply' },
        ],
      },
    },
    start: { page: 'review' },
    scenes: [
      {
        say: w(
          'Some replies are checked. You see an error here only after a supervisor confirmed it.',
          'تُراجع بعض الردود. ولا يظهر الخطأ هنا إلا بعد أن يؤكده مشرف.',
        ),
        look: 'finding',
      },
      {
        say: w(
          'Compare what you wrote with what was true at that moment. The supervisor’s reason stands below.',
          'قارن ما كتبته بما كان صحيحًا وقتها. وسبب المشرف مكتوب تحته.',
        ),
        look: 'both',
      },
      {
        say: w(
          'Nobody has told the customer. Open the chat, and if the error matters to them, write to them now.',
          'لم يخبر أحد العميل. افتح المحادثة، وإذا كان الخطأ يهمه فاكتب له الآن.',
        ),
        look: 'see',
        press: 'see',
        then: { page: 'chat' },
      },
      {
        say: w(
          'Do you think the decision is wrong? Press “{findingAnswer}”. You have one answer for each decision.',
          'هل ترى أن القرار خاطئ؟ اضغط «{findingAnswer}». لك رد واحد على كل قرار.',
        ),
        look: 'answer',
        show: { page: 'review' },
        press: 'answer',
        then: { open: true },
      },
      {
        say: w(
          'Say what the supervisor may not know. They read it and decide again.',
          'اذكر ما قد لا يعرفه المشرف. سيقرؤه ويقرر من جديد.',
        ),
        look: 'box',
        show: { words: paidBefore },
        press: 'send',
        then: { open: false, words: undefined, sent: paidBefore },
      },
    ],
    practice: {
      start: { page: 'review' },
      tasks: [
        {
          ask: w(
            'Karim had the old price in writing. Tell the supervisor.',
            'كان لدى كريم السعر القديم مكتوبًا. أخبر المشرف.',
          ),
          press: 'answer',
          hint: w('Look under the reason.', 'انظر تحت السبب.'),
          then: { open: true },
        },
        {
          ask: w('Write why you disagree, and send it.', 'اكتب لماذا لا توافق ثم أرسل.'),
          press: 'send',
          writes: w('Write your reason first.', 'اكتب سببك أولًا.'),
          into: 'words',
          hint: w('The button is under your words.', 'الزر تحت كلماتك.'),
          then: (shown) => ({ open: false, sent: shown.words, words: undefined }),
        },
      ],
    },
    real: {
      href: '/review',
      stops: [
        {
          at: '{guideTitle}',
          say: w(
            'Read what a good reply is in your business, before a review tells you.',
            'اقرأ ما هو الرد الجيد في نشاطك قبل أن تخبرك به مراجعة.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
      ],
    },
  },
} satisfies Lessons;
