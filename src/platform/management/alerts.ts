import { sendsMail } from '../../config.ts';
import { origin, scoped } from '../../db.ts';
import { addressesOf } from '../../identity.ts';
import { sendMail } from '../../mail.ts';
import { asNobody, asOperator } from './common.ts';

let due = 0;

/**
 * Looks for repeated refusals, failing or waiting work, spending over its ceiling and a broken log. An alert stays open
 * while its cause does, and whoever takes the alerts of the service hears of it once.
 */
export async function watchPlatform(clock = Date.now()) {
  if (clock < due) return;
  due = clock + 60_000;
  const { troubles, staff } = await asNobody(async (tx) => ({
    troubles: (
      await tx.query<{ code: string; detail: string }>('select code,detail from platform_troubles()')
    ).rows,
    staff: (await tx.query<{ user_id: string }>('select user_id from operators_to_tell()')).rows,
  }));
  if (!staff.length) return;
  const operator = staff[0].user_id;
  const untold = await asOperator(operator, async (tx) => {
    await tx.query(
      'update platform_alerts set cleared_at=now() where cleared_at is null and code<>all($1::text[])',
      [troubles.map((one) => one.code)],
    );
    for (const { code, detail } of troubles)
      await tx.query(
        `insert into platform_alerts (code,detail) values ($1,$2)
         on conflict (code) do update set detail=excluded.detail,cleared_at=null,
           opened_at=case when platform_alerts.cleared_at is null then platform_alerts.opened_at else now() end,
           told_at=case when platform_alerts.cleared_at is null then platform_alerts.told_at end`,
        [code, detail],
      );
    const { rows } = await tx.query<{ code: string }>(
      'select code from platform_alerts where cleared_at is null and told_at is null',
    );
    return rows.map((row) => row.code);
  });
  if (!untold.length || !sendsMail()) return;
  for (const email of await addressesOf(staff.map((one) => one.user_id)))
    await sendMail('platform-alert', email, `${origin}/operator/assistants`);
  await scoped(operator, '', (tx) =>
    tx.query('update platform_alerts set told_at=now() where code=any($1::text[])', [untold]),
  );
}
