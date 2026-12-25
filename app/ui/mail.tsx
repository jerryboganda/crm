'use client';

import { type ReactNode, useState } from 'react';
import { linkParts, mostCopies } from '../../src/email-text';
import type { ConversationRecord } from '../../src/records';
import type { en } from '../language';
import type { Draft } from './composer';
import { fill, usePreferences, useText } from './preferences';
import { useWorkspace } from './session';

type Mail = NonNullable<ConversationRecord['messages'][number]['mail']>;

/** Why an email did not get through. */
export const mailReasons = {
  mailLimit: 'mailLimit',
  mailSignIn: 'mailSignIn',
  mailNoAnswer: 'mailNoAnswer',
  mailTooBig: 'mailTooBig',
  mailNobody: 'mailNobody',
  mailBlocked: 'mailBlocked',
  mailFull: 'mailFull',
  mailDomain: 'mailDomain',
  mailReturned: 'mailReturned',
} satisfies Record<string, keyof typeof en>;

const complete = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** The addresses in what somebody typed or pasted, or null when one of them is not complete. */
export function addressesIn(typed: string) {
  const found = typed
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter(Boolean);
  return found.every((address) => complete.test(address)) ? found : null;
}

function useNames() {
  const { locale } = usePreferences();
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  return (addresses: string[]) => list.format(addresses.map((address) => `\u2066${address}\u2069`));
}

/** Words of an email. An address in them opens apart from this app and does not tell the other site where from. */
export function MailText({ text }: { text: string }) {
  return (
    <p dir="auto">
      {linkParts(text).map((part, index) =>
        part.href ? (
          <a href={part.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" key={index}>
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </p>
  );
}

/** What only an email has, around its words. */
export function MailMessage({ mail, children }: { mail: Mail; children: ReactNode }) {
  const t = useText();
  const { subject, earlier } = mail;
  return (
    <>
      {subject && (
        <p className="mail-subject">
          <strong dir="auto">{subject}</strong>
        </p>
      )}
      {children}
      {earlier && (
        <details className="mail-earlier">
          <summary>{t.mailEarlier}</summary>
          <MailText text={earlier} />
        </details>
      )}
    </>
  );
}

/** Who else is in the letter, beside its time. */
export function MailFacts({ mail }: { mail: Mail }) {
  const t = useText();
  const names = useNames();
  return (
    <>
      {mail.from && ` · ${fill(t.mailFrom, { address: names([mail.from]) })}`}
      {mail.auto && ` · ${t.mailAuto}`}
      {mail.others.length > 0 && ` · ${fill(t.mailCopyTo, { names: names(mail.others) })}`}
      {mail.missed.length > 0 && (
        <>
          {' · '}
          <strong className="unowned">{fill(t.mailMissed, { names: names(mail.missed) })}</strong>
        </>
      )}
    </>
  );
}

/** What helps after an email came back, after who has its copy all the same. */
export function MailCameBack({ mail }: { mail: Mail }) {
  const t = useText();
  const names = useNames();
  const arrived = mail.others.filter((address) => !mail.missed.includes(address));
  return (
    <>
      {arrived.length > 0 && `${fill(t.mailCopiesWent, { names: names(arrived) })} `}
      {t.mailCameBackHelp}
    </>
  );
}

/** Who gets a copy of the reply, said in one line that opens to change it, with what stands under the reply. */
export function MailCopies({
  mail,
  draft,
  typed,
  onTyped,
}: {
  mail: NonNullable<ConversationRecord['mail']>;
  draft: Draft;
  typed: string;
  onTyped: (typed: string) => void;
}) {
  const t = useText();
  const names = useNames();
  const { snapshot, busy, notify } = useWorkspace();
  const [wrong, setWrong] = useState(false);
  const copies = draft.cc ?? mail.copies;
  const you = snapshot.colleagues.find(({ user_id }) => user_id === snapshot.viewer);

  function add() {
    const found = addressesIn(typed);
    setWrong(!found);
    if (!found?.length) return;
    const all = [...new Set([...copies, ...found])];
    if (all.length > mostCopies) return notify('tooManyCopies');
    draft.copyTo(all);
    onTyped('');
  }
  return (
    <>
      {mail.more && !draft.cc && <p className="notice warning">{t.mailMore}</p>}
      <details className="mail-copies">
        <summary>
          <span>{copies.length ? fill(t.mailCopyTo, { names: names(copies) }) : t.mailNoCopies}</span>
        </summary>
        <div className="stack tight">
          {copies.length > 0 && (
            <ul className="row">
              {copies.map((address) => (
                <li className="attached" key={address}>
                  <bdi dir="ltr">{address}</bdi>
                  <button
                    className="text"
                    type="button"
                    aria-label={fill(t.removeCopy, { address })}
                    onClick={() => draft.copyTo(copies.filter((other) => other !== address))}
                  >
                    {t.remove}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mail-add">
            <label>
              {t.addCopyTo}
              <input
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                dir="ltr"
                maxLength={2000}
                value={typed}
                aria-invalid={wrong || undefined}
                aria-describedby={wrong ? 'copy-wrong' : undefined}
                onChange={(event) => {
                  onTyped(event.target.value);
                  setWrong(false);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  // Enter adds the address here. It must not send the reply.
                  event.preventDefault();
                  add();
                }}
              />
            </label>
            <button type="button" className="quiet" disabled={busy || !typed.trim()} onClick={add}>
              {t.addCopy}
            </button>
          </div>
          {wrong && (
            <p className="notice warning" id="copy-wrong" role="status">
              {t.copyInvalid}
            </p>
          )}
          <div className="small">
            <p className="muted">{t.mailEnds}</p>
            {[you?.name ?? '', ...mail.signature.split('\n')].map((line, index) => (
              <p key={index}>
                <bdi>{line}</bdi>
              </p>
            ))}
          </div>
        </div>
      </details>
    </>
  );
}
