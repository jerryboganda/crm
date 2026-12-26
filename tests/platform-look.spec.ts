import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { GET as manifest } from '../app/app.webmanifest/route';
import { GET as described } from '../app/api/v1/openapi.json/route';
import { ar, en } from '../app/language';
import { asOwner, nameTurn, operator, person, takesTurns, type User } from './people';
import { unzip } from './unzip';
import { sendMail, sendTrouble } from '../src/mail';
import { objectStore } from '../src/object-store';
import { actConsole } from '../src/operators';
import { forgetLook, platformLook } from '../src/platform-look';
import {
  lookAction,
  operatorLook,
  readPlatformPicture,
  savePlatformPicture,
} from '../src/platform-look-edit';
import { neutralNames } from '../src/platform-names';
import { writeRecords } from '../src/business-file';
import { scoped } from '../src/db';
import { actWorkspace } from '../src/workspace';

// There is one service, so nobody else may rename it meanwhile.
takesTurns(test, nameTurn);
let boss: User;
const named = { en: 'Blue Lantern', ar: 'الفانوس الأزرق' };
const blank = { action: 'save', nameEn: '', nameAr: '', accent: null, support: '' };
const save = (more: object, by = boss) => operatorLook(by, lookAction.parse({ ...blank, ...more }));
const both = { nameEn: named.en, nameAr: named.ar };
const wipe = async () => {
  await asOwner('delete from platform_look');
  forgetLook();
};
const png = (last: number) => Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, last]);
const upload = (bytes: Uint8Array<ArrayBuffer>, square: string | null = null, by = boss) =>
  savePlatformPicture(new Request('http://ignored.test/', { method: 'POST', body: bytes }), by, square);
const inbox = async (work: () => Promise<unknown>) => {
  const before = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  const folder = (process.env.CRM_LOCAL_AUTH_MAIL_DIR = await mkdtemp(join(tmpdir(), 'crm-look-')));
  try {
    await work();
  } finally {
    if (before === undefined) delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
    else process.env.CRM_LOCAL_AUTH_MAIL_DIR = before;
  }
  return Promise.all(
    (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
  );
};

test.beforeAll(async () => {
  boss = await operator('Look operator');
  await wipe();
});
test.afterAll(wipe);

test('PH-W5 · a service nobody has named goes by a neutral name', async () => {
  expect(await platformLook()).toMatchObject({ names: neutralNames, named: false, accent: null, logo: null });
  expect([en.brand, ar.brand]).toEqual([neutralNames.en, neutralNames.ar]);
  const app = await (await manifest(new Request('http://ignored.test/app.webmanifest?lang=ar'))).json();
  expect(app).toMatchObject({ name: neutralNames.ar, short_name: neutralNames.ar });
  expect(app.icons).toHaveLength(4);
});

test('PH-W5 · the name reaches the installed app, the mail, the client API and the file of a business', async () => {
  const saved = await save({ ...both, accent: '#1F6F8B', support: 'help@lantern.test' });
  expect(saved.look).toMatchObject({ names: named, named: true, accent: '#1f6f8b' });
  for (const language of ['en', 'ar'] as const) {
    const address = `http://ignored.test/app.webmanifest?lang=${language}`;
    expect(await (await manifest(new Request(address))).json()).toMatchObject({ name: named[language] });
  }
  expect((await (await described()).json()).info.title).toBe('Blue Lantern client API');

  const letters = await inbox(async () => {
    await sendMail('invitation', 'guest@shop.test', 'https://ignored.test/a', 'Corner bicycles');
    await sendMail('verify-email', 'guest@shop.test', 'https://ignored.test/b');
    // This one leaves while its transaction is open, which must not wait for the name.
    await actConsole(boss, { action: 'approve-owner', email: 'new-owner@shop.test' });
    await sendTrouble('boss@shop.test', 'https://ignored.test/c', { problems: ['disk'], ended: [] });
  });
  const of = (purpose: string) => letters.find((letter) => letter.purpose === purpose);
  // A business still speaks under its own name.
  expect(of('invitation').sender).toBe('Corner bicycles');
  expect(of('verify-email').sender).toBe(named.en);
  for (const purpose of ['invitation', 'verify-email', 'owner-approved']) {
    expect(of(purpose).replyTo).toBe('help@lantern.test');
    for (const word of [named.en, named.ar, 'help@lantern.test']) expect(of(purpose).text).toContain(word);
  }
  // The keeper has no way into the database, so its mail has to do without.
  expect(of('service-trouble').text).toContain('disk');

  const owner = await person('Look shop owner');
  const { id } = (await actWorkspace(owner, '', {
    ...{ action: 'create', name: 'Corner bicycles', locale: 'en', currency: 'GBP' },
    ...{ timeZone: 'UTC', template: 'retail' },
  } as never)) as { id: string };
  const look = await platformLook();
  const { bytes } = await scoped(owner.id, id, (tx) => writeRecords(tx, look));
  expect(unzip(bytes)['README.txt'].toString()).toContain(
    'Made by Blue Lantern. Questions: help@lantern.test',
  );
});

test('PH-W5 · only an operator changes the look, and what does not fit is refused', async () => {
  await save(both);
  const visitor = await person('Curious member');
  await expect(operatorLook(visitor)).rejects.toMatchObject({ status: 403 });
  await expect(save({ nameEn: 'Mine', nameAr: 'لي' }, visitor)).rejects.toMatchObject({ status: 403 });
  await expect(upload(png(1), null, visitor)).rejects.toMatchObject({ status: 403 });
  // The database refuses as well, whatever the app asks.
  await scoped(visitor.id, '', (tx) => tx.query("select save_platform_look('Mine','لي',null,null)"));
  forgetLook();
  expect((await platformLook()).names).toEqual(named);

  await expect(save({ nameEn: 'Only one' })).rejects.toMatchObject({ code: 'platformBothNames' });
  for (const wrong of [{ accent: 'red' }, { support: 'nobody' }, { nameEn: 'x'.repeat(61), nameAr: 'x' }])
    expect(lookAction.safeParse({ ...blank, ...wrong }).success).toBe(false);
  // A name is one line, so it cannot add a line to a mail.
  expect((await save({ nameEn: 'Two\r\nBcc: lines', nameAr: 'سطر' })).look.names.en).toBe('Two Bcc: lines');
  // Without a name the neutral one is back.
  expect((await save({})).look).toMatchObject({ names: neutralNames, named: false });
});

test('PH-W5 · a logo is checked by content, gives the phone its picture, and leaves with both', async () => {
  await expect(upload(new TextEncoder().encode('<svg onload="alert(1)"/>'))).rejects.toMatchObject({
    code: 'logoUnsupported',
  });
  const first = (await upload(png(1))).look;
  expect(new Uint8Array(await (await readPlatformPicture(first.logo!)).arrayBuffer())).toEqual(png(1));
  await expect(upload(Uint8Array.from([255, 216, 255, 224]), first.logo)).rejects.toMatchObject({
    code: 'logoUnsupported',
  });
  const whole = (await upload(png(2), first.logo)).look;
  expect(whole).toMatchObject({ logo: first.logo });
  const { icons } = await (await manifest(new Request('http://ignored.test/app.webmanifest'))).json();
  expect(icons.map(({ src }: { src: string }) => src)).toEqual(Array(2).fill(`/api/look/${whole.icon}`));
  await readPlatformPicture(whole.icon!);

  // A square of an older logo comes too late.
  const second = (await upload(png(3))).look;
  expect(second.icon).toBeNull();
  await expect(upload(png(4), first.logo)).rejects.toMatchObject({ code: 'changed' });
  for (const gone of [first.logo!, whole.icon!]) {
    await expect(readPlatformPicture(gone)).rejects.toMatchObject({ status: 404 });
    await expect(objectStore().get(`platform/${gone}`, 9)).rejects.toThrow();
  }
  // A new name keeps the logo.
  expect((await save(both)).look.logo).toBe(second.logo);
  expect((await operatorLook(boss, { action: 'remove-logo' })).look).toMatchObject({
    ...{ logo: null, icon: null, names: named },
  });
});

test('PH-W5 · the name the product was built under is in no screen, mail or program text', async () => {
  const old = /conversation[ -]?sales|مبيعات المحادثات/i;
  const found: string[] = [];
  for (const folder of ['app', 'src', 'public', 'scripts'])
    for (const file of await readdir(folder, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || /\.(png|woff2?|ico)$/.test(file.name)) continue;
      const path = join(file.parentPath, file.name);
      if (old.test(await readFile(path, 'utf8'))) found.push(path);
    }
  for (const path of ['package.json', 'proxy.ts', 'next.config.ts', 'README.md'])
    if (old.test(await readFile(path, 'utf8').catch(() => ''))) found.push(path);
  expect(found).toEqual([]);
});
