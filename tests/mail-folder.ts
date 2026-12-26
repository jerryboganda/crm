import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Mail = { purpose: string; to: string; subject: string; text: string };

/** Every letter that this test process would have sent, oldest first within one reading. */
export async function mailFolder() {
  process.env.CRM_LOCAL_AUTH_MAIL_DIR ||= await mkdtemp(join(tmpdir(), 'crm-letters-'));
  const folder = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  return async (to: string): Promise<Mail[]> =>
    (
      await Promise.all(
        (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
      )
    ).filter((mail) => mail.to === to);
}
