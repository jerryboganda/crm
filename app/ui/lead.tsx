'use client';

import type { ConversationRecord } from '../../src/records';
import type { Lead, LeadReason, Priority } from '../../src/leads';
import type { en } from '../language';
import { Fold } from './fold';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useWorkspace } from './session';
import { useReadOnly } from './support';

type Label = keyof typeof en;

export const priorityLabels: Record<Priority, Label> = {
  high: 'leadHigh',
  normal: 'leadNormal',
  low: 'leadLow',
};
const reasonLabels: Record<LeadReason, Label> = {
  waiting: 'leadWaiting',
  checkoutOpened: 'leadCheckoutOpened',
  linkSent: 'leadLinkSent',
  offerSent: 'leadOfferSent',
  askedPrice: 'leadAskedPrice',
  interested: 'leadInterested',
  wroteToday: 'leadWroteToday',
  wroteLately: 'leadWroteLately',
  quiet: 'leadQuiet',
};

/** Why a chat stands where it does. A person's own decision replaces the signs. */
export function useLeadReasons() {
  const t = useText();
  const { locale } = usePreferences();
  return (lead: Lead) => {
    if (lead.set_by)
      return [fill(t.leadSetBy, { by: lead.set_by }), lead.set_reason && `\u2068${lead.set_reason}\u2069`]
        .filter(Boolean)
        .join(': ');
    if (!lead.reasons.length) return t.leadNoSigns;
    return new Intl.ListFormat(locale, { type: 'conjunction' }).format(
      lead.reasons.map((reason) => t[reasonLabels[reason]]),
    );
  };
}

export function LeadPriority({ record }: { record: ConversationRecord }) {
  const t = useText();
  const { busy, submit, run, write } = useWorkspace();
  const readOnly = useReadOnly();
  const reasons = useLeadReasons();
  const { id, lead } = record.conversation;
  if (!lead) return null;
  return (
    <section aria-label={t.leadTitle}>
      <h3>{t.leadTitle}</h3>
      <p>
        <strong className={lead.priority === 'high' ? 'unowned' : undefined}>
          {t[priorityLabels[lead.priority]]}
        </strong>
        <br />
        <span className="small muted" dir="auto">
          {reasons(lead)}
        </span>
      </p>
      {!readOnly && (
        <Fold key={`${lead.priority}:${lead.set_by}`} label={t.leadChange} icon="edit" look="text">
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, async (fields) => {
                const reason = String(fields.get('reason')).trim();
                await write({
                  action: 'priority',
                  conversation: id,
                  priority: fields.get('priority'),
                  ...(reason && { reason }),
                });
              })
            }
          >
            <label>
              {t.leadTitle}
              <select name="priority" defaultValue={lead.priority}>
                {(Object.keys(priorityLabels) as Priority[]).map((name) => (
                  <option key={name} value={name}>
                    {t[priorityLabels[name]]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.leadWhy}
              <input name="reason" dir="auto" maxLength={200} defaultValue={lead.set_reason ?? ''} />
            </label>
            <div className="row">
              <Save className="quiet">{t.leadSave}</Save>
              {lead.set_by && (
                <button
                  type="button"
                  className="text"
                  disabled={busy}
                  onClick={() =>
                    void run(() => write({ action: 'priority', conversation: id, priority: null }))
                  }
                >
                  {t.leadAuto}
                </button>
              )}
            </div>
          </form>
        </Fold>
      )}
    </section>
  );
}
