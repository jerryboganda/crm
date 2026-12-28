import { expect, test } from '@playwright/test';
import type { Mail } from './fake-chatwoot';
import { act } from './commerce';
import { cairoToday, liveShops, type LiveShop } from './live-shop';
import { asOwner, person, takesTurns } from './people';
import { readAll } from './records-of';
import { uploadAttachment } from '../src/attachments';
import { catchUp } from '../src/catch-up';
import { channelAction, channelSettings } from '../src/channel-settings';
import { businessData, dataAction } from '../src/closure';
import { linkParts, readHtml, readPlain, splitQuoted, withoutRe } from '../src/email-text';
import { mailFailure } from '../src/email';
import { inboxFilters, listInbox } from '../src/inbox';
import { follow, type LiveUpdate } from '../src/live';
import { candidatesFor, sendOutreach } from '../src/outreach';
import { outreachSettings, outreachSettingsAction } from '../src/outreach-settings';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { actWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
  'base64',
);

/** A business whose mailbox is connected beside its number, with one customer who writes by email. */
async function mailShop(name: string) {
  const at = await live.shop(name);
  const address = `hello-${crypto.randomUUID().slice(0, 8)}@shop.example.test`;
  const inbox = live.server.addInbox(at.account, {
    name: 'Shop mail',
    channel_type: 'Channel::Email',
    email: address,
  });
  const again = () => catchUp({ workspace_id: at.workspace } as never);
  await again();
  const writer = {
    id: Math.floor(Math.random() * 1e9),
    name: 'Mona Adel',
    email: `mona-${crypto.randomUUID().slice(0, 8)}@example.test`,
  };
  const writes = async (letter: Mail, thread = '', contact = writer) => {
    const chat = live.server.chat(at.account, inbox.id, contact, thread);
    const message = live.server.addLetter(chat, letter);
    await at.deliver(live.server.event('message_created', chat, message));
    return { chat, message };
  };
  const records = async () =>
    (await readAll(at.owner.id, at.workspace)).filter(({ conversation }) => conversation.kind === 'email');
  const only = async () => {
    const found = await records();
    expect(found).toHaveLength(1);
    return found[0];
  };
  const answers = async (text: string, extra: object = {}, by = at.owner) => {
    const { conversation, latest } = await only();
    const done = (await act(by, at.workspace, {
      action: 'reply',
      conversation: conversation.id,
      text,
      lastMessage: latest,
      request: crypto.randomUUID(),
      ...extra,
    })) as { id: string };
    await live.work();
    return done.id;
  };
  /** The message server reports what became of a message it took. */
  const reports = async (text: string, fields: object) => {
    const message = live.server.messages.findLast(({ content }) => content === text)!;
    Object.assign(message, fields);
    const chat = live.server.chat(at.account, inbox.id, writer);
    await at.deliver(live.server.event('message_updated', chat, message));
  };
  return { ...at, address, mailbox: inbox, writer, again, writes, records, only, answers, reports };
}
type MailShop = Awaited<ReturnType<typeof mailShop>>;
const settings = (at: MailShop, action?: object, by = at.owner) =>
  channelSettings(by.id, at.workspace, action && channelAction.parse(action));
/** Follow-ups may leave at any hour, and a customer who wrote first has agreed to them. */
const open = {
  quietFrom: '00:00',
  quietTo: '00:00',
  perDay: 5,
  perWeek: 14,
  perDeal: 1,
  consent: 'wroteFirst',
};
const waiting = async (at: MailShop) =>
  (
    await listInbox(at.owner.id, at.workspace, inboxFilters(new URLSearchParams({ queue: 'unanswered' })))
  ).rows.filter(({ channel }) => channel === 'Shop mail').length;

test('PH-B05a · an email opens a chat with its subject, its sender and only the new words', async () => {
  const at = await mailShop('Letters shop');
  await at.writes({
    subject: 'Blue bicycle',
    cc: ['partner@example.test', at.address],
    html: '<div dir="ltr">Hello,<br><br>Is the <b>blue</b> bicycle in stock?</div>',
    text: 'Hello,\n\nIs the *blue* bicycle in\nstock?',
  });
  const first = await at.only();
  expect(first.conversation).toMatchObject({ kind: 'email', subject: 'Blue bicycle', live: true });
  expect(first.contact).toMatchObject({ name: 'Mona Adel', identities: [{ value: at.writer.email }] });
  expect(first.messages).toHaveLength(1);
  expect(first.messages[0]).toMatchObject({
    text: 'Hello,\n\nIs the blue bicycle in stock?',
    direction: 'incoming',
    mail: { from: null, others: ['partner@example.test'], subject: null, earlier: null, auto: false },
  });
  expect(first.mail).toMatchObject({
    address: at.address,
    copies: ['partner@example.test'],
    signature: 'Letters shop',
  });
  expect(await waiting(at)).toBe(1);

  await at.answers('Yes, it is.');
  await at.writes({
    subject: 'Re: Blue bicycle',
    html: `<div>Good. I will come at 5.</div><br><div class="gmail_quote"><div class="gmail_attr">On Sun, 20 Dec 2026 at 10:00, Letters shop &lt;<a href="mailto:${at.address}">${at.address}</a>&gt; wrote:<br></div><blockquote class="gmail_quote"><div>Yes, it is.</div></blockquote></div>`,
  });
  // Somebody in copy answers in the same letters, and the colour of the next question gets a chat of its own.
  await at.writes({ subject: 'RE: Blue bicycle', from: 'partner@example.test', text: 'I will join.' });
  const same = await at.only();
  expect(same.conversation.id).toBe(first.conversation.id);
  expect(same.messages.map(({ text }) => text)).toEqual([
    'Hello,\n\nIs the blue bicycle in stock?',
    'Yes, it is.',
    'Good. I will come at 5.',
    'I will join.',
  ]);
  expect(same.messages[2].mail).toMatchObject({
    subject: null,
    earlier: `On Sun, 20 Dec 2026 at 10:00, Letters shop <${at.address}> wrote:\n> Yes, it is.`,
  });
  expect(same.messages[3].mail).toMatchObject({ from: 'partner@example.test' });

  await at.writes({ subject: 'A red one', text: 'Do you have red?' }, 'second');
  const both = await at.records();
  expect(both.map(({ conversation }) => conversation.subject).sort()).toEqual(['A red one', 'Blue bicycle']);
  expect(new Set(both.map(({ contact }) => contact.id)).size).toBe(1);
  expect(both[0].contact.conversations.map(({ subject }) => subject).sort()).toEqual([
    'A red one',
    'Blue bicycle',
  ]);
});

test('PH-B05a · repeated letters are parted from the new words in every usual form', () => {
  const parts = (text: string, subject?: string) => splitQuoted(readPlain(text), subject);
  const cases: [string, string, string][] = [
    [
      'Yes please.\n\nOn Sun, 20 Dec 2026 at 10:00, Shop\n<shop@example.test> wrote:\n\n> Shall I?\n>\n> Shop',
      'Yes please.',
      'On Sun',
    ],
    [
      'Thanks\n\n________________________________\nFrom: Shop <shop@example.test>\nSent: 20 December 2026\nTo: Mona\nSubject: Blue\n\nHere it is.',
      'Thanks',
      'From: Shop',
    ],
    [
      'Good\r\n\r\n-----Original Message-----\r\nFrom: Shop\r\nSent: Sunday\r\nTo: Mona\r\nSubject: Blue\r\n\r\nHere.',
      'Good',
      '-----Original',
    ],
    [
      'نعم من فضلك\n\n\u202bفي الأحد، ٢٠ ديسمبر ٢٠٢٦ في ١٠:٠٠ ص تمت كتابة ما يلي بواسطة \u202aShop\u202c <\u202ashop@example.test\u202c>:\u202c\n\n> هل أحجزها؟',
      'نعم من فضلك',
      'في الأحد',
    ],
    [
      'شكرا\n\nمن: المتجر <shop@example.test>\nتم الإرسال: الأحد\nإلى: منى\nالموضوع: الدراجة\n\nتفضلي',
      'شكرا',
      'من: المتجر',
    ],
    ['Oui\n\nLe dim. 20 déc. 2026 à 10:00, Shop <shop@example.test> a écrit :\n> Bonjour', 'Oui', 'Le dim.'],
    ['Ja\n\nAm So., 20. Dez. 2026 um 10:00 Uhr schrieb Shop <shop@example.test>:\n> Hallo', 'Ja', 'Am So.'],
    ['Kyllä\n\nsu 20.12.2026 klo 10.00 Shop kirjoitti:\n> Hei', 'Kyllä', 'su 20.12'],
    ['Fine\n\n> Is that all right?\n> Shop', 'Fine', '> Is that'],
    [
      'On 20 Dec 2026, at 10:00, Shop <shop@example.test> wrote:\n\n> Which size?\n\nThe large one.',
      'The large one.',
      'On 20 Dec',
    ],
  ];
  for (const [letter, fresh, earlier] of cases) {
    const found = parts(letter);
    expect(found.fresh).toBe(fresh);
    expect(found.earlier).toMatch(new RegExp(`^${earlier.replace(/[.]/g, '\\.')}`));
  }
  // Nothing somebody wrote is ever put away: not a letter passed on, answers between lines, or a plan for a journey.
  for (const whole of [
    'See below\n\n---------- Forwarded message ---------\nFrom: A <a@example.test>\nDate: Sunday\nSubject: Order\nTo: Mona\n\nThe order.',
    'On 20 Dec 2026, at 10:00, Shop <shop@example.test> wrote:\n> Which size?\nLarge\n> Which colour?\nBlue',
    'I need a van.\n\nFrom: Cairo\nTo: Giza\nDate: 5 May',
    'On Monday 5 you wrote:\nthat it is ready. Is it?',
    'My sizes are below 10:00:\nlarge and small',
    '> only a quoted line',
  ])
    expect(parts(whole)).toEqual({ fresh: whole, earlier: null });
  const passed =
    'Have a look\n\nFrom: A <a@example.test>\nSent: Sunday\nTo: Mona\nSubject: Order\n\nThe order.';
  expect(parts(passed, 'FW: Order')).toEqual({ fresh: passed, earlier: null });
  expect(parts(passed, 'RE: FW: Order').fresh).toBe('Have a look');
  expect(['Re: RE: Blue', 'رد: Blue', 'Re[2]: Blue', 'Fwd: Blue', 'Really: Blue'].map(withoutRe)).toEqual([
    'Blue',
    'Blue',
    'Blue',
    'Fwd: Blue',
    'Really: Blue',
  ]);
});

test('PH-B05a · the code of a letter becomes words with honest links, and nothing in it runs or calls home', () => {
  const read = (html: string) => readHtml(html).text;
  expect(
    read(`<html><head><title>No</title><style>p{color:red}</style></head><body onload="steal()">
      <!-- hidden --><script>alert(1)</script>
      <div style="display:none">Preview <div>line</div></div>
      <p>Caf&eacute; &amp; more&nbsp;&#8364;5 &lt;b&gt;</p><p>Two<br>lines</p>
      <ul><li>one</li><li>two</li></ul>
      <table><tr><td>Size</td><td>Large</td></tr><tr><td>Colour</td><td>Blue</td></tr></table></body></html>`),
  ).toBe('Café & more €5 <b>\n\nTwo\nlines\n\n• one\n• two\n\nSize Large\nColour Blue');
  expect(
    read(
      '<p class=MsoNormal>One<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoNormal>Two</p>',
    ),
  ).toBe('One\n\nTwo');
  expect(
    read(`<a href="https://pay.example.test/x">Your bank</a>, <a href="https://shop.example.test/">shop.example.test</a>,
      <a href="javascript:alert(1)">press</a>, <a href="mailto:a@example.test">a@example.test</a>,
      <a href='https://shop.example.test/logo'><img src="https://spy.example.test/open.png" alt="Our shop"></a>`),
  ).toBe(
    'Your bank (https://pay.example.test/x), https://shop.example.test/, press, a@example.test, Our shop (https://shop.example.test/logo)',
  );
  expect(read('A \u202egnp.exe\u202c <b>1 < 2</b> <pre>a  b\n c</pre>')).toBe('A gnp.exe 1 < 2\n\na  b\n c');
  expect(readHtml('<img src="https://spy.example.test/open.png">').pictures).toEqual([]);
  // Letters made to be slow, broken in the middle or never closed.
  const started = Date.now();
  for (const evil of ['<a "', '<', '<!--', '<style>', ' ', '&#', '<a href=x>y', '<td>', '<div style="']) {
    readHtml(evil.repeat(1_000_000 / evil.length));
    splitQuoted(readPlain(`${evil.repeat(1_000_000 / evil.length)}\nx`));
  }
  splitQuoted(readPlain('On 1:00 x\n'.repeat(100_000)));
  expect(Date.now() - started).toBeLessThan(8000);

  expect(linkParts('See https://shop.example.test/a_(b), or (https://shop.example.test/c). Bye')).toEqual([
    { text: 'See ' },
    { text: 'https://shop.example.test/a_(b)', href: 'https://shop.example.test/a_(b)' },
    { text: ', or (' },
    { text: 'https://shop.example.test/c', href: 'https://shop.example.test/c' },
    { text: '). Bye' },
  ]);
  expect(linkParts('javascript:alert(1) and shop.example.test')).toHaveLength(1);
});

test('PH-B05a · files and pictures come out of an email and go into one', async () => {
  const at = await mailShop('Papers shop');
  const shown = live.server.addPicture('front.png', png);
  const quoted = live.server.addPicture('old.png', png);
  await at.writes({
    subject: 'Photos',
    html: `<div>The front:<br><img src="${shown}" width="600"><br>and the papers. <img src="https://spy.example.test/o.png" width="50" height="50"><img src="${live.server.url}/api/v1/accounts/${at.account}/inboxes" width="600"></div><div>On Sun, 20 Dec 2026 at 10:00, Papers shop &lt;${at.address}&gt; wrote:</div><blockquote><img src="${quoted}" width="600"></blockquote>`,
    files: [{ ...live.server.addFile('papers.pdf', Buffer.from('%PDF-1.7 synthetic')), file_type: 'file' }],
  });
  for (let round = 0; round < 3; round++) {
    await live.work(1);
    await live.now(at.workspace);
  }
  const { conversation, messages } = await at.only();
  expect(messages[0].text).toBe('The front:\n\nand the papers.');
  expect(messages[0].files.map(({ name, media_type, ready }) => [name, media_type, ready]).sort()).toEqual([
    ['front.png', 'image/png', true],
    ['papers.pdf', 'application/pdf', true],
  ]);

  const send = (name: string) =>
    uploadAttachment(
      new Request('http://127.0.0.1/up', { method: 'POST', body: png, headers: { 'x-file-name': name } }),
      at.owner.id,
      at.workspace,
      conversation.id,
    );
  const files = [await send('offer.png'), await send('map.png')].map(({ id }) => id);
  const message = await at.answers('Both are here.', { files, cc: ['partner@example.test'] });
  expect(await live.state(at, message)).toEqual({ state: 'sent', failure: null });
  expect(live.server.letters.at(-1)).toMatchObject({
    to: at.writer.email,
    cc: ['partner@example.test'],
    files: ['offer.png', 'map.png'],
  });
  expect(live.server.letters.at(-1)!.html).toContain('Both are here.');

  // The message server drops the code of a letter without words, and the name and signature would go with it.
  const bare = await at.answers('', { files: [(await send('last.png')).id] });
  expect(live.server.letters.at(-1)).toMatchObject({ files: ['last.png'] });
  for (const line of ['Papers shop owner', 'Papers shop</div>'])
    expect(live.server.letters.at(-1)!.html).toContain(line);
  expect((await at.only()).messages.find(({ id }) => id === bare)!.text).toBe('');
});

test('PH-B05a · a reply stays in its thread and carries the name of the person and of the business', async () => {
  const at = await mailShop('Named shop');
  const { message } = await at.writes({
    subject: 'Re: Blue bicycle',
    cc: ['Partner@Example.test'],
    text: 'Is it here?',
  });
  const agent = await live.colleague(at, 'Rana Agent');
  const { conversation } = await at.only();
  await actWorkspace(at.owner, at.workspace, {
    action: 'assign',
    conversation: conversation.id,
    member: agent.id,
    note: 'Better placed to help',
  });
  await at.answers(
    'Yes & "ready":\n\nhttps://shop.example.test/a?b=1&c=2\nنعم <جاهزة>',
    { cc: ['PARTNER@example.test', at.address, at.writer.email] },
    agent,
  );
  const letter = live.server.letters.at(-1)!;
  expect(letter).toMatchObject({
    from: `Named shop <${at.address}>`,
    to: at.writer.email,
    cc: ['partner@example.test'],
    subject: 'Re: Blue bicycle',
    answers: message.source_id,
  });
  expect(letter.html).toBe(
    [
      '<div dir="ltr">Yes &#38; &#34;ready&#34;:</div>',
      '<div dir="ltr"><br></div>',
      '<div dir="ltr"><a href="https://shop.example.test/a?b=1&#38;c=2">https://shop.example.test/a?b=1&#38;c=2</a></div>',
      '<div dir="rtl">نعم &#60;جاهزة&#62;</div>',
      '<div dir="rtl"><br></div>',
      '<div dir="ltr">Rana Agent</div>',
      '<div dir="ltr">Named shop</div>',
    ].join('\n'),
  );
  // The screen keeps what was written, and who has a copy.
  expect((await at.only()).messages.at(-1)).toMatchObject({
    author: 'Rana Agent',
    mail: { others: ['partner@example.test'], earlier: null },
  });

  const [{ id }] = (await settings(at)).channels.filter(({ kind }) => kind === 'email');
  await settings(at, {
    action: 'channel',
    id,
    name: 'Shop mail',
    team: null,
    signature: 'Open 9 to 5\nhttps://shop.example.test',
  });
  await at.answers('One more thing', {}, agent);
  expect(live.server.letters.at(-1)!.html).toMatch(
    /Rana Agent<\/div>\n<div dir="ltr">Open 9 to 5<\/div>\n<div dir="ltr"><a href="https:\/\/shop\.example\.test\/">/,
  );
  expect((await at.only()).mail!.signature).toBe('Open 9 to 5\nhttps://shop.example.test');

  // An email without a subject still gets one that says who writes.
  const quiet = await mailShop('Quiet shop');
  await quiet.writes({ text: 'Hello' });
  await quiet.answers('Hello to you');
  expect(live.server.letters.at(-1)!.subject).toBe('Re: Quiet shop');
});

test('PH-B05a · copies go only where somebody asked, only by email, and a repeat cannot change them', async () => {
  const at = await mailShop('Copies shop');
  await at.writes({ subject: 'Order', cc: ['partner@example.test'], text: 'Hello' });
  await at.answers('Only for you');
  expect(live.server.letters.at(-1)!.cc).toEqual([]);

  const { conversation, latest } = await at.only();
  const once = {
    action: 'reply' as const,
    conversation: conversation.id,
    text: 'For both',
    lastMessage: latest,
    request: crypto.randomUUID(),
    cc: ['partner@example.test'],
  };
  const send = async (change: object = {}) => act(at.owner, at.workspace, { ...once, ...change });
  const { id } = (await send()) as { id: string };
  expect(await send()).toEqual({ id });
  await expect(send({ cc: [] })).rejects.toMatchObject({ status: 409, code: 'changed' });
  await expect(send({ request: crypto.randomUUID(), cc: ['nobody'] })).rejects.toThrow();
  await live.work();
  expect(live.server.letters.filter(({ html }) => html.includes('For both'))).toHaveLength(1);

  // Nobody is left out of a long list without a word.
  expect((await at.only()).mail).toMatchObject({ copies: ['partner@example.test'], more: false });
  const crowd = Array.from({ length: 12 }, (_, index) => `guest-${index}@example.test`);
  await at.writes({ subject: 'Re: Order', cc: crowd, text: 'Everybody is here now' });
  expect((await at.only()).mail).toMatchObject({ copies: crowd.slice(0, 10), more: true });

  await at.deliver((await at.says('Hello from my phone')).event);
  const phone = (await readAll(at.owner.id, at.workspace)).find(
    (record) => record.conversation.kind === 'whatsapp',
  )!;
  expect(phone.mail).toBeNull();
  expect(phone.messages[0].mail).toBeNull();
  await expect(
    send({
      conversation: phone.conversation.id,
      lastMessage: phone.latest,
      request: crypto.randomUUID(),
    }),
  ).rejects.toMatchObject({ code: 'copiesOnlyByEmail' });
});

test('PH-B05a · an email that is refused says why, also when the report was lost', async () => {
  const at = await mailShop('Refused shop');
  await at.writes({ subject: 'Order', text: 'Hello' });
  const first = await at.answers('First try');
  await at.reports('First try', {
    status: 'failed',
    content_attributes: {
      ...live.server.messages.at(-1)!.content_attributes,
      external_error: '535 5.7.8 Username and Password not accepted',
    },
  });
  expect(await live.state(at, first)).toEqual({ state: 'failed', failure: 'mailSignIn' });
  // Once the password is right the same letter goes, with the same copies.
  await actWorkspace(at.owner, at.workspace, { action: 'delivery', message: first, step: 'resend' });
  await live.work();
  expect(await live.state(at, first)).toEqual({ state: 'sent', failure: null });

  const second = await at.answers('Second try');
  const message = live.server.messages.findLast(({ content }) => content === 'Second try')!;
  Object.assign(message, {
    status: 'failed',
    content_attributes: { ...message.content_attributes, external_error: 'Net::ReadTimeout' },
  });
  live.server.chat(at.account, at.mailbox.id, at.writer).updated_at = 0;
  await asOwner("update messages set attempted_at=now()-interval '125 seconds' where id=$1", [second]);
  await at.again();
  expect(await live.state(at, second)).toEqual({ state: 'failed', failure: 'mailNoAnswer' });

  const reasons = [
    ['550 5.1.1 <a@example.test>: Recipient address rejected: User unknown', 'mailNobody'],
    ['550 5.4.5 Daily user sending limit exceeded', 'mailLimit'],
    ['552 5.3.4 Message size exceeds fixed limit', 'mailTooBig'],
    ['554 5.7.1 Message rejected as spam by policy', 'mailBlocked'],
    ['getaddrinfo: Name or service not known', 'mailNoAnswer'],
    ['550 5.7.60 SMTP; Client does not have permissions to send as this sender', 'mailSignIn'],
    ['Something else', 'refused'],
  ];
  expect(reasons.map(([detail]) => mailFailure(detail))).toEqual(reasons.map(([, reason]) => reason));
  const back = [
    ["Address not found. Your message wasn't delivered because the address couldn't be found", 'mailNobody'],
    ['Host or domain name not found. Name service error for name=example.test', 'mailDomain'],
    ['host mx.example.test said: 550 5.1.1 user not found', 'mailNobody'],
    ['452 4.2.2 The email account that you tried to reach is over quota', 'mailFull'],
    ["The recipient's mailbox is full", 'mailFull'],
    ['550 5.7.26 Unauthenticated email is not accepted due to domain policy', 'mailBlocked'],
    ['Reasons unknown', 'mailReturned'],
  ];
  expect(back.map(([detail]) => mailFailure(detail, true))).toEqual(back.map(([, reason]) => reason));
});

test('PH-B05a · a letter that comes back marks the one it was, and no customer called mail server appears', async () => {
  const at = await mailShop('Bounce shop');
  await at.writes({ subject: 'Order', cc: ['partner@example.test'], text: 'Hello' });
  const sent = await at.answers('On its way', { cc: ['partner@example.test'] });
  expect(await waiting(at)).toBe(0);
  const daemon = { id: 77001, name: 'Mail Delivery Subsystem', email: 'mailer-daemon@example.test' };
  const [out] = live.server.messages.filter(({ content }) => content === 'On its way');
  const bounce = {
    subject: 'Undelivered Mail Returned to Sender',
    from: daemon.email,
    auto: true,
    answers: [out.source_id],
    text: `This is the mail system.\n\n<${at.writer.email}>: host mx.example.test said: 550 5.1.1 User unknown`,
  };
  const only = await at.writes(
    { ...bounce, text: bounce.text.replace(at.writer.email, 'partner@example.test') },
    'cc',
    daemon,
  );
  expect(await live.state(at, sent)).toEqual({ state: 'sent', failure: null });
  expect((await at.only()).messages.at(-1)!.mail).toMatchObject({
    missed: ['partner@example.test'],
    returned: false,
  });

  // By now the message server has said under which name the letter left.
  await at.reports('On its way', {});
  await at.writes(bounce, 'main', daemon);
  await at.again();
  await at.again();
  expect(only.chat.contact).toBe(daemon);
  expect(await live.state(at, sent)).toEqual({ state: 'failed', failure: 'mailNobody' });
  const { conversation, messages } = await at.only();
  expect(messages.map(({ text }) => text)).toEqual(['Hello', 'On its way']);
  expect(messages[1].mail).toMatchObject({ returned: true });
  expect(
    await live.query(
      at.workspace,
      "select user_id from notifications where kind='failed' and message_id=$1",
      [sent],
    ),
  ).toEqual([{ user_id: at.owner.id }]);
  // The customer never got an answer, so the chat waits again. The message server would not send it a second time.
  expect(await waiting(at)).toBe(1);
  await expect(
    actWorkspace(at.owner, at.workspace, { action: 'delivery', message: sent, step: 'resend' }),
  ).rejects.toMatchObject({ status: 409, code: 'cameBack' });
  // A late word from the message server that the letter left does not hide the reason.
  await at.reports('On its way', { status: 'sent' });
  expect(await live.state(at, sent)).toEqual({ state: 'failed', failure: 'mailNobody' });

  // Some mail servers name neither the letter nor its thread, only the address.
  await at.writes({ subject: 'Order', text: 'Still there?' });
  const next = await at.answers('Another');
  await at.writes(
    {
      subject: `Undeliverable: Re: Order`,
      from: 'postmaster@example.test',
      html: `<p>Your message to ${at.writer.email} couldn't be delivered.</p><p>The mailbox is full.</p>`,
    },
    'other',
    { id: 77002, name: 'postmaster', email: 'postmaster@example.test' },
  );
  expect(await live.state(at, next)).toEqual({ state: 'failed', failure: 'mailFull' });
  expect(conversation.id).toBe((await at.only()).conversation.id);

  // One letter can fail for the customer and for somebody in copy.
  await at.writes({ subject: 'Order', text: 'And now?' });
  const both = await at.answers('For both', { cc: ['partner@example.test', 'boss@example.test'] });
  await at.writes(
    {
      ...bounce,
      answers: [],
      text: `<${at.writer.email}> and <partner@example.test>: 550 5.1.1 User unknown`,
    },
    'both',
    daemon,
  );
  expect(await live.state(at, both)).toEqual({ state: 'failed', failure: 'mailNobody' });
  expect((await at.only()).messages.find(({ id }) => id === both)!.mail).toMatchObject({
    returned: true,
    missed: ['partner@example.test'],
  });
});

test('PH-B05a · an open chat hears at once that a copy came back', async () => {
  const at = await mailShop('Copy that came back');
  await at.writes({ subject: 'Order', cc: ['partner@example.test'], text: 'Hello' });
  const sent = await at.answers('On its way', { cc: ['partner@example.test'] });
  const { id } = (await at.only()).conversation;
  const heard: LiveUpdate[] = [];
  const stop = await follow(
    at.owner.id,
    at.workspace,
    (update) => heard.push(update),
    () => {},
    10,
  );
  try {
    await at.writes(
      {
        subject: 'Undelivered Mail Returned to Sender',
        from: 'mailer-daemon@example.test',
        auto: true,
        text: '<partner@example.test>: 550 5.1.1 User unknown',
      },
      'cc',
      { id: 77003, name: 'Mail Delivery Subsystem', email: 'mailer-daemon@example.test' },
    );
    expect(await live.state(at, sent)).toEqual({ state: 'sent', failure: null });
    await expect.poll(() => heard.some(({ messages }) => messages.includes(id))).toBe(true);
  } finally {
    stop();
  }
});

test('PH-B05a · an address from which a copy came back is not offered again until it writes itself', async () => {
  const at = await mailShop('Copies that came back');
  const [partner, boss] = ['partner@example.test', 'boss@example.test'];
  await at.writes({ subject: 'Order', cc: [partner, boss], text: 'Hello' });
  await at.answers('On its way', { cc: [partner, boss] });
  expect((await at.only()).mail).toMatchObject({ copies: [partner, boss] });
  const daemon = { id: 77003, name: 'Mail Delivery Subsystem', email: 'mailer-daemon@example.test' };
  await at.writes(
    {
      subject: 'Undelivered Mail Returned to Sender',
      from: daemon.email,
      auto: true,
      answers: [live.server.messages.find(({ content }) => content === 'On its way')!.source_id],
      text: `<${partner}>: host mx.example.test said: 550 5.1.1 User unknown`,
    },
    'cc',
    daemon,
  );
  expect((await at.only()).mail).toMatchObject({ copies: [boss] });
  // The customer goes on writing to it, and somebody who knows better can still send one there.
  await at.writes({ subject: 'Order', cc: [partner, boss], text: 'And when?' });
  expect((await at.only()).mail).toMatchObject({ copies: [boss] });
  await at.answers('Tomorrow', { cc: [partner, boss] });
  await at.writes({ subject: 'Order', from: partner, cc: [boss], text: 'It works again' });
  expect((await at.only()).mail).toMatchObject({ copies: [partner, boss] });
});

test('PH-B05a · a letter from a courier about a parcel that was not delivered is read like any other', async () => {
  const at = await mailShop('Parcel shop');
  await at.writes({ subject: 'Order', text: 'Hello' });
  const sent = await at.answers('It left today');
  const courier = { id: 77004, name: 'Quick Courier', email: 'no-reply@courier.example.test' };
  const parcel = {
    subject: 'Delivery failed: parcel 5512',
    auto: true,
    text: `Nobody opened the door. We wrote to ${at.writer.email} too.`,
  };
  await at.writes(parcel, 'parcel', courier);
  expect(await live.state(at, sent)).toEqual({ state: 'sent', failure: null });
  expect((await at.records()).map(({ contact }) => contact.name).sort()).toEqual([
    'Mona Adel',
    'Quick Courier',
  ]);
  // Neither does a note of absence under a subject with the same words.
  await at.writes({
    subject: 'Automatic reply: Delivery failed',
    auto: true,
    text: 'I am away.',
    answers: ['x'],
  });
  expect(await live.state(at, sent)).toEqual({ state: 'sent', failure: null });
  // A mail server under a name of its own still counts, because it gives the code of the refusal.
  await at.writes(
    { ...parcel, subject: 'Delivery failed', text: `${at.writer.email}: 550 5.1.1 no such user` },
    'refused',
    { id: 77005, name: 'Relay', email: 'relay@example.test' },
  );
  expect(await live.state(at, sent)).toEqual({ state: 'failed', failure: 'mailNobody' });
});

test('PH-B05a · automatic mail asks nobody for an answer, and a real letter beside it still does', async () => {
  const at = await mailShop('Away shop');
  await at.writes({ subject: 'Order', text: 'Hello' });
  await at.answers('Shall I keep it?');
  const { conversation } = await at.only();
  await outreachSettings(
    at.owner.id,
    at.workspace,
    outreachSettingsAction.parse({
      action: 'save-policy',
      policy: open,
    }),
  );
  await act(at.owner, at.workspace, {
    action: 'plan-message',
    conversation: conversation.id,
    due: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    text: 'Any thoughts?',
    request: crypto.randomUUID(),
  });
  await at.writes({
    subject: 'Automatic reply: Order',
    auto: true,
    text: 'I am away. Please stop by later. What is the price?',
  });
  await at.writes({
    subject: 'Delivery delayed: Order',
    from: 'mailer-daemon@example.test',
    text: 'Will retry.',
  });
  const record = await at.only();
  expect(record.messages.slice(-2).map(({ mail }) => mail!.auto)).toEqual([true, true]);
  expect(record.messages.at(-2)!.mail!.subject).toBe('Automatic reply: Order');
  expect(await waiting(at)).toBe(0);
  expect(record.outreach).toMatchObject([{ state: 'scheduled' }]);
  expect(record.conversation.lead!.reasons).not.toContain('askedPrice');

  await at.writes({ subject: 'Re: Order', text: 'I am back. Yes.' });
  expect(await waiting(at)).toBe(1);
  expect((await at.only()).outreach).toMatchObject([{ state: 'stopped' }]);

  // The form on a website writes by itself too, but a customer waits behind it.
  const form = { id: 77003, name: 'Website', email: 'no-reply@forms.example.test' };
  await at.writes({ subject: 'New enquiry', auto: true, text: 'Sam asks for a call.' }, 'form', form);
  expect(await waiting(at)).toBe(2);
});

test('PH-B05a · an absence note is no answer, so a follow-up still leaves, and a mail server is no enquiry', async () => {
  const at = await mailShop('Patient shop');
  await outreachSettings(
    at.owner.id,
    at.workspace,
    outreachSettingsAction.parse({ action: 'save-policy', policy: open }),
  );
  await at.writes({ subject: 'Order', text: 'Hello' });
  await at.answers('Shall I keep it?');
  const { conversation } = await at.only();
  const due = new Date(Date.now() + 86_400_000);
  await act(at.owner, at.workspace, {
    action: 'plan-message',
    conversation: conversation.id,
    due: due.toISOString(),
    text: 'Any thoughts?',
    request: crypto.randomUUID(),
  });
  await at.writes({ subject: 'Automatic reply: Order', auto: true, text: 'I am away until Monday.' });
  const silent = await live.query<{ conversation_id: string }>(at.workspace, candidatesFor('unanswered'));
  expect(silent.map(({ conversation_id }) => conversation_id)).toContain(conversation.id);
  const [{ id }] = (await at.only()).outreach;
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never, due);
  await live.work();
  expect((await at.only()).outreach).toMatchObject([{ state: 'sent' }]);
  expect(live.server.letters.at(-1)!.html).toContain('Any thoughts?');

  const daemon = { id: 77006, name: 'Mail server', email: 'mailer-daemon@example.test' };
  await at.writes({ subject: 'Welcome to your mailbox', text: 'It is ready.' }, 'hello', daemon);
  const today = cairoToday();
  const report = await overview(
    at.owner.id,
    at.workspace,
    reportFilters(
      new URLSearchParams({ from: today.slice(0, 8) + '01', through: today, channel: 'Shop mail' }),
    ),
  );
  expect(report.enquiries).toBe(1);
});

test('PH-B05a · an address can be connected and signed by its owner alone, and carries the name of the business', async () => {
  const at = await mailShop('Signed shop');
  expect(at.mailbox).toMatchObject({ sender_name_type: 'professional', business_name: 'Signed shop' });
  const agent = await live.colleague(at, 'Signing agent');
  const channels = (await settings(at)).channels;
  const mail = channels.find(({ kind }) => kind === 'email')!;
  const phone = channels.find(({ kind }) => kind === 'whatsapp')!;
  const change = { action: 'channel', id: mail.id, name: 'Shop mail', team: null, signature: ' Yours ' };
  await expect(settings(at, change, agent)).rejects.toMatchObject({ status: 403 });
  await expect(settings(at, { ...change, id: phone.id })).rejects.toMatchObject({ code: 'closed' });
  const signed = await settings(at, change);
  expect(signed.channels.find(({ id }) => id === mail.id)!.signature).toBe('Yours');
  const plain = await settings(at, { ...change, signature: undefined });
  expect(plain.channels.find(({ id }) => id === mail.id)!.signature).toBe('Yours');
  const bare = await settings(at, { ...change, signature: '' });
  expect(bare.channels.find(({ id }) => id === mail.id)!.signature).toBeNull();

  await asOwner("update workspaces set sender_name='Signed & Sons' where id=$1", [at.workspace]);
  await at.again();
  expect(at.mailbox.business_name).toBe('Signed & Sons');
  const calls = live.server.requests.length;
  await at.again();
  expect(live.server.requests.slice(calls).filter(({ call }) => call.startsWith('PATCH'))).toEqual([]);
});

test('PH-B05a · connecting a mailbox again changes its password and keeps its chats', async () => {
  const at = await mailShop('Renewed shop');
  const beside = await mailShop('Neighbour shop');
  await at.writes({ subject: 'Order', text: 'Hello' });
  Object.assign(at.mailbox, { reauthorization_required: true });
  await at.again();
  const server = { host: 'mail.example.com', port: 993, user: at.address, password: 'renewed-password' };
  const again = {
    action: 'connect-email',
    name: 'Another name',
    address: at.address,
    incoming: server,
    outgoing: { ...server, port: 465 },
  };
  const before = (await settings(at)).channels.find(({ kind }) => kind === 'email')!;
  expect(before.state).toBe('attention');
  await expect(settings(beside, again)).rejects.toMatchObject({ code: 'channelRefused' });
  const after = (await settings(at, again)).channels.filter(({ kind }) => kind === 'email');
  expect(after).toEqual([{ ...before, state: 'connected' }]);
  expect(at.mailbox.channel).toMatchObject({ imap_password: 'renewed-password', smtp_enable_ssl_tls: true });
  await at.answers('Still the same chat');
  expect(live.server.letters.at(-1)!.subject).toBe('Re: Order');
});

test('PH-B05a · a chat by email is found by its subject and its address, in its own business only', async () => {
  const at = await mailShop('Found shop');
  const beside = await mailShop('Beside shop');
  await at.writes({ subject: 'Blue_bicycle 50%', text: 'Hello' });
  await beside.writes({ subject: 'Blue_bicycle 50%', text: 'Hello' });
  await at.deliver(
    (
      await at.says('Hi', {}, {
        ...at.writer,
        id: 9,
        name: 'Sam',
        phone_number: '+201000000002',
        email: 'typed@example.test',
      } as never)
    ).event,
  );
  const search = async (q: string) =>
    (await listInbox(at.owner.id, at.workspace, inboxFilters(new URLSearchParams({ q })))).rows;
  const found = await search('blue_BICYCLE 50%');
  expect(found).toMatchObject([{ name: 'Mona Adel', channel: 'Shop mail', subject: 'Blue_bicycle 50%' }]);
  expect(await search(at.writer.email)).toHaveLength(1);
  // On any other channel an address is only what somebody typed.
  expect(await search('typed@example.test')).toEqual([]);
  expect(await search('blue-bicycle')).toEqual([]);
});

test('PH-B05a · forgetting a customer takes subjects, addresses and quoted letters along', async () => {
  const at = await mailShop('Forgetful shop');
  await at.writes({
    subject: 'Private matter',
    cc: ['partner@example.test'],
    text: 'Hello\n\n> an older letter from me',
  });
  await at.answers('Noted', { cc: ['partner@example.test'] });
  const { contact } = await at.only();
  await businessData(at.owner.id, at.workspace, dataAction.parse({ action: 'forget', contact: contact.id }));
  await live.work();
  await live.now(at.workspace);
  await live.work();
  const [{ held }] = await live.query<{ held: string }>(
    at.workspace,
    `select (select json_agg(c) from conversations c where channel_id is not null)::text
       ||(select json_agg(m) from messages m where state is not null or external_id is not null)::text held`,
  );
  expect(held).not.toMatch(/Private matter|partner@|an older letter|Noted/);
});

test('PH-B05a · what staff answer on the message server itself shows who got a copy', async () => {
  const at = await mailShop('Outside shop');
  const { chat } = await at.writes({ subject: 'Order', text: 'Hello' });
  const message = live.server.addMessage(chat, {
    content: 'Answered there',
    message_type: 'outgoing',
    sender: { id: 5, type: 'user', name: 'Rana' },
    content_attributes: { cc_emails: ['partner@example.test'] },
  });
  await at.deliver(live.server.event('message_created', chat, message));
  expect((await at.only()).messages.at(-1)).toMatchObject({
    text: 'Answered there',
    author: 'Rana',
    mail: { others: ['partner@example.test'], auto: false },
  });
  const stranger = await person('Mail stranger');
  await expect(readAll(stranger.id, at.workspace)).rejects.toMatchObject({ status: 403 });
});
