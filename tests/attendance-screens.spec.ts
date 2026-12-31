import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import type { Attendance, AttendanceDay, Correction } from '../src/attendance';
import { summarize } from '../src/attendance-math.mjs';
import { checkScreen } from './screens';

test.describe.configure({ mode: 'parallel' });

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
const policy = { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 };

/** One business with its owner and one person on the staff. */
async function business(
  browser: Browser,
  info: TestInfo,
  locale: 'en' | 'ar' = 'en',
  colorScheme: 'light' | 'dark' = 'light',
) {
  const origin = new URL(info.project.use.baseURL!).origin;
  const faults: string[] = [];
  const open = async (storageState?: BrowserContextOptions['storageState']) => {
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme,
      storageState,
    });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page = await context.newPage();
    page.on('pageerror', (error) => faults.push(error.message));
    return page;
  };
  const enter = async (name: string) => {
    const page = await open();
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const email = `shift-${crypto.randomUUID()}@example.test`;
    await post('/api/auth/sign-up/email', { email, name, password: 'shift-screen-password' });
    /** The same person, signed in on one more device. */
    const again = async () => open(await page.context().storageState());
    return { name, page, post, email, again };
  };
  const owner = await enter('Nour Owner');
  const { id } = await owner.post('/api/workspace', {
    action: 'create',
    name: 'Corner bicycles',
    locale,
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  });
  const act = (data: object) => owner.post('/api/workspace', data, id);
  const rep = await enter('Rana Rep');
  const { url } = await act({ action: 'invite', email: rep.email, role: 'agent' });
  await rep.post('/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, id);
  await rep.post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
  return { id, owner, rep, act, faults };
}
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
const phone = { width: 390, height: 844 };
const desk = { width: 1280, height: 800 };
/** The words before the first gap of a text, which is enough to find it on the screen. */
const start = (text: string) => text.split(/[\u2068{]/)[0].trim();
const lengthIn = (locale: string) => (minutes: number) => {
  const part = (value: number, unit: 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit,
      unitDisplay: locale === 'ar' ? 'long' : 'short',
    }).format(value);
  const hours = Math.floor(minutes / 60);
  return new Intl.ListFormat(locale, { type: 'unit', style: 'narrow' }).format([
    ...(hours ? [part(hours, 'hour')] : []),
    part(minutes % 60, 'minute'),
  ]);
};
const figure = (box: Locator, name: string) =>
  box
    .locator('dl.tally > div')
    .filter({ has: box.page().locator('dt', { hasText: name }) })
    .locator('dd')
    .first();

for (const [locale, theme, t] of looks) {
  test(`PH-S1 PH-S8 PH-W3 · one tap each from phone and computer, then a correction and its approval in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const { owner, rep, faults } = await business(browser, info, locale, theme);
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const length = lengthIn(locale);

    // Nobody sees shifts until the owner switches them on.
    await rep.page.goto('/today');
    await expect(rep.page.locator('.tab-sales')).toBeVisible();
    await expect(rep.page.locator('.tab-shift, .shift-strip')).toHaveCount(0);
    await owner.page.goto('/settings/shifts');
    await owner.page.getByRole('checkbox').check();
    await owner.page.getByLabel(t.shiftIdle).fill('10');
    await button(owner.page, t.shiftSave).click();
    await expect(owner.page.locator('.toast').getByText(t.saved, { exact: true })).toBeVisible();
    await expect(owner.page.getByLabel(t.shiftIdle)).toHaveValue('10');
    await checkScreen(owner.page, 'shift-settings', shot);

    // The phone starts it, and the computer of the same person shows it without being touched.
    const { page } = rep;
    await page.setViewportSize(phone);
    await page.reload();
    await expect(page.locator('.tab-sales, .shift-strip')).toHaveCount(2);
    for (const gone of ['.tab-sales', '.shift-strip']) await expect(page.locator(gone)).toBeHidden();
    await button(page, t.more).click();
    await expect(page.locator('#account').getByRole('link', { name: t.sales, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.tab-shift').click();
    await expect(page.getByRole('heading', { level: 1, name: t.shift })).toBeVisible();
    await expect(page.getByRole('heading', { name: t.shiftOff })).toBeVisible();
    const computer = await rep.again();
    await computer.setViewportSize(desk);
    await computer.goto('/inbox');
    const strip = computer.locator('.shift-strip');
    await expect(strip).toContainText(t.shiftOff);
    await button(page, t.shiftStart).click();
    await expect(page.locator('.shift-now h2')).toContainText(start(t.shiftOn));
    await expect(strip).toContainText(start(t.shiftOn));
    await checkScreen(computer, 'inbox-with-strip', shot);

    // The computer takes the break, and the phone comes back from it and ends the shift.
    await computer.setViewportSize(desk);
    await button(strip, t.shiftBreak).focus();
    await computer.keyboard.press('Enter');
    await expect(strip).toContainText(start(t.shiftOnBreak));
    await expect(page.locator('.shift-now h2')).toContainText(start(t.shiftOnBreak));
    await button(page, t.shiftReturn).click();
    await expect(button(page, t.shiftBreak)).toBeVisible();
    await button(page, t.shiftEnd).click();
    await expect(page.getByRole('heading', { name: t.shiftOff })).toBeVisible();
    await expect(strip).toContainText(t.shiftOff);

    // The person sees the whole log, and that the rest is not recorded.
    await page.getByText(t.shiftKept).click();
    for (const line of [
      t.shiftDid_signed_in,
      t.shiftDid_shift_started,
      t.shiftDid_break_started,
      t.shiftDid_break_ended,
      t.shiftDid_shift_ended,
    ])
      await expect(page.locator('ol.lines').getByText(line, { exact: true })).toBeVisible();
    await page.getByText(t.shiftWhat).click();
    await expect(page.getByText(t.shiftWhatNot)).toBeVisible();

    // Started 09:00, broke 13:00 to 13:30, ended 17:00, and none of it was pressed.
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await button(page, t.shiftAsk).click();
    await expect(page.getByLabel(t.shiftAskStart)).toBeFocused();
    await page.getByLabel(t.shiftAskStart).fill(`${day}T09:00`);
    await page.getByLabel(t.shiftAskEnd).fill(`${day}T17:00`);
    const form = page.getByRole('form', { name: t.shiftAsk });
    await form.getByLabel(t.shiftFrom, { exact: true }).fill(`${day}T13:00`);
    await form.getByLabel(t.shiftUntil, { exact: true }).fill(`${day}T18:30`);
    await form.getByLabel(t.shiftAskReason).fill('I forgot to press it. The till shows my first sale.');
    await button(form, t.shiftAskSend).click();
    await expect(page.locator('.toast')).toContainText(t.breakTimes);
    await form.getByLabel(t.shiftUntil, { exact: true }).fill(`${day}T13:30`);
    await button(form, t.shiftAddBreak).click();
    await button(form, fill(t.shiftDropBreak, { number: new Intl.NumberFormat(locale).format(2) })).click();
    await checkScreen(page, 'ask', shot);
    await page.setViewportSize(phone);
    await button(form, t.shiftAskSend).click();
    await expect(page.locator('.toast')).toContainText(t.shiftAsked);
    await expect(page.getByText(t.shiftStillWaiting)).toBeVisible();
    await expect(button(page, t.shiftAsk)).toHaveCount(0);

    // The owner hears of it on Today, compares both and gives a reason.
    const lead = owner.page;
    await lead.goto('/today');
    await lead.locator('.setup-prompt').filter({ hasText: t.shiftToDecide }).click();
    const ask = lead.getByRole('form', { name: 'Rana Rep' });
    await expect(ask).toContainText('I forgot to press it.');
    // Whoever opens My shift instead finds the way from there.
    const teamTab = lead.locator('.tabs a').filter({ hasText: t.shiftTeam });
    await expect(teamTab.locator('.tab-count')).toContainText(new Intl.NumberFormat(locale).format(1));
    await checkScreen(lead, 'team', shot);
    await button(ask, t.shiftApprove).click();
    await expect(ask).toBeVisible();
    await ask.getByLabel(t.shiftDecision).fill('The till agrees');
    await button(ask, t.shiftApprove).focus();
    await lead.keyboard.press('Enter');
    await expect(ask).toHaveCount(0);
    await expect(teamTab.locator('.tab-count')).toHaveCount(0);
    await lead.getByLabel(t.shiftDay).fill(day);
    const row = lead.locator('tbody tr').filter({ hasText: 'Rana Rep' });
    await expect(row).toContainText(length(450));
    await row.getByRole('link', { name: 'Rana Rep' }).click();
    await expect(lead.getByRole('heading', { level: 1 })).toContainText('Rana Rep');
    await expect(lead.getByText('The till agrees')).toBeVisible();
    // Whoever leads reads the hours, and asks for nothing in the person's name.
    await expect(button(lead, t.shiftAsk)).toHaveCount(0);

    // The person sees 7 h 30 min, both sets of times, who decided and why.
    const shift = page.locator('section.section').filter({ hasText: 'The till agrees' });
    await expect(figure(shift, t.shiftNet)).toHaveText(length(450));
    await expect(figure(shift, t.shiftBreaks)).toHaveText(length(30));
    await expect(shift.locator('.facts')).toContainText(t.shiftBefore);
    await expect(shift.locator('.facts')).toContainText(t.shiftAfter);
    await expect(shift).toContainText('Nour Owner');
    await shift.getByText(t.shiftKept).click();
    await expect(shift.getByText(fill(t.shiftSavedAgain, { time: length(450) }))).toBeVisible();
    await expect(shift.getByText(start(t.shiftSaved))).toBeVisible();
    await checkScreen(page, 'my-shift', shot);
    expect(faults).toEqual([]);
  });
}

test('PH-S2 PH-S10 · a computer whose clock is three hours fast changes no recorded time and no wait', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const { id, owner, act, faults } = await business(browser, info);
  await act({ action: 'attendance-policy', policy });
  const { page } = owner;
  await page.setViewportSize(desk);
  await page.addInitScript(() => {
    const real = Date.now;
    Date.now = () => real() + 3 * 3600_000;
  });
  const opened = await page.goto('/today');
  // Nothing on a page could read a place, even if it tried.
  expect(opened!.headers()['permissions-policy']).toContain('geolocation=()');
  // The first customer of a new business wrote twenty minutes before it was made.
  await expect(page.locator('.wait').first()).toHaveText(/^Waiting 2\d minutes$/);
  const strip = page.locator('.shift-strip');
  await button(strip, en.shiftStart).click();
  await expect(strip).toContainText(/[01] min\u2069 worked/);
  const read = async () =>
    (await (
      await page.request.get('/api/attendance', { headers: { 'x-workspace': id } })
    ).json()) as Attendance;
  const [{ shifts }] = (await read()).rows;
  expect(Math.abs(Date.now() - Date.parse(shifts[0].summary.startedAt))).toBeLessThan(60_000);
  const shown = new Intl.DateTimeFormat('en', { timeStyle: 'short', timeZone: 'UTC' });
  await expect(strip).toContainText(shown.format(new Date(shifts[0].summary.startedAt)));
  expect(faults).toEqual([]);
});

test('PH-S3 PH-S4 · the page shows 08:52, 09:00, 13:00 to 13:30 and 17:00 as 7 h 30 min, with the estimate apart', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const { rep, act, faults } = await business(browser, info);
  await act({ action: 'attendance-policy', policy });
  const { page } = rep;
  const at = (time: string) => `2026-03-04T${time}:00.000Z`;
  const events: AttendanceDay['events'] = [
    { kind: 'signed_in', at: at('08:52') },
    { kind: 'shift_started', at: at('09:00') },
    { kind: 'disconnected', at: at('10:05') },
    { kind: 'connected', at: at('10:25') },
    { kind: 'break_started', at: at('13:00') },
    { kind: 'break_ended', at: at('13:30') },
    { kind: 'shift_ended', at: at('17:00') },
  ];
  const summary = summarize(events, [{ from: at('09:00'), until: at('10:05') }], policy);
  const rows: AttendanceDay[] = [
    {
      day: '2026-03-04',
      events,
      shifts: [{ id: 'one', flaggedAt: null, summary, corrections: [], reports: [] }],
    },
  ];
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: { rows, next: null, policy } }));
  await page.goto('/shift');
  const day = page.getByRole('region', { name: /4 Mar 2026|Mar 4, 2026/ });
  await expect(day).toContainText(/9:00 AM.* to .*5:00 PM/);
  await expect(figure(day, en.shiftNet)).toHaveText('7 hr 30 min');
  await expect(figure(day, en.shiftBreaks)).toHaveText('30 min');
  await expect(figure(day, en.shiftLost)).toHaveText('20 min');
  await expect(figure(day, 'Active (estimate)')).toHaveText('1 hr 5 min');
  await day.getByText(en.shiftKept).click();
  await expect(day.locator('li').filter({ hasText: en.shiftDid_signed_in })).toContainText('8:52 AM');
  expect(faults).toEqual([]);
});

for (const [locale, theme, t] of looks)
  test(`PH-S8 · a shift left open asks for its end, and invents none, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const { rep, owner, act, faults } = await business(browser, info, locale, theme);
    await act({ action: 'attendance-policy', policy });
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    const { page } = rep;
    const at = (time: string) => `2026-03-04T${time}:00.000Z`;
    const events: AttendanceDay['events'] = [
      { kind: 'shift_started', at: at('09:00') },
      { kind: 'break_started', at: at('13:00') },
      { kind: 'shift_flagged', at: at('23:00') },
    ];
    const summary = summarize(events, [], { ...policy, now: at('13:20') });
    const refused: Correction = {
      ...{ id: crypto.randomUUID(), shift_id: 'one', user_id: 'rana', person: 'Rana Rep', state: 'refused' },
      ...{ requested_at: at('23:10'), reason: 'I left', decided_by: 'nour', decider: 'Nour Owner' },
      ...{ decided_at: at('23:20'), decision_reason: 'Say when' },
      before: { startedAt: at('09:00'), endedAt: null, breaks: [], onBreakSince: at('13:00') },
      after: { startedAt: at('09:00'), endedAt: at('14:00'), breaks: [] },
    };
    const rows: AttendanceDay[] = [
      {
        day: '2026-03-04',
        events,
        shifts: [
          { id: crypto.randomUUID(), flaggedAt: at('23:00'), summary, corrections: [refused], reports: [] },
        ],
      },
    ];
    // Hours cannot pass here, so the answers are changed on their way. The service has its own test.
    for (const [one, waits] of [
      [page, { forgotten: at('09:00') }],
      [owner.page, { leftOpen: 1 }],
    ] as const)
      await one.route('**/api/workspace*', async (route) => {
        const answer = await route.fetch();
        const body = await answer.json();
        if (body.attendance) Object.assign(body.attendance, waits);
        await route.fulfill({ response: answer, json: body });
      });
    try {
      await page.route('**/api/attendance?*', (route) =>
        route.fulfill({ json: { rows, next: null, policy } }),
      );
      await owner.page.goto('/today');
      await expect(owner.page.locator('.setup-prompt').filter({ hasText: t.shiftLeftOpen })).toBeVisible();

      await page.goto('/today');
      await expect(page.locator('.tab-shift .tab-count')).toBeVisible();
      await page.locator('.setup-prompt').filter({ hasText: t.shiftForgottenYoursHelp }).click();
      await expect(page.getByText(t.shiftForgotten)).toBeVisible();
      // The shift has no recorded end, and neither has the break that ran.
      const recorded = page.locator('.facts dd').first();
      expect((await recorded.innerText()).split(t.shiftNoEnd.split('\u2069')[1])).toHaveLength(3);
      await expect(recorded).not.toContainText(t.shiftNoBreaks);
      await button(page, t.shiftAsk).click();
      await expect(page.getByLabel(t.shiftAskStart)).toHaveValue('2026-03-04T09:00');
      await expect(page.getByLabel(t.shiftAskEnd)).toHaveValue('');
      await expect(page.getByLabel(t.shiftUntil, { exact: true })).toHaveValue('');
      await checkScreen(page, 'left-open', shot);
      expect(faults).toEqual([]);
    } finally {
      // Stop the mocked workspace handlers before the test ends so in-flight polls cannot bleed into later specs.
      await Promise.all(
        [page, owner.page].map(async (one) => {
          await one.unrouteAll({ behavior: 'ignoreErrors' });
          await one.context().close();
        }),
      );
    }
  });

test('PH-S1 PH-S3 PH-S8 · signing out is logged and ends no shift, busy shows to the team, and a refusal says why', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const { owner, rep, act, faults } = await business(browser, info);
  await act({ action: 'attendance-policy', policy });
  const { page } = rep;
  await page.setViewportSize(phone);
  await page.goto('/shift');
  await button(page, en.shiftStart).click();
  await button(page, en.goAway).click();
  await expect(page.getByText(en.awayNow)).toBeVisible();
  const lead = owner.page;
  await lead.goto('/shift/team');
  const row = lead.locator('tbody tr').filter({ hasText: 'Rana Rep' });
  await expect(row).toContainText(en.shiftIs_busy);

  await button(page, en.more).click();
  await expect(page.locator('#account').getByText(en.shiftKeepsRunning)).toBeVisible();
  await page.locator('#account').getByRole('button', { name: en.signOut, exact: true }).click();
  await expect(page.getByLabel(en.password, { exact: true })).toBeVisible();
  await rep.post('/api/auth/sign-in/email', { email: rep.email, password: 'shift-screen-password' });
  await page.goto('/shift');
  await expect(page.locator('.shift-now h2')).toContainText(start(en.shiftOn));
  await button(page, en.comeBack).click();
  await expect(page.getByText(en.availableNow)).toBeVisible();
  await button(page, en.shiftEnd).click();
  await page.getByText(en.shiftKept).click();
  await expect(page.locator('ol.lines li > span:first-child')).toHaveText([
    en.shiftDid_signed_in,
    en.shiftDid_shift_started,
    en.shiftDid_busy,
    en.shiftDid_signed_out,
    en.shiftDid_signed_in,
    en.shiftDid_available,
    en.shiftDid_shift_ended,
    ...[/^App in use/, /^Saved when the shift ended/],
  ]);

  await button(page, en.shiftAsk).click();
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel(en.shiftAskStart).fill(`${day}T09:00`);
  await page.getByLabel(en.shiftAskEnd).fill(`${day}T12:00`);
  await page.getByLabel(en.shiftAskReason).fill('I was at the fair');
  await button(page, en.shiftAskSend).click();
  const ask = lead.getByRole('form', { name: 'Rana Rep' });
  await ask.getByLabel(en.shiftDecision).fill('The fair was last week');
  await button(ask, en.shiftRefuse).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByText(start(en.shiftRefusedBy))).toBeVisible();
  await expect(page.getByText('The fair was last week')).toBeVisible();
  await expect(figure(page.locator('section.section').first(), en.shiftNet)).toHaveText('0 min');
  expect(faults).toEqual([]);
});

test('PH-S8 · a break of a few seconds does not stand in the way of a correction', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const { rep, act, faults } = await business(browser, info);
  await act({ action: 'attendance-policy', policy });
  const { page } = rep;
  const minute = 60_000;
  const start = Math.floor(Date.now() / minute) * minute - 120 * minute;
  const at = (minutes: number, seconds: number) =>
    new Date(start + minutes * minute + seconds * 1000).toISOString();
  const events: AttendanceDay['events'] = [
    { kind: 'shift_started', at: at(0, 5) },
    { kind: 'break_started', at: at(30, 10) },
    { kind: 'break_ended', at: at(30, 40) },
    { kind: 'shift_ended', at: at(60, 30) },
  ];
  const shift = crypto.randomUUID();
  const summary = summarize(events, [], policy);
  const rows: AttendanceDay[] = [
    {
      day: at(0, 0).slice(0, 10),
      events,
      shifts: [{ id: shift, flaggedAt: null, summary, corrections: [], reports: [] }],
    },
  ];
  await page.route('**/api/attendance?*', (route) => route.fulfill({ json: { rows, next: null, policy } }));
  await page.goto('/shift');
  await button(page, en.shiftAsk).click();
  await page.getByLabel(en.shiftAskEnd).fill(at(90, 0).slice(0, 16));
  await page.getByLabel(en.shiftAskReason).fill('I stayed longer');
  const [sent] = await Promise.all([
    page.waitForRequest((request) => request.method() === 'POST' && !!request.postDataJSON()?.reason),
    button(page, en.shiftAskSend).click(),
  ]);
  // Only what was typed changes. The rest keeps the seconds that a field cannot show.
  expect(sent.postDataJSON()).toMatchObject({
    startedAt: at(0, 5),
    endedAt: at(90, 0),
    breaks: [{ from: at(30, 10), until: at(30, 40) }],
  });
  expect(faults).toEqual([]);
});

test('PH-S1 · a business without shifts sees none of it, and switching off asks first', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const { owner, rep, act, faults } = await business(browser, info);
  await rep.page.goto('/shift');
  await expect(rep.page.getByText(en.shiftsOff)).toBeVisible();
  await expect(rep.page.getByRole('link', { name: en.shiftSettings })).toHaveCount(0);
  await owner.page.goto('/shift/team');
  await owner.page.getByRole('main').getByRole('link', { name: en.shiftSettings }).click();
  await act({ action: 'attendance-policy', policy });
  await rep.page.goto('/today');
  await button(rep.page.locator('.shift-strip'), en.shiftStart).click();
  await expect(rep.page.locator('.shift-strip')).toContainText('On shift since');
  await rep.page.goto('/shift/team');
  await expect(rep.page.getByText(en.denied)).toBeVisible();
  await owner.page.reload();
  const use = owner.page.getByRole('checkbox', { name: en.shiftUse });
  await use.uncheck();
  await button(owner.page, en.shiftSave).click();
  await button(owner.page.getByRole('dialog'), en.cancel).click();
  await expect(owner.page.locator('.tab-shift')).toBeVisible();
  await button(owner.page, en.shiftSave).click();
  await button(owner.page.getByRole('dialog'), en.shiftStop).click();
  await expect(owner.page.locator('.tab-shift')).toHaveCount(0);
  await expect(rep.page.locator('.tab-shift')).toHaveCount(0, { timeout: 30_000 });
  expect(faults).toEqual([]);
});
