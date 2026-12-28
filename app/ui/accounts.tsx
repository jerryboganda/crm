'use client';

import { useState } from 'react';
import type { Contact, ContactRecord } from '../../src/records';
import { settledStages } from '../stages';
import { CopyButton } from './copy-field';
import { Fold } from './fold';
import { Icon } from './icons';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

type Choice = { id: string; hint: string };

/** Which account on the business's website is this customer. A shared phone number offers a choice and never decides. */
export function LinkedAccounts({
  contact,
  accounts,
  deals,
}: {
  contact: Contact;
  accounts: ContactRecord['accounts'];
  deals: Pick<ContactRecord['opportunities'][number], 'id' | 'name' | 'stage'>[];
}) {
  const t = useText();
  const { active, busy, run, post, refresh, notify, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const readOnly = useReadOnly();
  const [choices, setChoices] = useState<Choice[]>();
  const [address, setAddress] = useState<string>();
  // With one open deal the server knows which one a registration is for. With several, staff say so.
  const open = deals.filter(({ stage }) => !['Lost', ...settledStages].includes(stage));
  const [deal, setDeal] = useState('');
  const request = (account?: string) =>
    void run(async () => {
      const { url } = await post('/api/accounts', {
        action: 'ask',
        contact: contact.id,
        account,
        opportunity: open.some(({ id }) => id === deal) ? deal : undefined,
      });
      setAddress(url);
    });
  return (
    <section aria-label={t.linkedAccounts}>
      <h3>{t.linkedAccounts}</h3>
      {accounts.length === 0 && <p className="muted">{t.noAccounts}</p>}
      {accounts.length > 0 && (
        <ul className="lines">
          {accounts.map((account) => (
            <li key={account.id} className="line">
              <Icon name="link" size={20} />
              <span>
                <bdi>{account.hint ?? t.customerAccount}</bdi>
                <br />
                <span className="small muted">
                  {account.method === 'email' ? t.linkedByEmail : t.linkedBySignIn} ·{' '}
                  {date(account.linked_at)}
                </span>
              </span>
              {!readOnly && (
                <button
                  className="text"
                  disabled={busy}
                  aria-label={`${t.unlinkAccount}: ${account.hint ?? t.customerAccount}`}
                  onClick={() =>
                    void ask({ title: t.unlinkConfirm, confirm: t.unlinkAccount }).then((agreed) => {
                      if (agreed)
                        void run(async () => {
                          await post('/api/accounts', { action: 'unlink', account: account.id });
                          await refresh();
                          notify('saved');
                        });
                    })
                  }
                >
                  {t.unlinkAccount}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <Fold icon="search" label={t.findAccount}>
          <div className="stack">
            {contact.identities.length > 0 && (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  const identity = new FormData(event.currentTarget).get('identity');
                  setAddress(undefined);
                  setChoices(undefined);
                  void run(async () => {
                    const found = await post('/api/accounts', {
                      action: 'find',
                      contact: contact.id,
                      identity,
                    });
                    if (found.linked) {
                      await refresh();
                      notify('accountLinked');
                    } else setChoices(found.choices);
                  });
                }}
              >
                <label>
                  {t.findBy}
                  <select name="identity">
                    {contact.identities.map(({ id, value, verified }) => (
                      <option key={id} value={id}>
                        {value} · {verified ? t.verified : t.unverified}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="quiet" disabled={busy}>
                  {t.findAccount}
                </button>
              </form>
            )}
            {open.length > 1 && (
              <label>
                {t.askForDeal}
                <select
                  value={deal}
                  onChange={(event) => {
                    setDeal(event.target.value);
                    setAddress(undefined);
                  }}
                >
                  <option value="">{t.askNoDeal}</option>
                  {open.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div role="status" className="stack tight">
              {choices?.length === 0 && <p>{t.noAccountFound}</p>}
              {choices && choices.length > 0 && (
                <>
                  <p>{t.accountChoices}</p>
                  <ul className="lines">
                    {choices.map(({ id, hint }) => (
                      <li key={id} className="line line-wraps">
                        <bdi>{hint}</bdi>
                        <button
                          className="quiet"
                          disabled={busy}
                          aria-label={`${t.askSignIn}: ${hint}`}
                          onClick={() => request(id)}
                        >
                          {t.askSignIn}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            {!choices?.length && (
              <button className="quiet" disabled={busy} onClick={() => request()}>
                {t.askSignIn}
              </button>
            )}
            {address && (
              <div className="stack tight">
                <label>
                  {t.signInLink}
                  <input value={address} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
                </label>
                <div>
                  <CopyButton value={address} look="quiet" />
                </div>
              </div>
            )}
          </div>
        </Fold>
      )}
    </section>
  );
}
