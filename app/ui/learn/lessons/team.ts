import { w, type Block, type Lessons, type Row } from '../content.ts';

const sara = w('Sara Khaled', 'سارة خالد');
const karim = w('Karim Adel', 'كريم عادل');
const mona = w('Mona Samir', 'منى سمير');
const omar = w('Omar', 'عمر');
const lina = w('Lina', 'لينا');
const huda = w('Huda', 'هدى');
const save = w('It is the filled button at the bottom.', 'هو الزر الملوّن في الأسفل.');

const queued: Row[] = [
  { title: sara, person: true, unless: 's1' },
  { title: karim, person: true, unless: 's2' },
  { title: mona, person: true, unless: 's3' },
];
const travelling: Block = {
  board: [
    { title: 'sharedQueue', cards: queued },
    {
      title: omar,
      cards: [
        { title: sara, person: true, when: 's1' },
        { title: mona, person: true, when: 's3' },
      ],
    },
    { title: lina, cards: [{ title: karim, person: true, when: 's2' }] },
  ],
  at: 'board',
};
const switches: Block[] = [
  { toggle: 'autoAssign', on: 'auto', at: 'auto' },
  {
    choice: 'shareBy',
    chosen: 'by',
    at: 'by',
    when: 'auto',
    options: [
      { at: 'turn', label: 'shareTurn' },
      { at: 'room', label: 'shareCapacity' },
    ],
  },
];
const rules: Block = {
  card: 'shareRules',
  at: 'rules',
  parts: [
    { toggle: 'sharePassOn', on: 'pass', at: 'pass', note: 'sharePassOnHelp' },
    { toggle: 'awayReplyOn', on: 'away', at: 'away', note: 'awayReplyHelp' },
    { button: 'saveRouting', main: true, at: 'save' },
  ],
};

export const content = {
  invite: {
    pages: {
      team: {
        title: 'team',
        nav: 'settings',
        blocks: [
          {
            card: 'invitePerson',
            at: 'form',
            unless: 'made',
            parts: [
              { field: 'email', fill: 'mail', at: 'mail' },
              {
                choice: 'role',
                chosen: 'role',
                at: 'roles',
                options: [
                  { at: 'agent', label: 'agent' },
                  { at: 'manager', label: 'manager' },
                  { at: 'finance', label: 'finance' },
                ],
              },
              { text: 'roleAgentHelp', quiet: true, when: 'sells' },
              { button: 'invite', main: true, at: 'create' },
            ],
          },
          {
            card: 'linkToShare',
            at: 'link',
            when: 'made',
            unless: 'copied',
            parts: [
              { text: w('Huda’s own link', 'رابط خاص بهدى') },
              { button: 'devCopy', icon: 'copy', at: 'copy' },
              { text: 'invitationHelp', quiet: true },
            ],
          },
          {
            card: 'pendingInvitations',
            at: 'waiting',
            when: 'made',
            parts: [
              {
                rows: [
                  {
                    title: w('huda@example.com', 'huda@example.com'),
                    note: 'agent',
                    icon: 'mail',
                  },
                ],
              },
              { state: ['wait', 'inviteByHand'], icon: 'clock' },
              { button: 'inviteCancel', icon: 'trash', at: 'cancel' },
            ],
          },
          {
            card: 'teamHere',
            parts: [
              {
                rows: [
                  { title: w('You', 'أنت'), person: true, note: 'owner' },
                  { title: omar, person: true, note: 'agent' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'team' },
    scenes: [
      {
        say: w(
          'Never share one account. Invite each person, so every reply carries the right name.',
          'لا تشاركوا حسابًا واحدًا أبدًا. ادعُ كل شخص باسمه، فيظهر على كل رد اسم من كتبه.',
        ),
        look: 'form',
      },
      {
        say: w(
          'Write their email and choose a role. The line below says what that role may do.',
          'اكتب بريده الإلكتروني واختر دوره. يوضح السطر أسفله ما يسمح به هذا الدور.',
        ),
        look: 'roles',
        show: { mail: 'huda@example.com', role: 'agent', sells: true },
      },
      {
        say: w(
          'Press “{invite}”. You get a link that works for 48 hours, and only for this email address.',
          'اضغط «{invite}». يظهر لك رابط يعمل 48 ساعة، ولهذا البريد وحده.',
        ),
        look: 'form',
        press: 'create',
        then: { made: true },
      },
      {
        say: w(
          'Copy the link and send it to her yourself, if the app says so. Some services also send it by email.',
          'انسخ الرابط وأرسله إليها بنفسك إذا طلب التطبيق ذلك. بعض الخدمات ترسله أيضًا بالبريد.',
        ),
        look: 'link',
        press: 'copy',
        then: { copied: true },
      },
      {
        say: w(
          'Huda waits here until she presses “{accept}”. Cancel the invitation, and her link stops at once.',
          'تبقى هدى هنا حتى تضغط «{accept}». وإن ألغيت الدعوة توقف رابطها فورًا.',
        ),
        look: 'waiting',
      },
    ],
    practice: {
      start: { page: 'team' },
      tasks: [
        {
          ask: w(
            'Huda will answer customers. Give her the role for that.',
            'سترد هدى على العملاء. اختر لها الدور المناسب.',
          ),
          press: 'agent',
          hint: w('It is the first of the three roles.', 'هو أول الأدوار الثلاثة.'),
          then: { role: 'agent', sells: true },
        },
        {
          ask: w(
            'Write an email address for her, then make the invitation.',
            'اكتب لها بريدًا إلكترونيًا، ثم أنشئ الدعوة.',
          ),
          press: 'create',
          into: 'mail',
          writes: w(
            'The email address is still empty. Any made-up one will do.',
            'البريد ما زال فارغًا. يكفي أي بريد من خيالك.',
          ),
          hint: w('It is the filled button under the roles.', 'هو الزر الملوّن أسفل الأدوار.'),
          then: { made: true },
        },
        {
          ask: w('Copy her link, so you can send it.', 'انسخ رابطها حتى ترسله إليها.'),
          press: 'copy',
          hint: w('The button stands in the card with the link.', 'الزر داخل البطاقة التي فيها الرابط.'),
          then: { copied: true },
        },
        {
          ask: w('Huda takes another job. Cancel the invitation.', 'وجدت هدى عملًا آخر. ألغِ الدعوة.'),
          press: 'cancel',
          hint: w('Look in the list of people who wait to join.', 'ابحث في قائمة من ينتظرون الانضمام.'),
          then: { made: false },
        },
      ],
    },
    real: {
      href: '/settings/team',
      stops: [
        {
          at: '{invitePerson}',
          say: w(
            'Write the email here. An admin starts as another role: you raise them after they join.',
            'اكتب البريد هنا. نائب المالك يبدأ بدور آخر، ثم ترفع دوره بعد انضمامه.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{invite}',
          say: w(
            'This makes a real invitation. Each person takes one seat of your plan.',
            'ينشئ هذا دعوة حقيقية. ويشغل كل شخص مقعدًا واحدًا من خطتك.',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
        {
          at: '{teamHere}',
          say: w(
            'Everybody who can sign in to your business stands here.',
            'هنا كل من يستطيع الدخول إلى نشاطك.',
          ),
          wait: w('The list is still loading.', 'ما زالت القائمة تُحمَّل.'),
        },
      ],
    },
  },

  rights: {
    pages: {
      person: {
        title: 'team',
        nav: 'settings',
        blocks: [
          {
            card: omar,
            at: 'person',
            parts: [
              {
                choice: 'role',
                chosen: 'role',
                at: 'roles',
                options: [
                  { at: 'admin', label: 'admin' },
                  { at: 'manager', label: 'manager' },
                  { at: 'agent', label: 'agent' },
                  { at: 'finance', label: 'finance' },
                ],
              },
              { text: 'roleAdminHelp', quiet: true, when: 'admin' },
              { text: 'roleManagerHelp', quiet: true, when: 'manager' },
              { text: 'roleAgentHelp', quiet: true, when: 'agent' },
              { text: 'roleFinanceHelp', quiet: true, when: 'finance' },
              {
                choice: 'managerAccess',
                chosen: 'sees',
                at: 'sees',
                when: 'manager',
                options: [
                  { at: 'whole', label: 'wholeWorkspace' },
                  { at: 'own', label: 'ownTeams' },
                ],
              },
            ],
          },
          {
            card: 'staffMayAlso',
            at: 'also',
            unless: 'admin',
            parts: [
              { toggle: 'mayVerify', on: 'verify', note: 'mayVerifyHelp', at: 'verify' },
              { toggle: 'mayTarget', on: 'target', note: 'mayTargetHelp', at: 'target' },
              { toggle: 'mayExport', on: 'export', note: 'mayExportHelp', at: 'export' },
            ],
          },
          { button: 'saveFlow', main: true, at: 'save' },
          { state: ['good', 'saved'], icon: 'check', when: 'saved' },
        ],
      },
    },
    start: { page: 'person', role: 'admin', admin: true },
    scenes: [
      {
        say: w(
          'The owner and an admin may do everything. Only the owner can close the business or hand it over.',
          'يستطيع المالك ونائبه فعل كل شيء. لكن المالك وحده يغلق النشاط أو ينقل ملكيته.',
        ),
        look: 'roles',
      },
      {
        say: w(
          'An agent answers and sells. They see their own chats and those nobody has taken, and start with no extra rights.',
          'الموظف يرد ويبيع. يرى محادثاته وما لم يأخذه أحد، ويبدأ دون صلاحيات إضافية.',
        ),
        look: 'roles',
        press: 'agent',
        then: { role: 'agent', admin: false, agent: true },
      },
      {
        say: w(
          'A manager leads the work. They see customers, staff and reports, and can take over a chat.',
          'المشرف يقود العمل. يرى العملاء والموظفين والتقارير، ويستطيع تولي محادثة.',
        ),
        look: 'roles',
        press: 'manager',
        then: { role: 'manager', agent: false, manager: true, sees: 'whole', verify: true, export: true },
      },
      {
        say: w(
          'Limit a manager to their own teams, and they see those teams and the shared queue. Stock counts and ad spend stay hidden.',
          'إذا قصرت المشرف على فرقه، رأى تلك الفرق والقائمة المشتركة. ولا يرى جرد المخزون ولا تكلفة الإعلانات.',
        ),
        look: 'sees',
        press: 'own',
        then: { sees: 'own' },
      },
      {
        say: w(
          'A finance viewer sees sales and money without customer names, and answers nobody. Three extra rights are yours to give, person by person.',
          'صاحب العرض المالي يرى المبيعات والمبالغ دون أسماء العملاء، ولا يرد على أحد. وهناك ثلاث صلاحيات إضافية تمنحها أنت لكل شخص على حدة.',
        ),
        look: 'also',
        show: { role: 'finance', manager: false, finance: true, verify: true, export: true },
      },
    ],
    practice: {
      start: { page: 'person', role: 'agent', agent: true },
      tasks: [
        {
          ask: w(
            'Omar will lead the showroom. Give him the role for that.',
            'سيقود عمر صالة العرض. اختر له الدور المناسب.',
          ),
          press: 'manager',
          hint: w(
            'The role that leads the work stands in the row of roles.',
            'الدور الذي يقود العمل موجود في صف الأدوار.',
          ),
          then: { role: 'manager', agent: false, manager: true, sees: 'whole', verify: true, export: true },
        },
        {
          ask: w(
            'He shall see only his showroom, not the whole business.',
            'يجب أن يرى صالته فقط، لا النشاط كله.',
          ),
          press: 'own',
          hint: w('Look under “{managerAccess}”.', 'انظر أسفل «{managerAccess}».'),
          then: { sees: 'own' },
        },
        {
          ask: w('Let him set sales targets for his people.', 'اسمح له بتحديد أهداف البيع لموظفيه.'),
          press: 'target',
          hint: w('The switch stands under “{staffMayAlso}”.', 'المفتاح موجود أسفل «{staffMayAlso}».'),
          then: { target: true },
        },
        {
          ask: w('Save, so that the new rights count.', 'احفظ حتى تسري الصلاحيات الجديدة.'),
          press: 'save',
          hint: save,
          then: { saved: true },
        },
      ],
    },
    real: {
      href: '/settings/team',
      stops: [
        {
          at: '{change}',
          say: w(
            'This opens the role and rights of one person. You cannot change your own, or the owner’s.',
            'يفتح هذا دور الشخص وصلاحياته. لا يمكنك تعديل دورك أنت ولا دور المالك.',
          ),
          wait: w(
            'This button needs a colleague. Invite somebody first.',
            'يحتاج هذا الزر إلى زميل. ادعُ شخصًا أولًا.',
          ),
        },
        {
          at: '{staffMayAlso}',
          say: w(
            'Tick what this person may also do. A new role resets this: managers and finance viewers start with payments and downloads, agents with nothing.',
            'حدد ما يُسمح به لهذا الشخص أيضًا. تغيير الدور يعيد ضبطها: يبدأ المشرف وصاحب العرض المالي بالدفعات والتنزيل، ويبدأ الموظف دون شيء.',
          ),
          wait: w('Press “{change}” beside a name first.', 'اضغط «{change}» بجانب اسم أولًا.'),
        },
      ],
    },
  },

  'staff-access': {
    pages: {
      team: {
        title: 'team',
        nav: 'settings',
        blocks: [
          {
            card: 'teamHere',
            parts: [
              { rows: [{ title: huda, person: true, note: 'agent', at: 'huda' }] },
              { button: 'change', icon: 'edit', at: 'change', unless: 'open' },
              {
                card: 'cannotSignIn',
                at: 'help',
                when: 'open',
                parts: [
                  {
                    line: [
                      { button: 'passwordLink', icon: 'key', at: 'pass' },
                      { button: 'authenticatorReset', icon: 'shield', at: 'auth' },
                    ],
                  },
                  {
                    text: w('Huda’s link is ready to send', 'رابط هدى جاهز للإرسال'),
                    when: 'link',
                    at: 'link',
                  },
                  { text: 'passwordLinkHint', quiet: true, when: 'link' },
                ],
              },
              { rows: [{ title: omar, person: true, note: 'agent', at: 'omar', unless: 'gone' }] },
              { button: 'revoke', icon: 'trash', at: 'bin', unless: 'gone' },
            ],
          },
          {
            ask: 'passwordLink',
            at: 'sure',
            when: 'asking',
            parts: [
              { text: 'passwordLinkConfirm' },
              {
                line: [
                  { button: 'passwordLink', main: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
          {
            ask: omar,
            at: 'leaving',
            when: 'removing',
            parts: [
              { text: 'revokeConfirm' },
              {
                line: [
                  { button: 'revoke', danger: true, at: 'remove' },
                  { button: 'cancel', at: 'stay' },
                ],
              },
            ],
          },
        ],
      },
      after: {
        title: w('Where Omar’s work goes', 'إلى أين يذهب عمل عمر'),
        nav: 'inbox',
        blocks: [
          {
            board: [
              {
                title: 'sharedQueue',
                cards: [{ title: sara, person: true, note: w('Waits for an answer', 'تنتظر ردًا') }],
              },
              {
                title: w('You', 'أنت'),
                cards: [{ title: karim, person: true, note: w('Was answered', 'تلقى ردًا') }],
              },
              {
                title: 'tasks',
                cards: [
                  {
                    title: w('Call Mona', 'الاتصال بمنى'),
                    icon: 'tasks',
                    note: w('Free for anyone', 'متاحة للجميع'),
                  },
                ],
              },
            ],
            at: 'board',
          },
        ],
      },
    },
    start: { page: 'team' },
    scenes: [
      {
        say: w(
          'Huda cannot sign in. Press “{change}” beside her name to find the two ways to help.',
          'لا تستطيع هدى تسجيل الدخول. اضغط «{change}» بجانب اسمها لتجد طريقتين لمساعدتها.',
        ),
        look: 'huda',
        press: 'change',
        then: { open: true },
      },
      {
        say: w(
          'Speak to her first, because anyone with this link can choose her password. It works once, within 24 hours.',
          'تحدث معها أولًا، لأن من يحمل هذا الرابط يستطيع اختيار كلمة مرورها. يعمل مرة واحدة خلال 24 ساعة.',
        ),
        look: 'help',
        press: 'pass',
        then: { link: true },
      },
      {
        say: w(
          'Is her phone lost? Reset the authenticator. She is signed out everywhere, and then her password alone opens the account.',
          'هل ضاع هاتفها؟ أعد ضبط المصادقة. تنتهي جلساتها كلها، ثم تكفي كلمة المرور وحدها لفتح الحساب.',
        ),
        look: 'auth',
      },
      {
        say: w(
          'When somebody leaves, press the bin beside the name. They are signed out on every device at once.',
          'عندما يترك أحد العمل، اضغط سلة الحذف بجانب اسمه. يُسجَّل خروجه من كل أجهزته فورًا.',
        ),
        look: 'omar',
        press: 'bin',
        then: { removing: true },
      },
      {
        say: w(
          'Customers who wait go to the shared queue. His other chats come to you, and his tasks are free for anyone.',
          'يعود العملاء المنتظرون إلى القائمة المشتركة. وتنتقل إليك بقية محادثاته، وتصبح مهامه متاحة للجميع.',
        ),
        look: 'board',
        show: { page: 'after', removing: false },
      },
    ],
    practice: {
      start: { page: 'team' },
      tasks: [
        {
          ask: w(
            'Huda forgot her password. Open what you can do for her.',
            'نسيت هدى كلمة المرور. افتح ما يمكنك فعله لها.',
          ),
          press: 'change',
          hint: w('The button stands under her name.', 'الزر أسفل اسمها.'),
          then: { open: true },
        },
        {
          ask: w('You spoke to her. Make a new password link.', 'تحدثت معها. أنشئ لها رابط كلمة مرور جديدة.'),
          press: 'pass',
          hint: w('It is the button with the key.', 'هو الزر الذي عليه مفتاح.'),
          then: { asking: true },
        },
        {
          ask: w('Read the question, then agree.', 'اقرأ السؤال ثم وافق.'),
          press: 'yes',
          hint: w('The filled button agrees.', 'الزر الملوّن يعني الموافقة.'),
          then: { asking: false, link: true },
        },
        {
          ask: w('Omar has left. Take his access away.', 'ترك عمر العمل. أزل صلاحية دخوله.'),
          press: 'bin',
          hint: w('The bin stands under Omar.', 'سلة الحذف أسفل اسم عمر.'),
          then: { removing: true },
        },
        {
          ask: w('Confirm it.', 'أكّد ذلك.'),
          press: 'remove',
          hint: w('The question names what will happen. Agree to it.', 'يوضح السؤال ما سيحدث. وافق عليه.'),
          then: { removing: false, gone: true },
        },
      ],
    },
    check: {
      ask: w(
        'Omar leaves. A customer still waits for his answer, and he has two open tasks. What happens when you remove him?',
        'ترك عمر العمل. ما زال عميل ينتظر رده، ولديه مهمتان مفتوحتان. ماذا يحدث عندما تزيل صلاحيته؟',
      ),
      answers: [
        {
          text: w(
            'The customer goes to the shared queue, and anyone can take the tasks',
            'يعود العميل إلى القائمة المشتركة، ويستطيع أي شخص أخذ المهمتين',
          ),
          right: true,
          because: w(
            'Look at the queue afterwards, so the customer gets an answer soon.',
            'راجع القائمة بعدها حتى يتلقى العميل ردًا قريبًا.',
          ),
        },
        {
          text: w('His chats and tasks are deleted', 'تُحذف محادثاته ومهامه'),
          because: w(
            'Nothing is deleted. What he wrote stays, with his name.',
            'لا يُحذف شيء. يبقى ما كتبه ومعه اسمه.',
          ),
        },
        {
          text: w('You have to hand over each one first', 'عليك أن تنقلها واحدة واحدة أولًا'),
          because: w('The app moves them the moment he is removed.', 'ينقلها التطبيق لحظة إزالة صلاحيته.'),
        },
      ],
    },
    real: {
      href: '/settings/team',
      stops: [
        {
          at: '{change}',
          say: w(
            '“{cannotSignIn}” is inside. If your service sends email, people ask for a new password on the sign-in page.',
            'تجد «{cannotSignIn}» في الداخل. إذا كانت خدمتك ترسل البريد، يطلب الشخص كلمة مرور جديدة من صفحة الدخول.',
          ),
          wait: w(
            'This button needs a colleague. Invite somebody first.',
            'يحتاج هذا الزر إلى زميل. ادعُ شخصًا أولًا.',
          ),
        },
        {
          at: '{teamHere}',
          say: w(
            'The bin beside a colleague ends their access for real, after one question. Do not press it to try it out.',
            'السلة بجانب الزميل تزيل صلاحيته فعلًا بعد سؤال واحد. لا تضغطها على سبيل التجربة.',
          ),
          wait: w('The list is still loading.', 'ما زالت القائمة تُحمَّل.'),
        },
      ],
    },
  },

  admins: {
    pages: {
      team: {
        title: 'team',
        nav: 'settings',
        blocks: [
          {
            card: 'teamHere',
            at: 'people',
            parts: [
              {
                rows: [
                  { title: w('You', 'أنت'), person: true, note: 'owner', unless: 'handed' },
                  { title: w('You', 'أنت'), person: true, note: 'admin', when: 'handed' },
                  { title: lina, person: true, note: 'manager', unless: 'raised' },
                  { title: lina, person: true, note: 'admin', when: 'raised', unless: 'handed' },
                  { title: lina, person: true, note: 'owner', when: 'handed' },
                ],
              },
              {
                choice: 'role',
                chosen: 'role',
                at: 'roles',
                unless: 'raised',
                options: [
                  { at: 'admin', label: 'admin' },
                  { at: 'manager', label: 'manager' },
                  { at: 'agent', label: 'agent' },
                ],
              },
              { text: 'roleAdminHelp', quiet: true, when: 'chosen', unless: 'raised' },
              { button: 'saveFlow', main: true, at: 'save', unless: 'raised' },
            ],
          },
          {
            card: 'handBusiness',
            at: 'hand',
            when: 'raised',
            unless: 'handed',
            parts: [
              { text: 'handBusinessHelp', quiet: true },
              {
                choice: 'newOwner',
                chosen: 'heir',
                options: [
                  { at: 'lina', label: lina },
                  { at: 'omar', label: omar },
                ],
              },
              {
                field: w('Type the name of the business', 'اكتب اسم النشاط'),
                fill: 'typed',
                at: 'typed',
              },
              { button: 'handBusiness', danger: true, at: 'go' },
            ],
          },
        ],
      },
    },
    start: { page: 'team', role: 'manager' },
    scenes: [
      {
        say: w(
          'An admin does everything the owner does, except closing the business and handing it over.',
          'يفعل نائب المالك كل ما يفعله المالك، ما عدا إغلاق النشاط ونقل ملكيته.',
        ),
        look: 'roles',
        press: 'admin',
        then: { role: 'admin', chosen: true },
      },
      {
        say: w(
          'Save, and Lina is an admin at once. You can change her role back whenever you want.',
          'احفظ، فتصبح لينا نائبة للمالك فورًا. ويمكنك إعادة دورها السابق متى أردت.',
        ),
        look: 'people',
        press: 'save',
        then: { raised: true },
      },
      {
        say: w(
          'Handing over is another thing. It stands last on this page, and only the owner finds it there.',
          'أما نقل الملكية فأمر آخر. تجده في آخر هذه الصفحة، ولا يظهر إلا للمالك.',
        ),
        look: 'hand',
      },
      {
        say: w(
          'The owner chooses a person and types the name of the business. That is there to stop a wrong press.',
          'يختار المالك شخصًا ويكتب اسم النشاط. هذا يمنع الضغط بالخطأ.',
        ),
        show: { heir: 'lina', typed: w('Noor Home', 'نور هوم') },
        look: 'typed',
        press: 'go',
        then: { handed: true },
      },
      {
        say: w(
          'Now Lina is the owner and you are an admin. You cannot take it back. Only Lina can return it.',
          'أصبحت لينا المالكة وأنت نائبها. لا يمكنك التراجع، ولينا وحدها تستطيع إعادة الملكية إليك.',
        ),
        look: 'people',
      },
    ],
    practice: {
      start: { page: 'team', role: 'manager' },
      tasks: [
        {
          ask: w(
            'Lina shall help you run everything. Choose the role for that.',
            'ستساعدك لينا في إدارة كل شيء. اختر الدور المناسب.',
          ),
          press: 'admin',
          hint: w('She stays below the owner. It is the first role.', 'تبقى بعد المالك مباشرة. هو أول دور.'),
          then: { role: 'admin', chosen: true },
        },
        {
          ask: w('Save her new role.', 'احفظ دورها الجديد.'),
          press: 'save',
          hint: w('It is the filled button under the roles.', 'هو الزر الملوّن أسفل الأدوار.'),
          then: { raised: true },
        },
        {
          ask: w(
            'Months later you hand the business over to Lina. Choose her.',
            'بعد أشهر تنقل ملكية النشاط إلى لينا. اخترها.',
          ),
          press: 'lina',
          hint: w('Look under “{newOwner}”.', 'انظر أسفل «{newOwner}».'),
          then: { heir: 'lina' },
        },
        {
          ask: w('Type Noor Home, then hand it over.', 'اكتب نور هوم ثم انقل الملكية.'),
          press: 'go',
          into: 'typed',
          writes: w('Type the name of the business in the box first.', 'اكتب اسم النشاط في المربع أولًا.'),
          hint: w('The button stands under the box with the name.', 'الزر أسفل مربع الاسم.'),
          then: { handed: true },
        },
      ],
    },
    check: {
      ask: w(
        'You handed the business to Lina, and you regret it. What can you do?',
        'نقلت ملكية النشاط إلى لينا ثم ندمت. ماذا يمكنك أن تفعل؟',
      ),
      answers: [
        {
          text: w('Ask Lina to hand it back', 'أطلب من لينا إعادتها'),
          right: true,
          because: w(
            'She is the owner now, so only she can do it.',
            'هي المالكة الآن، ولا يستطيع ذلك غيرها.',
          ),
        },
        {
          text: w('Hand it over to myself', 'أنقل الملكية إلى نفسي'),
          because: w(
            'An admin does not find that button on the page any more.',
            'لا يجد نائب المالك هذا الزر في الصفحة بعد ذلك.',
          ),
        },
        {
          text: w('Remove Lina from the team', 'أزيل لينا من الفريق'),
          because: w('Nobody can remove the owner.', 'لا يستطيع أحد إزالة المالك.'),
        },
      ],
    },
    real: {
      href: '/settings/team',
      stops: [
        {
          at: '{change}',
          say: w(
            'Choose “{admin}” inside, then save. Give it only to somebody you trust with everything.',
            'اختر «{admin}» في الداخل ثم احفظ. لا تمنحه إلا لمن تأتمنه على كل شيء.',
          ),
          wait: w(
            'This button needs a colleague. Invite somebody first.',
            'يحتاج هذا الزر إلى زميل. ادعُ شخصًا أولًا.',
          ),
        },
        {
          at: '{handBusiness}',
          say: w(
            'Read it, and close it again. A real handover cannot be taken back by you.',
            'اقرأ ما فيه ثم أغلقه. لا يمكنك التراجع عن نقل الملكية الحقيقي.',
          ),
          wait: w(
            'Only the owner sees this, and only with a colleague in the team.',
            'لا يراه إلا المالك، وبشرط وجود زميل في الفريق.',
          ),
        },
      ],
    },
  },

  teams: {
    pages: {
      teams: {
        title: 'teams',
        nav: 'settings',
        blocks: [
          { button: 'addTeam', icon: 'plus', main: true, at: 'add', unless: 'adding' },
          {
            card: 'addTeam',
            at: 'form',
            when: 'adding',
            parts: [
              { field: 'teamName', fill: 'name', at: 'name' },
              { text: 'teamMembers', quiet: true },
              { toggle: omar, on: 'omar', at: 'omar' },
              { toggle: huda, on: 'huda', at: 'huda' },
              { button: 'saveTeam', main: true, at: 'save' },
            ],
          },
          {
            card: null,
            at: 'list',
            parts: [
              {
                rows: [
                  {
                    title: w('Sales', 'المبيعات'),
                    note: w('Omar, Lina', 'عمر ولينا'),
                    icon: 'users',
                    unless: 'archived',
                  },
                  {
                    title: { from: 'name' },
                    note: w('Omar, Huda', 'عمر وهدى'),
                    icon: 'users',
                    when: 'saved',
                    at: 'new',
                  },
                ],
              },
              { button: 'archiveTeam', icon: 'archive', at: 'archive', unless: 'archived' },
            ],
          },
          {
            card: 'archivedTeams',
            at: 'old',
            when: 'archived',
            parts: [
              { rows: [{ title: w('Sales', 'المبيعات'), icon: 'archive' }] },
              { button: 'restoreTeam', icon: 'undo', at: 'restore' },
            ],
          },
          {
            card: 'managersSee',
            at: 'managers',
            parts: [
              {
                choice: lina,
                chosen: 'sees',
                options: [
                  { at: 'whole', label: 'wholeWorkspace' },
                  { at: 'own', label: 'ownTeams' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'teams', sees: 'whole' },
    scenes: [
      {
        say: w(
          'A team is a group of people, such as a showroom. A chat can belong to a team as well as to a person.',
          'الفريق مجموعة أشخاص، مثل صالة العرض. ويمكن أن تتبع المحادثة فريقًا إلى جانب شخص بعينه.',
        ),
        look: 'add',
        press: 'add',
        then: { adding: true },
      },
      {
        say: w(
          'Name it and tick its people. One person may be in several teams. Finance viewers are in none.',
          'سمِّ الفريق وحدد أعضاءه. يمكن للشخص أن يكون في أكثر من فريق. أما أصحاب العرض المالي فليسوا في أي فريق.',
        ),
        look: 'form',
        show: { name: w('Showroom', 'صالة العرض'), omar: true, huda: true },
        press: 'save',
        then: { adding: false, saved: true },
      },
      {
        say: w(
          'Then say what a manager sees. “{ownTeams}” shows their teams and the shared queue. It counts at once.',
          'ثم حدد ما يراه المشرف. مع «{ownTeams}» يرى فرقه والقائمة المشتركة. ويسري ذلك فورًا.',
        ),
        look: 'managers',
        press: 'own',
        then: { sees: 'own' },
      },
      {
        say: w(
          'A team you no longer need goes to the archive. Its people and chats stay, and count as having no team.',
          'الفريق الذي لم تعد تحتاج إليه يذهب إلى الأرشيف. يبقى أعضاؤه ومحادثاته، لكن تُحسب دون فريق.',
        ),
        look: 'list',
        press: 'archive',
        then: { archived: true },
      },
      {
        say: w(
          '“{restoreTeam}” gives it back its people and chats. A manager who saw only this team waits until then.',
          'زر «{restoreTeam}» يعيد إليه أعضاءه ومحادثاته. وحتى ذلك الحين لا يراها المشرف الذي كان يرى هذا الفريق وحده.',
        ),
        look: 'old',
      },
    ],
    practice: {
      start: { page: 'teams', sees: 'whole' },
      tasks: [
        {
          ask: w('Noor Home opens a workshop. Start a new team.', 'افتتحت نور هوم ورشة. ابدأ فريقًا جديدًا.'),
          press: 'add',
          hint: w('The button stands at the top.', 'الزر في أعلى الصفحة.'),
          then: { adding: true },
        },
        {
          ask: w('Omar works there. Tick him.', 'يعمل عمر هناك. حدده.'),
          press: 'omar',
          hint: w('His switch stands under the name of the team.', 'مفتاحه أسفل اسم الفريق.'),
          then: { omar: true },
        },
        {
          ask: w('Huda too.', 'وهدى أيضًا.'),
          press: 'huda',
          hint: w('Her switch stands under Omar’s.', 'مفتاحها أسفل مفتاح عمر.'),
          then: { huda: true },
        },
        {
          ask: w('Write a name for the team, then save it.', 'اكتب اسمًا للفريق ثم احفظه.'),
          press: 'save',
          into: 'name',
          writes: w('The team still needs a name.', 'ما زال الفريق يحتاج إلى اسم.'),
          hint: w('It is the filled button under the people.', 'هو الزر الملوّن أسفل الأشخاص.'),
          then: { adding: false, saved: true },
        },
        {
          ask: w(
            'Lina leads one team. Let her see only her own.',
            'تقود لينا فريقًا واحدًا. اجعلها ترى فريقها فقط.',
          ),
          press: 'own',
          hint: w('Look for her name in the last card.', 'ابحث عن اسمها في آخر بطاقة.'),
          then: { sees: 'own' },
        },
      ],
    },
    real: {
      href: '/settings/teams',
      stops: [
        {
          at: '{addTeam}',
          say: w('Start here. Every team needs a name of its own.', 'ابدأ من هنا. لكل فريق اسم خاص به.'),
          wait: w('The teams are still loading.', 'ما زالت الفرق تُحمَّل.'),
        },
        {
          at: '{managersSee}',
          say: w(
            'Each manager has a line here. A change counts at once, without saving.',
            'لكل مشرف سطر هنا. يسري التغيير فورًا دون حفظ.',
          ),
          wait: w(
            'This part is here once somebody has the role “{manager}”.',
            'يظهر هذا الجزء عندما يكون لأحدهم دور «{manager}».',
          ),
        },
      ],
    },
  },

  sharing: {
    pages: {
      flow: { title: 'routingSettings', nav: 'settings', blocks: [...switches, travelling, rules] },
      people: {
        title: 'routingSettings',
        nav: 'settings',
        blocks: [
          {
            card: 'shareNext',
            at: 'next',
            parts: [
              {
                rows: [
                  { title: lina, person: true, unless: 'busy' },
                  { title: omar, person: true, when: 'busy' },
                ],
              },
            ],
          },
          {
            card: 'sharePeople',
            at: 'people',
            parts: [
              {
                rows: [
                  { title: lina, person: true, note: 'arabic', state: ['good', 'shareFree'], unless: 'busy' },
                  {
                    title: lina,
                    person: true,
                    note: 'arabic',
                    state: ['wait', 'shareSkipBusy'],
                    when: 'busy',
                  },
                ],
              },
              { button: 'shareSetBusy', at: 'busy', unless: 'busy' },
              { button: 'shareSetBack', at: 'back', when: 'busy' },
              {
                rows: [
                  { title: omar, person: true, note: 'english', state: ['good', 'shareFree'] },
                  { title: huda, person: true, state: ['plain', 'shareSkipGone'] },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'flow', by: 'turn' },
    scenes: [
      {
        say: w(
          'Without sharing, new chats wait in the shared queue until somebody takes them. The owner or an admin switches it on.',
          'دون توزيع، تنتظر المحادثات الجديدة في القائمة المشتركة حتى يأخذها أحد. ويشغّله المالك أو نائبه.',
        ),
        look: 'auto',
        press: 'auto',
        then: { auto: true, s1: true },
      },
      {
        say: w(
          'Now each new chat goes to somebody who is here. In turn means: whoever got one longest ago is next.',
          'الآن تذهب كل محادثة جديدة إلى شخص موجود. ومعنى «بالدور» أن التالي هو من مضى أطول وقت على آخر محادثة وصلته.',
        ),
        look: 'board',
        show: { s2: true },
      },
      {
        say: w(
          'The other way looks at room: a person’s limit, less the chats they have open. The one with the most room is next.',
          'الطريقة الأخرى تنظر إلى السعة: حد الشخص ناقص محادثاته المفتوحة. والتالي هو صاحب أكبر سعة.',
        ),
        look: 'by',
        press: 'room',
        then: { by: 'room', s3: true },
      },
      {
        say: w(
          'Somebody who is busy, on a break or out of the app is passed over. Their waiting customers can move on after some minutes.',
          'يُتخطى المشغول، ومن في استراحة، ومن هو خارج التطبيق. ويمكن أن ينتقل عملاؤه المنتظرون إلى غيره بعد دقائق.',
        ),
        look: 'people',
        show: { page: 'people' },
        press: 'busy',
        then: { busy: true },
      },
      {
        say: w(
          'After hours, the app can answer once by itself. That never counts as a reply from your team.',
          'خارج ساعات العمل يستطيع التطبيق أن يرد مرة واحدة تلقائيًا. ولا يُحسب ذلك ردًا من فريقك.',
        ),
        look: 'away',
        show: { page: 'flow' },
        press: 'away',
        then: { away: true },
      },
    ],
    practice: {
      start: { page: 'flow', by: 'turn' },
      tasks: [
        {
          ask: w(
            'Three customers wait. Let the app give them out.',
            'ثلاثة عملاء ينتظرون. دع التطبيق يوزعهم.',
          ),
          press: 'auto',
          hint: w('It is the switch at the top.', 'هو المفتاح في الأعلى.'),
          then: { auto: true, s1: true, s2: true },
        },
        {
          ask: w('Give the next one to whoever has the most room.', 'أعطِ التالية لمن لديه أكبر سعة.'),
          press: 'room',
          hint: w('Look under “{shareBy}”.', 'انظر أسفل «{shareBy}».'),
          then: { by: 'room', s3: true },
        },
        {
          ask: w('Save the rules. We then go to the people.', 'احفظ القواعد. ننتقل بعدها إلى الأشخاص.'),
          press: 'save',
          hint: save,
          then: { page: 'people' },
        },
        {
          ask: w(
            'Lina is at the dentist. Make sure she gets no new chats.',
            'لينا عند طبيب الأسنان. تأكد أنها لا تستلم محادثات جديدة.',
          ),
          press: 'busy',
          hint: w(
            'The button stands under her name. Watch who is next.',
            'الزر أسفل اسمها. لاحظ من يصبح التالي.',
          ),
          then: { busy: true },
        },
      ],
    },
    real: {
      href: '/settings/sharing',
      stops: [
        {
          at: '{shareNext}',
          say: w(
            'Choose a channel or a language and see who would get that chat now, and why others would not.',
            'اختر قناة أو لغة لترى من سيستلم تلك المحادثة الآن، ولماذا لا يستلمها غيره.',
          ),
          wait: w(
            'Only people who lead the whole business see this card.',
            'لا يرى هذه البطاقة إلا من يشرف على النشاط بالكامل.',
          ),
        },
        {
          at: '{sharePeople}',
          say: w(
            'Tick the languages each person replies in. Tick none for somebody who takes any language.',
            'حدد اللغات التي يرد بها كل شخص. ولا تحدد شيئًا لمن يستلم أي لغة.',
          ),
          wait: w('The people are still loading.', 'ما زالت قائمة الأشخاص تُحمَّل.'),
        },
        {
          at: '{shareResult}',
          say: w(
            'Your rules, step by step, in plain words. If nobody can take a chat, supervisors get an alert.',
            'قواعدك خطوة بخطوة وبكلام واضح. وإذا لم يستطع أحد استلام محادثة، وصل تنبيه إلى المشرفين.',
          ),
          wait: w('The rules are still loading.', 'ما زالت القواعد تُحمَّل.'),
        },
      ],
    },
  },

  'sharing-limits': {
    pages: {
      sharing: {
        title: 'routingSettings',
        nav: 'settings',
        blocks: [
          {
            card: 'sharePeople',
            at: 'people',
            parts: [
              {
                bars: [
                  {
                    label: huda,
                    value: w('4 of 5 open', '4 من 5 مفتوحة'),
                    size: 0.8,
                    when: 'limited',
                    at: 'bar',
                  },
                  { label: huda, value: w('4 of 20 open', '4 من 20 مفتوحة'), size: 0.2, unless: 'limited' },
                  { label: omar, value: w('9 of 20 open', '9 من 20 مفتوحة'), size: 0.45 },
                ],
                at: 'bars',
              },
              { button: 'shareChange', at: 'change', unless: 'open' },
              {
                card: huda,
                at: 'fold',
                when: 'open',
                parts: [
                  { toggle: w('Repairs', 'الإصلاح'), on: 'repairs', at: 'tick', unless: 'mine' },
                  { toggle: w('Your new subject', 'موضوعك الجديد'), on: 'repairs', at: 'tick', when: 'mine' },
                  { field: 'shareOwnLimit', fill: 'limit', at: 'limit' },
                  { button: 'shareSave', main: true, at: 'savePerson' },
                ],
              },
            ],
          },
          {
            card: 'subjects',
            at: 'subjects',
            parts: [
              {
                rows: [
                  {
                    title: { from: 'name' },
                    note: w('Found by its label', 'يُعرف من تصنيفه'),
                    icon: 'tag',
                    when: 'made',
                    at: 'made',
                  },
                ],
              },
              { text: 'subjectsNone', quiet: true, unless: 'made' },
              { button: 'subjectAdd', icon: 'plus', at: 'add', unless: 'adding' },
              { field: 'name', fill: 'name', at: 'name', when: 'adding', unless: 'made' },
              {
                toggle: w('Point to it with a label', 'استدل عليه بتصنيف'),
                on: 'label',
                at: 'label',
                when: 'adding',
                unless: 'made',
              },
              { button: 'subjectSave', main: true, at: 'saveSubject', when: 'adding', unless: 'made' },
            ],
          },
        ],
      },
      order: {
        title: w('A repair chat arrives', 'تصل محادثة عن إصلاح'),
        nav: 'inbox',
        blocks: [
          {
            message: w('My lamp does not light any more.', 'المصباح لم يعد يضيء.'),
            from: 'customer',
            meta: w('Subject: Repairs', 'الموضوع: الإصلاح'),
          },
          {
            rows: [
              {
                title: huda,
                note: w('First: she handles repairs', 'أولًا: تتولى الإصلاح'),
                person: true,
                state: ['bad', 'shareSkipFull'],
              },
              {
                title: omar,
                note: w('Next: he takes any subject', 'ثم: يستلم أي موضوع'),
                person: true,
                state: ['good', 'shareFree'],
              },
              { title: w('Everybody else', 'بقية الأشخاص'), note: w('Last', 'أخيرًا'), icon: 'users' },
            ],
            at: 'order',
          },
        ],
      },
    },
    start: { page: 'sharing' },
    scenes: [
      {
        say: w(
          'A subject is something customers write about, such as repairs. Add one and give it a name.',
          'الموضوع شيء يكتب عنه العملاء، مثل الإصلاح. أضف موضوعًا وسمِّه.',
        ),
        look: 'subjects',
        press: 'add',
        then: { adding: true },
      },
      {
        say: w(
          'Then choose what points to it: a channel, a label or an item. An item the customer names counts before all of them.',
          'ثم اختر ما يدل عليه: قناة أو تصنيف أو عنصر. والعنصر الذي يذكره العميل يسبق غيره.',
        ),
        look: 'label',
        show: { name: w('Repairs', 'الإصلاح'), label: true },
        press: 'saveSubject',
        then: { made: true },
      },
      {
        say: w(
          'Open “{shareChange}” beside Huda and tick the subject. Repair chats now try Huda first.',
          'افتح «{shareChange}» بجانب هدى وحدد الموضوع. الآن تُعرض محادثات الإصلاح على هدى أولًا.',
        ),
        look: 'fold',
        show: { open: true },
        press: 'tick',
        then: { repairs: true },
      },
      {
        say: w(
          'A limit is the most open chats at one time. A chat is open while the customer waits, and for a day after its last message.',
          'الحد هو أكبر عدد من المحادثات المفتوحة معًا. تبقى المحادثة مفتوحة ما دام العميل ينتظر، وليوم بعد آخر رسالة.',
        ),
        look: 'bars',
        show: { limit: '5', limited: true },
      },
      {
        say: w(
          'Huda is full? Then somebody who takes any subject is next, then everybody else. A subject never leaves a customer waiting.',
          'هل بلغت هدى حدها؟ يأتي بعدها من يستلم أي موضوع، ثم البقية. لا يبقى عميل منتظرًا بسبب موضوع.',
        ),
        look: 'order',
        show: { page: 'order' },
      },
    ],
    practice: {
      start: { page: 'sharing', adding: true, label: true, mine: true },
      tasks: [
        {
          ask: w(
            'Many customers ask about delivery. Name the subject and save it.',
            'يسأل كثير من العملاء عن التوصيل. سمِّ الموضوع واحفظه.',
          ),
          press: 'saveSubject',
          into: 'name',
          writes: w('The subject still needs a name.', 'ما زال الموضوع يحتاج إلى اسم.'),
          hint: w('The name and its button stand in the last card.', 'الاسم وزره في آخر بطاقة.'),
          then: { made: true },
        },
        {
          ask: w('Open what Huda takes.', 'افتح ما تستلمه هدى.'),
          press: 'change',
          hint: w('The button stands under the bars.', 'الزر أسفل الأشرطة.'),
          then: { open: true },
        },
        {
          ask: w('She handles your new subject. Tick it.', 'هي تتولى موضوعك الجديد. حدده.'),
          press: 'tick',
          hint: w('It is the switch in her card.', 'هو المفتاح في بطاقتها.'),
          then: { repairs: true },
        },
        {
          ask: w('She is new. Give her a limit of 5, then save.', 'هي جديدة. اجعل حدها 5 ثم احفظ.'),
          press: 'savePerson',
          into: 'limit',
          writes: w('Write a number in the box first.', 'اكتب رقمًا في المربع أولًا.'),
          hint: w('The box and its button stand in her card.', 'المربع وزره في بطاقتها.'),
          then: { open: false, limited: true },
        },
      ],
    },
    real: {
      href: '/settings/sharing',
      stops: [
        {
          at: '{shareChange}',
          say: w(
            'An empty limit follows the one for everybody. Tick no subject for somebody who takes them all.',
            'الحد الفارغ يتبع حد الجميع. ولا تحدد أي موضوع لمن يستلم كل المواضيع.',
          ),
          wait: w(
            'Changing this needs somebody who leads the whole business.',
            'يحتاج تغيير هذا إلى من يشرف على النشاط بالكامل.',
          ),
        },
        {
          at: '{subjects}',
          say: w(
            'Your subjects stand here. If one is removed, people and chats stay as they are. Whoever leads single teams can only read them.',
            'مواضيعك هنا. إذا حُذف موضوع بقي الأشخاص والمحادثات كما هم. ومن يشرف على فرق بعينها يقرؤها فقط.',
          ),
          wait: w('The subjects are still loading.', 'ما زالت المواضيع تُحمَّل.'),
        },
      ],
    },
  },

  hours: {
    pages: {
      hours: {
        title: 'escalationSettings',
        nav: 'settings',
        blocks: [
          {
            card: 'hoursWeek',
            at: 'week',
            parts: [
              {
                line: [
                  { field: 'opensAt', value: { time: '09:00' } },
                  { field: 'closesAt', value: { time: '18:00' } },
                ],
              },
              { button: 'hoursCopy', icon: 'copy', at: 'copy', unless: 'copied' },
              {
                bars: [
                  { label: w('Sunday', 'الأحد'), value: w('9 hours', '9 ساعات'), size: 0.9 },
                  {
                    label: w('Monday', 'الاثنين'),
                    value: w('9 hours', '9 ساعات'),
                    size: 0.9,
                    when: 'copied',
                  },
                  {
                    label: w('Monday', 'الاثنين'),
                    value: w('4 hours', '4 ساعات'),
                    size: 0.4,
                    unless: 'copied',
                  },
                  {
                    label: w('Tuesday', 'الثلاثاء'),
                    value: w('9 hours', '9 ساعات'),
                    size: 0.9,
                    when: 'copied',
                  },
                  {
                    label: w('Tuesday', 'الثلاثاء'),
                    value: w('4 hours', '4 ساعات'),
                    size: 0.4,
                    unless: 'copied',
                  },
                  { label: w('Friday', 'الجمعة'), value: 'dayClosed', size: 0 },
                ],
              },
            ],
          },
          {
            card: 'hoursReply',
            at: 'reply',
            parts: [
              { field: 'warningMinutes', value: 10, at: 'warn' },
              { field: 'escalationMinutes', fill: 'target', at: 'target' },
              { toggle: 'replyReassign', on: 'pass', at: 'pass' },
            ],
          },
          {
            card: 'holidays',
            at: 'holidays',
            parts: [
              { rows: [{ title: { date: '2027-01-01' }, icon: 'calendar', when: 'holiday' }] },
              { text: 'holidaysNone', quiet: true, unless: 'holiday' },
              { button: 'holidayAdd', icon: 'plus', at: 'addDay', unless: 'holiday' },
            ],
          },
          { button: 'saveEscalationSettings', main: true, at: 'save' },
          { state: ['good', 'saved'], icon: 'check', when: 'saved' },
          {
            card: 'delayTitle',
            at: 'delay',
            parts: [
              { field: 'delayLimit', value: w('2 days', 'يومين') },
              { text: 'delayLimitHelp', quiet: true },
              { button: 'saveLimit', at: 'saveLimit' },
            ],
          },
        ],
      },
    },
    start: { page: 'hours', target: '20' },
    scenes: [
      {
        say: w(
          'Waiting counts only while you are open. Set the times of one day, then use them for every open day.',
          'لا يُحسب الانتظار إلا وأنت مفتوح. اضبط وقت يوم واحد، ثم استخدمه لكل أيام العمل.',
        ),
        look: 'week',
        press: 'copy',
        then: { copied: true },
      },
      {
        say: w(
          'After the first number of minutes, a warning goes to whoever has the chat. There is still time to reply.',
          'بعد العدد الأول من الدقائق يصل تنبيه إلى المسؤول عن المحادثة. ما زال هناك وقت للرد.',
        ),
        look: 'warn',
      },
      {
        say: w(
          'After the second, the managers are told. If you want, the chat then goes to the next free person.',
          'بعد العدد الثاني يُبلَّغ المديرون. وإن أردت، تنتقل المحادثة عندئذ إلى أول شخص متاح.',
        ),
        look: 'target',
        press: 'pass',
        then: { pass: true },
      },
      {
        say: w(
          'Add each holiday before it comes. On that day nobody is expected to reply, and nobody is warned about a late one.',
          'أضف كل عطلة قبل موعدها. لا يُنتظر الرد من أحد في ذلك اليوم، ولا يصل تنبيه عن رد متأخر.',
        ),
        look: 'holidays',
        press: 'addDay',
        then: { holiday: true },
      },
      {
        say: w(
          'A paid order can wait too long as well. The seller hears of it first, then the managers. This part has its own button.',
          'قد ينتظر الطلب المدفوع طويلًا أيضًا. يصل التنبيه إلى البائع أولًا ثم إلى المشرفين. ولهذا الجزء زر حفظ خاص به.',
        ),
        look: 'delay',
      },
    ],
    practice: {
      start: { page: 'hours' },
      tasks: [
        {
          ask: w(
            'Two days still have short hours. Give every open day the same times.',
            'ما زال يومان بساعات قصيرة. اجعل المواعيد نفسها لكل أيام العمل.',
          ),
          press: 'copy',
          hint: w('The button stands above the days.', 'الزر أعلى الأيام.'),
          then: { copied: true },
        },
        {
          ask: w('You close on New Year’s Day. Add it.', 'ستغلق في رأس السنة. أضف هذا اليوم.'),
          press: 'addDay',
          hint: w('Look for “{holidays}” further down.', 'ابحث عن «{holidays}» في الأسفل.'),
          then: { holiday: true },
        },
        {
          ask: w('Write 15 as the reply target, then save.', 'اكتب 15 كمهلة مستهدفة للرد، ثم احفظ.'),
          press: 'save',
          into: 'target',
          writes: w(
            'Write the minutes under “{hoursReply}” first.',
            'اكتب الدقائق أسفل «{hoursReply}» أولًا.',
          ),
          hint: w('The save button stands under the holidays.', 'زر الحفظ أسفل العطلات.'),
          then: { saved: true },
        },
      ],
    },
    real: {
      href: '/settings/hours',
      stops: [
        {
          at: '{hoursWeek}',
          say: w(
            'Switch each open day on. The times follow the time zone of your business.',
            'شغّل كل يوم عمل. تتبع المواعيد المنطقة الزمنية لنشاطك.',
          ),
          wait: w('The hours are still loading.', 'ما زالت الساعات تُحمَّل.'),
        },
        {
          at: '{hoursReply}',
          say: w(
            'The second number has to be larger than the first. Both count working minutes only.',
            'يجب أن يكون العدد الثاني أكبر من الأول. وكلاهما يحسب دقائق العمل فقط.',
          ),
          wait: w('The reply times are still loading.', 'ما زالت مدد الرد تُحمَّل.'),
        },
        {
          at: '{delayTitle}',
          say: w(
            'Choose how long a paid order may wait, then save it here.',
            'اختر المدة التي يمكن أن ينتظرها الطلب المدفوع، ثم احفظها هنا.',
          ),
          wait: w('This part is still loading.', 'ما زال هذا الجزء يُحمَّل.'),
        },
      ],
    },
  },

  'shifts-on': {
    pages: {
      settings: {
        title: 'shiftSettings',
        nav: 'settings',
        blocks: [
          { toggle: 'shiftUse', on: 'on', note: 'shiftUseHelp', at: 'use' },
          { text: 'shiftsOffNow', quiet: true, unless: 'on' },
          {
            card: null,
            at: 'numbers',
            when: 'on',
            parts: [
              { field: 'shiftIdle', value: 10, at: 'idle' },
              { field: 'shiftSilence', value: 5, at: 'silence' },
              { field: 'shiftLongest', value: 12, at: 'longest' },
            ],
          },
          { button: 'shiftSave', main: true, at: 'save' },
          { state: ['good', 'saved'], icon: 'check', when: 'saved' },
          { button: 'shiftTeamTitle', icon: 'users', at: 'team', when: 'on' },
          {
            ask: 'shiftStopAsk',
            at: 'ask',
            when: 'stopping',
            parts: [
              { text: 'shiftStopHelp' },
              {
                line: [
                  { button: 'shiftStop', danger: true, at: 'stop' },
                  { button: 'cancel', at: 'keep' },
                ],
              },
            ],
          },
        ],
      },
      people: {
        title: 'sharePeople',
        nav: 'settings',
        blocks: [
          {
            rows: [
              {
                title: omar,
                person: true,
                note: w('On a shift since 9:00', 'في الوردية منذ 9:00'),
                state: ['good', 'shareFree'],
              },
              { title: lina, person: true, state: ['wait', 'shareSkipBreak'] },
              { title: huda, person: true, state: ['plain', 'shareSkipOff'] },
            ],
            at: 'people',
          },
        ],
      },
      team: {
        title: 'shiftTeamTitle',
        blocks: [
          {
            card: 'shiftToDecide',
            at: 'decide',
            unless: 'decided',
            parts: [
              {
                rows: [
                  {
                    title: omar,
                    person: true,
                    note: w('I left at 18:00 and forgot to end it.', 'غادرت في 18:00 ونسيت إنهاءها.'),
                  },
                ],
              },
              {
                line: [
                  { button: 'shiftApprove', main: true, at: 'approve' },
                  { button: 'shiftRefuse', at: 'refuse' },
                ],
              },
            ],
          },
          {
            card: null,
            at: 'done',
            when: 'decided',
            parts: [
              {
                rows: [
                  {
                    title: omar,
                    person: true,
                    note: w('9:00 to 18:00', 'من 9:00 إلى 18:00'),
                    state: ['good', w('Corrected', 'صُحّحت')],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'settings' },
    scenes: [
      {
        say: w(
          'Shifts are off at first, and nothing about time is recorded. Tell your team before you switch them on.',
          'الورديات متوقفة في البداية، ولا يُسجَّل أي وقت. أخبر فريقك قبل تشغيلها.',
        ),
        look: 'use',
        press: 'use',
        then: { on: true },
      },
      {
        say: w(
          'From then on people start and end their shifts. New chats go only to those on a shift, and not on a break.',
          'بعدها يبدأ كل شخص ورديته وينهيها. ولا تذهب المحادثات الجديدة إلا إلى من هو في وردية وليس في استراحة.',
        ),
        look: 'people',
        show: { page: 'people' },
      },
      {
        say: w(
          'The first two numbers only describe the day. Quiet minutes and lost connections are not taken off the time worked.',
          'أول رقمين يصفان اليوم فقط. لا تُخصم الدقائق الهادئة ولا انقطاعات الاتصال من مدة العمل.',
        ),
        look: 'numbers',
        show: { page: 'settings' },
      },
      {
        say: w(
          'A forgotten shift is marked, and no end time is made up. The person asks for a correction, and you decide.',
          'الوردية المنسية تُعلَّم، ولا يُخترع لها وقت نهاية. يطلب الشخص تصحيحًا، وأنت تقرر.',
        ),
        look: 'decide',
        show: { page: 'team' },
        press: 'approve',
        then: { decided: true },
      },
      {
        say: w(
          'Switch shifts off, and those that are running end now. The records show again if you switch them back on.',
          'إذا أوقفت الورديات انتهت الجارية منها الآن. وتعود السجلات إلى الظهور إذا شغّلتها من جديد.',
        ),
        look: 'ask',
        show: { page: 'settings', stopping: true },
      },
    ],
    practice: {
      start: { page: 'settings' },
      tasks: [
        {
          ask: w('Your team knows. Switch shifts on.', 'فريقك على علم. شغّل الورديات.'),
          press: 'use',
          hint: w('It is the switch at the top.', 'هو المفتاح في الأعلى.'),
          then: { on: true },
        },
        {
          ask: w('Save it.', 'احفظ ذلك.'),
          press: 'save',
          hint: w('It is the filled button under the numbers.', 'هو الزر الملوّن أسفل الأرقام.'),
          then: { saved: true },
        },
        {
          ask: w(
            'Next morning Omar asks for a correction. Go to the attendance of the team.',
            'في الصباح التالي طلب عمر تصحيحًا. انتقل إلى حضور الفريق.',
          ),
          press: 'team',
          hint: w('It is the last button on the page.', 'هو آخر زر في الصفحة.'),
          then: { page: 'team' },
        },
        {
          ask: w('Omar is right. Agree to it.', 'عمر على حق. وافق على طلبه.'),
          press: 'approve',
          hint: w('The filled button agrees.', 'الزر الملوّن يعني الموافقة.'),
          then: { decided: true },
        },
      ],
    },
    real: {
      href: '/settings/shifts',
      stops: [
        {
          at: '{shiftSave}',
          say: w(
            'This saves the switch above, and changes the day of everybody in your team. Press it only when they know.',
            'يحفظ هذا الزر المفتاح أعلاه، ويغيّر يوم كل من في فريقك. اضغطه فقط بعد أن يعرفوا.',
          ),
          wait: w('The settings are still loading.', 'ما زالت الإعدادات تُحمَّل.'),
        },
        {
          at: '{shiftTeamTitle}',
          say: w(
            'The hours of each person and their corrections are here.',
            'هنا ساعات كل شخص وطلبات التصحيح.',
          ),
          wait: w(
            'This link is here only while shifts are on.',
            'يظهر هذا الرابط فقط عندما تكون الورديات مشغّلة.',
          ),
        },
      ],
    },
  },

  commission: {
    pages: {
      rules: {
        title: 'setTargetsTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'commissionTitle',
            at: 'card',
            parts: [
              { text: 'commissionOff', quiet: true, unless: 'started' },
              {
                rows: [
                  { title: omar, person: true, end: { percent: 5 }, when: 'wide' },
                  { title: w('Showroom', 'صالة العرض'), icon: 'users', end: { percent: 3 }, when: 'wide' },
                  { title: 'commissionEveryone', icon: 'building', end: { percent: 2 }, when: 'made' },
                ],
                at: 'rows',
              },
              { button: 'commissionAdd', icon: 'plus', at: 'add', unless: 'adding' },
              {
                choice: 'setTargetFor',
                chosen: 'for',
                when: 'adding',
                at: 'for',
                options: [
                  { at: 'all', label: 'commissionEveryone' },
                  { at: 'team', label: w('Showroom', 'صالة العرض') },
                  { at: 'one', label: omar },
                ],
              },
              {
                line: [
                  { field: 'setTargetFrom', value: { date: '2026-06-01' } },
                  { field: 'commissionRate', fill: 'rate', at: 'rate' },
                ],
                when: 'adding',
              },
              { button: 'commissionSave', main: true, at: 'save', when: 'adding' },
            ],
          },
        ],
      },
      month: {
        title: 'targetsTitle',
        nav: 'sales',
        blocks: [
          {
            card: w('June', 'يونيو'),
            at: 'month',
            parts: [
              {
                bars: [
                  { label: omar, value: { money: 24100 }, size: 1 },
                  { label: lina, value: { money: 15600 }, size: 0.65 },
                ],
                at: 'bars',
              },
              { text: 'commissionEstimate', quiet: true, unless: 'closed', at: 'estimate' },
              { button: 'commissionClose', icon: 'lock', at: 'close', unless: 'closed' },
              {
                state: ['good', w('Closed by you', 'أغلقته أنت')],
                icon: 'lock',
                when: 'closed',
                at: 'closed',
              },
              { text: 'commissionSinceHelp', quiet: true, when: 'closed' },
            ],
          },
          {
            ask: 'commissionClose',
            at: 'ask',
            when: 'asking',
            parts: [
              { text: 'commissionCloseConfirm' },
              {
                line: [
                  { button: 'commissionClose', main: true, at: 'yes' },
                  { button: 'cancel', at: 'no' },
                ],
              },
            ],
          },
        ],
      },
    },
    start: { page: 'rules' },
    scenes: [
      {
        say: w(
          'There is no commission until the owner or an admin adds a rule. Others who set targets do not see this part.',
          'لا عمولة حتى يضيف المالك أو نائبه قاعدة. ولا يرى هذا الجزء غيرهما ممن يحدد الأهداف.',
        ),
        look: 'card',
        press: 'add',
        then: { adding: true, started: true },
      },
      {
        say: w(
          'A rule says for whom, from which day and how much. It counts net money: what was paid, less what was refunded.',
          'تحدد القاعدة لمن، ومن أي يوم، وكم النسبة. وتُحسب من الصافي: ما دُفع ناقص ما استُرد.',
        ),
        look: 'for',
        show: { for: 'all', rate: '2' },
        press: 'save',
        then: { adding: false, made: true },
      },
      {
        say: w(
          'Omar’s own rule comes before the rule of his team, and that comes before the one for everyone.',
          'قاعدة عمر الخاصة تسبق قاعدة فريقه، وقاعدة الفريق تسبق قاعدة الجميع.',
        ),
        look: 'rows',
        show: { wide: true },
      },
      {
        say: w(
          'Every paid order adds to the month by itself. Until the month is closed, these figures can still change.',
          'يُضاف كل طلب مدفوع إلى الشهر تلقائيًا. وقد تتغير هذه الأرقام حتى يُغلق الشهر.',
        ),
        look: 'bars',
        show: { page: 'month' },
      },
      {
        say: w(
          'When the month is over, the owner or an admin closes it. It keeps its figures for good and cannot be opened again.',
          'عندما ينتهي الشهر يغلقه المالك أو نائبه. تبقى أرقامه كما هي، ولا يمكن فتحه من جديد.',
        ),
        look: 'month',
        press: 'close',
        then: { closed: true },
      },
    ],
    practice: {
      start: { page: 'rules' },
      tasks: [
        {
          ask: w('Noor Home wants to pay commission. Start a rule.', 'تريد نور هوم دفع عمولة. ابدأ قاعدة.'),
          press: 'add',
          hint: w('The button stands in the card “{commissionTitle}”.', 'الزر في بطاقة «{commissionTitle}».'),
          then: { adding: true, started: true },
        },
        {
          ask: w('The rule is for the whole staff.', 'القاعدة لكل الموظفين.'),
          press: 'all',
          hint: w('Look under “{setTargetFor}”.', 'انظر أسفل «{setTargetFor}».'),
          then: { for: 'all' },
        },
        {
          ask: w('Write 2 as the percentage, then save.', 'اكتب 2 كنسبة، ثم احفظ.'),
          press: 'save',
          into: 'rate',
          writes: w('The percentage is still empty.', 'ما زالت النسبة فارغة.'),
          hint: w('It is the filled button under the percentage.', 'هو الزر الملوّن أسفل النسبة.'),
          then: { page: 'month' },
        },
        {
          ask: w('June is over and you checked it. Close the month.', 'انتهى يونيو وراجعته. أغلق الشهر.'),
          press: 'close',
          hint: w('It is the button with the lock.', 'هو الزر الذي عليه قفل.'),
          then: { asking: true },
        },
        {
          ask: w('Read the question, then agree.', 'اقرأ السؤال ثم وافق.'),
          press: 'yes',
          hint: w('The filled button agrees.', 'الزر الملوّن يعني الموافقة.'),
          then: { asking: false, closed: true },
        },
      ],
    },
    check: {
      ask: w(
        'June is closed. In July, a customer gets money back for a June order. What happens to June’s commission?',
        'أُغلق شهر يونيو. وفي يوليو استرد عميل ثمن طلب من يونيو. ماذا يحدث لعمولة يونيو؟',
      ),
      answers: [
        {
          text: w(
            'June stays as it is, and you settle the difference with July',
            'يبقى يونيو كما هو، وتسوّي الفرق مع يوليو',
          ),
          right: true,
          because: w(
            'A closed month never changes, so close it only after a careful look.',
            'الشهر المغلق لا يتغير أبدًا، فلا تغلقه إلا بعد مراجعة دقيقة.',
          ),
        },
        {
          text: w('June opens again and is counted anew', 'يُفتح يونيو ويُحسب من جديد'),
          because: w('A closed month cannot be opened again.', 'لا يمكن فتح شهر مغلق من جديد.'),
        },
      ],
    },
    real: {
      href: '/settings/targets',
      stops: [
        {
          at: '{commissionAdd}',
          say: w(
            'A saved rule counts for real sales from its first day. “{commissionEnd}” stops one.',
            'تسري القاعدة المحفوظة على المبيعات الحقيقية من أول يوم لها. ويوقفها زر «{commissionEnd}».',
          ),
          wait: w(
            'Only the owner and admins see the commission rules.',
            'لا يرى قواعد العمولة إلا المالك ونوابه.',
          ),
        },
        {
          at: '{targetsLink}',
          say: w(
            'The commission of each month stands behind this link, under the period “{targetMonth}”.',
            'تجد عمولة كل شهر خلف هذا الرابط، ضمن فترة «{targetMonth}».',
          ),
          wait: w('The page is still loading.', 'ما زالت الصفحة تُحمَّل.'),
        },
      ],
    },
  },

  'quality-guide': {
    pages: {
      guide: {
        title: 'guideTitle',
        nav: 'settings',
        blocks: [
          {
            card: 'guideNow',
            at: 'guide',
            unless: 'writing',
            parts: [
              {
                rows: [
                  {
                    title: w('1. Greet by name', '1. رحّب بالاسم'),
                    note: w('Use it in the first reply.', 'اذكره في أول رد.'),
                  },
                  {
                    title: w('2. Say the full price', '2. اذكر السعر الكامل'),
                    note: w('With delivery.', 'مع التوصيل.'),
                  },
                  {
                    title: w('3. Agree the next step', '3. اتفق على الخطوة التالية'),
                    note: w('New in this version.', 'جديدة في هذه النسخة.'),
                    when: 'second',
                    at: 'third',
                  },
                ],
              },
              { button: 'guideChange', icon: 'edit', at: 'change' },
            ],
          },
          {
            card: 'guideChange',
            at: 'form',
            when: 'writing',
            parts: [
              { field: 'guideRuleTitle', value: w('Agree the next step', 'اتفق على الخطوة التالية') },
              {
                field: 'guideRuleBody',
                value: w('End with a next step and a day.', 'اختم بخطوة تالية ويوم.'),
              },
              { button: 'guidePublish', main: true, at: 'publish' },
              { text: 'guidePublishHelp', quiet: true },
            ],
          },
          {
            card: 'sharesTitle',
            at: 'shares',
            unless: 'writing',
            parts: [
              {
                bars: [
                  { label: 'shareStaff', value: 40, size: 0.4 },
                  { label: 'shareAgent', value: 100, size: 1 },
                  { label: 'shareCheck', value: 100, size: 1 },
                ],
              },
            ],
          },
        ],
      },
      reply: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('How much is the oak lamp?', 'بكم مصباح البلوط؟'), from: 'customer' },
          {
            message: w(
              'Hello Sara. The oak lamp is 320, delivery included. Shall I keep one for you until Sunday?',
              'أهلًا سارة. سعر مصباح البلوط 320 شاملًا التوصيل. هل أحجز لك واحدًا حتى الأحد؟',
            ),
            from: 'team',
            at: 'good',
          },
          {
            rows: [
              { title: w('Greet by name', 'رحّب بالاسم'), icon: 'check' },
              { title: w('Say the full price', 'اذكر السعر الكامل'), icon: 'check' },
            ],
          },
        ],
      },
      choose: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('How much is the oak lamp?', 'بكم مصباح البلوط؟'), from: 'customer' },
          {
            rows: [
              { title: w('It is 280.', 'سعره 280.'), note: w('Omar', 'عمر'), at: 'short' },
              {
                title: w('Hello Sara, it is 320 with delivery.', 'أهلًا سارة، سعره 320 مع التوصيل.'),
                note: w('Lina', 'لينا'),
                at: 'full',
              },
              { title: w('Look at our website.', 'انظر إلى موقعنا.'), note: w('Huda', 'هدى'), at: 'site' },
            ],
          },
        ],
      },
      judge: {
        title: sara,
        nav: 'inbox',
        blocks: [
          { message: w('How much is the desk?', 'بكم المكتب؟'), from: 'customer' },
          {
            message: w(
              'Hello Sara, it is 900. Delivery costs extra.',
              'أهلًا سارة، سعره 900. التوصيل بسعر آخر.',
            ),
            from: 'team',
          },
          {
            rows: [
              { title: w('1. Greet by name', '1. رحّب بالاسم'), at: 'greet' },
              { title: w('2. Say the full price', '2. اذكر السعر الكامل'), at: 'price', unless: 'judged' },
              {
                title: w('2. Say the full price', '2. اذكر السعر الكامل'),
                state: ['bad', w('Not followed', 'لم تُتبع')],
                when: 'judged',
              },
            ],
          },
        ],
      },
    },
    start: { page: 'guide' },
    scenes: [
      {
        say: w(
          'The guide says what a good reply is in your business. Everybody who writes to customers can read it.',
          'يحدد الدليل ما هو الرد الجيد في نشاطك. ويستطيع قراءته كل من يكتب إلى العملاء.',
        ),
        look: 'guide',
      },
      {
        say: w(
          'This reply follows it. It greets Sara by name and gives the full price, with delivery.',
          'هذا الرد يتبع الدليل. يرحب بسارة باسمها ويذكر السعر الكامل مع التوصيل.',
        ),
        look: 'good',
        show: { page: 'reply' },
      },
      {
        say: w(
          'Some replies are drawn at random the moment they leave, from people and from the AI agent. A supervisor reads them.',
          'تُختار بعض الردود عشوائيًا لحظة إرسالها، من الموظفين ومن المساعد الآلي. ثم يقرؤها مشرف.',
        ),
        look: 'shares',
        show: { page: 'guide' },
      },
      {
        say: w(
          'Whoever leads the whole business can change the guide. They write the rule, then publish a new version.',
          'من يشرف على النشاط بالكامل يستطيع تعديل الدليل. يكتب القاعدة ثم ينشر نسخة جديدة.',
        ),
        look: 'form',
        show: { writing: true },
        press: 'publish',
        then: { writing: false, second: true },
      },
      {
        say: w(
          'The new version counts for replies sent from now on. Each earlier reply is judged by the version of its day.',
          'تسري النسخة الجديدة على ما يُرسل من الآن. ويُقيَّم كل رد سابق بالنسخة التي كانت سارية يومها.',
        ),
        look: 'third',
      },
    ],
    practice: {
      start: { page: 'choose' },
      tasks: [
        {
          ask: w(
            'The guide wants a greeting by name and the full price. Press the reply that follows it.',
            'يطلب الدليل ترحيبًا بالاسم والسعر الكامل. اضغط الرد الذي يتبعه.',
          ),
          press: 'full',
          hint: w('Look for her name, and for the delivery.', 'ابحث عن اسمها وعن التوصيل.'),
          then: { page: 'judge' },
        },
        {
          ask: w(
            'Now read this reply. Press the rule that it breaks.',
            'اقرأ هذا الرد الآن. اضغط القاعدة التي خالفها.',
          ),
          press: 'price',
          hint: w(
            'Sara does not know yet what she will pay in the end.',
            'لا تعرف سارة بعد كم ستدفع في النهاية.',
          ),
          then: { judged: true },
        },
      ],
    },
    real: {
      href: '/settings/quality',
      stops: [
        {
          at: '{guideNow}',
          say: w('Read these points before your next reply.', 'اقرأ هذه النقاط قبل ردك التالي.'),
          wait: w('The guide is still loading.', 'ما زال الدليل يُحمَّل.'),
        },
        {
          at: '{sharesTitle}',
          say: w(
            'Here you see how many replies are read. Automatic follow-ups, reminders and broadcasts are left out.',
            'ترى هنا كم ردًا يُقرأ. ولا يشمل ذلك المتابعات الآلية والتذكيرات والرسائل الجماعية.',
          ),
          wait: w('This part is still loading.', 'ما زال هذا الجزء يُحمَّل.'),
        },
      ],
    },
  },
} satisfies Lessons;
