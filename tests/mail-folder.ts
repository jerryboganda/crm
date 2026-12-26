import files, { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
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

/** While `work` runs, no letter to `to` can leave. Without `to` none can. */
export async function withoutLetters<Result>(to: string, work: () => Promise<Result>) {
  const { writeFile } = files;
  const put = (write: typeof writeFile) => {
    files.writeFile = write;
    syncBuiltinESMExports();
  };
  put((async (...args: Parameters<typeof writeFile>) => {
    if (String(args[1]).includes(`"to":"${to}`)) throw new Error('No room for this letter');
    return writeFile(...args);
  }) as typeof writeFile);
  try {
    return await work();
  } finally {
    put(writeFile);
  }
}
