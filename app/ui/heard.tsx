'use client';

import type { Heard } from '../../src/records';
import type { en } from '../language';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

const sources: Record<string, keyof typeof en> = {
  facebook: 'sourceFacebook',
  instagram: 'sourceInstagram',
  tiktok: 'sourceTiktok',
  google: 'sourceGoogle',
  friend: 'sourceFriend',
  website: 'sourceWebsite',
  other: 'sourceOther',
};
const known: Record<string, keyof typeof en> = { ...sources, meta: 'sourceMeta' };
const proof: Record<Heard['evidence'], keyof typeof en> = {
  platform: 'heardPlatform',
  link: 'heardLink',
  told: 'heardTold',
};

/** Where the customer came from, and how sure that is. */
export function HowTheyFoundUs({ heard, conversation }: { heard: Heard[]; conversation?: string }) {
  const t = useText();
  const { active, busy, submit, write } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  return (
    <section aria-label={t.heardTitle}>
      <h3>{t.heardTitle}</h3>
      {heard.length === 0 && <p className="muted">{t.heardNothing}</p>}
      {heard.length > 0 && (
        <ul className="lines">
          {heard.map((visit) => (
            <li key={visit.id} className="line">
              <span>
                <strong dir="auto">{known[visit.source] ? t[known[visit.source]] : visit.source}</strong>
                {visit.campaign && <span dir="auto"> · {visit.campaign}</span>}
                <br />
                <span className="small muted">
                  {t[proof[visit.evidence]]} · {date(visit.at)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {conversation && !readOnly && (
        <details key={heard.length}>
          <summary>{t.heardAsk}</summary>
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, (fields) =>
                write({
                  action: 'heard-from',
                  conversation,
                  source: fields.get('source'),
                  campaign: String(fields.get('campaign')).trim() || undefined,
                }),
              )
            }
          >
            <label>
              {t.heardWhere}
              <select name="source">
                {Object.entries(sources).map(([source, label]) => (
                  <option key={source} value={source}>
                    {t[label]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.heardCampaign}
              <input name="campaign" maxLength={200} dir="auto" />
            </label>
            <button className="quiet" disabled={busy}>
              {t.heardAsk}
            </button>
          </form>
        </details>
      )}
    </section>
  );
}
