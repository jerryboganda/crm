import { w, type Lessons } from '../content.ts';

const start = { page: 'today' };

export const content = {
  visit: {
    pages: {
      today: {
        title: 'today',
        nav: 'today',
        blocks: [
          {
            card: null,
            at: 'banner',
            unless: 'ended',
            parts: [
              {
                state: [
                  'wait',
                  w('You are looking at Noor Home as support', 'أنت تطّلع على Noor Home بصفة الدعم'),
                ],
                icon: 'shield',
              },
              {
                text: w('Until 15:30. Everything here is read only.', 'حتى 15:30. كل شيء هنا للقراءة فقط.'),
                quiet: true,
              },
              { button: 'supportEnd', at: 'end' },
            ],
          },
          {
            state: ['good', w('Your visit is over', 'انتهت زيارتك')],
            icon: 'check',
            when: 'ended',
            at: 'over',
          },
          {
            card: 'alsoWaiting',
            unless: 'ended',
            parts: [
              {
                rows: [
                  {
                    title: w('Sara Adel', 'سارة عادل'),
                    person: true,
                    note: w('Is the lamp still there?', 'هل المصباح ما زال متوفرًا؟'),
                    at: 'chat',
                  },
                ],
              },
            ],
          },
        ],
      },
      chat: {
        title: w('Sara Adel', 'سارة عادل'),
        nav: 'inbox',
        blocks: [
          {
            message: w('Is the lamp still there?', 'هل المصباح ما زال متوفرًا؟'),
            from: 'customer',
            meta: { time: '10:12' },
          },
          {
            message: w('Yes, we have three left.', 'نعم، بقي لدينا ثلاثة.'),
            from: 'team',
            meta: { time: '10:14' },
          },
          {
            state: [
              'wait',
              w('You can read this chat, not answer it', 'يمكنك قراءة هذه المحادثة دون الرد عليها'),
            ],
            icon: 'lock',
            at: 'read-only',
          },
        ],
      },
      log: {
        title: 'supportAccess',
        nav: 'settings',
        blocks: [
          {
            card: 'supportOpened',
            at: 'log',
            parts: [
              {
                rows: [
                  { title: w('Today', 'اليوم'), end: { time: '10:30' }, icon: 'today' },
                  {
                    title: w('The chat with Sara Adel', 'محادثة سارة عادل'),
                    end: { time: '10:31' },
                    icon: 'chat',
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start,
    scenes: [
      {
        say: w(
          'The owner let you in for a while. This line says which business you see and when your access ends.',
          'سمح لك المالك بالدخول لفترة. يوضح هذا الشريط النشاط الذي تراه ووقت انتهاء الوصول.',
        ),
        look: 'banner',
      },
      {
        say: w('Open any chat or customer to find the problem.', 'افتح أي محادثة أو عميل للبحث عن المشكلة.'),
        look: 'chat',
        press: 'chat',
        then: { page: 'chat' },
      },
      {
        say: w(
          'You can read, not write. Buttons that change something are missing or do nothing for you.',
          'يمكنك القراءة دون الكتابة. الأزرار التي تغيّر شيئًا غير موجودة أو لا تعمل لك.',
        ),
        look: 'read-only',
      },
      {
        say: w(
          'The owner sees each thing you opened, with its time. This is their page, not yours.',
          'يرى المالك كل ما فتحته مع وقته. هذه صفحته هو، وليست صفحتك.',
        ),
        look: 'log',
        show: { page: 'log' },
      },
      {
        say: w(
          'Finished early? Press “{supportEnd}”. You leave the business at once.',
          'هل انتهيت مبكرًا؟ اضغط «{supportEnd}». تغادر النشاط فورًا.',
        ),
        look: 'end',
        show: { page: 'today' },
        press: 'end',
        then: { ended: true },
      },
    ],
    practice: {
      start,
      tasks: [
        {
          ask: w('Read the chat with Sara.', 'اقرأ محادثة سارة.'),
          press: 'chat',
          hint: w('Sara stands under those who are waiting.', 'سارة موجودة ضمن المنتظرين.'),
          then: { page: 'chat', read: true },
        },
      ],
    },
    real: {
      href: '/today',
      stops: [
        {
          at: '{supportEnd}',
          say: w('Press this when you have seen enough.', 'اضغط هنا عندما تنتهي من الاطلاع.'),
          wait: w('This line stands on top during a visit.', 'يظهر هذا الشريط في الأعلى أثناء الزيارة.'),
        },
      ],
    },
  },
} satisfies Lessons;
