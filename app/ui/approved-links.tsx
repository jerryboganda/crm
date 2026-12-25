'use client';

import { AnimatePresence } from 'motion/react';
import { type ReactNode, useState } from 'react';
import type { ApprovedLink, LinkList, LinkPurpose } from '../../src/approved-links';
import type { en } from '../language';
import {
  ApprovalFields,
  ApprovalLines,
  approvalOf,
  ApprovedRow,
  LoadFault,
  ProductChoice,
  RetireButton,
  useApprove,
} from './approval';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

export const linksPath = '/api/links';
const purposes: Record<LinkPurpose, keyof typeof en> = {
  level: 'linkLevel',
  account: 'linkAccount',
  other: 'linkOther',
};

export function ApprovedLinks() {
  const t = useText();
  const { value, error, retry } = useRecord<LinkList>(linksPath);
  const approve = useApprove(linksPath);
  const [added, setAdded] = useState(0);
  return (
    <Page title={t.linksTitle} note={t.linksHelp}>
      {error && <LoadFault label={t.linksLoadError} onRetry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!value.links.length && <p>{t.linksEmpty}</p>}
          {value.mayEdit && (
            <details key={added} open={!value.links.length}>
              <summary>{t.linkAdd}</summary>
              <LinkForm onSaved={() => setAdded((times) => times + 1)} />
            </details>
          )}
          <ul className="lines">
            <AnimatePresence initial={false}>
              {value.links.map((link) => (
                <ApprovedRow key={link.id}>
                  <h2 className="line-title">
                    <bdi>{link.title}</bdi>
                  </h2>
                  <p className="small">
                    {t[purposes[link.purpose]]}
                    {link.product && (
                      <>
                        {' · '}
                        <bdi>{link.product}</bdi>
                      </>
                    )}
                  </p>
                  <p>
                    <a href={link.url} target="_blank" rel="noreferrer" dir="ltr" className="address">
                      {link.url}
                    </a>
                  </p>
                  {link.needs && <p dir="auto">{fill(t.linkNeedsShown, { needs: link.needs })}</p>}
                  <ApprovalLines item={link} />
                  {value.mayEdit && !link.retired_at && (
                    <details key={link.version}>
                      <summary>
                        {t.change}
                        <span className="sr-only">: {link.title}</span>
                      </summary>
                      <LinkForm link={link}>
                        <RetireButton
                          item={link}
                          name={link.title}
                          detail="linkRetireConfirm"
                          onRetire={() => approve({ action: 'retire', link: link.link_id })}
                        />
                      </LinkForm>
                    </details>
                  )}
                </ApprovedRow>
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </Page>
  );
}

function LinkForm({
  link,
  onSaved,
  children,
}: {
  link?: ApprovedLink;
  onSaved?: () => void;
  children?: ReactNode;
}) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const approve = useApprove(linksPath);
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await approve({
            action: 'save',
            ...(link && { link: link.link_id }),
            purpose: fields.get('purpose'),
            title: fields.get('title'),
            url: String(fields.get('url')).trim(),
            needs: String(fields.get('needs')).trim() || null,
            product: fields.get('product') || null,
            ...approvalOf(fields, active.time_zone),
          });
          onSaved?.();
        })
      }
    >
      <div className="fields">
        <label>
          {t.linkPurpose}
          <select name="purpose" defaultValue={link?.purpose ?? 'level'}>
            {(Object.keys(purposes) as LinkPurpose[]).map((purpose) => (
              <option key={purpose} value={purpose}>
                {t[purposes[purpose]]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.answerProduct}
          <ProductChoice value={link?.product_id} name={link?.product} />
        </label>
      </div>
      <label>
        {t.linkTitleField}
        <input name="title" dir="auto" required maxLength={200} defaultValue={link?.title} />
      </label>
      <label>
        {t.linkAddress}
        <input
          name="url"
          type="url"
          dir="ltr"
          required
          maxLength={500}
          pattern="https://.+"
          placeholder="https://"
          defaultValue={link?.url}
        />
      </label>
      <label>
        {t.linkNeeds}
        <textarea name="needs" dir="auto" rows={2} maxLength={1000} defaultValue={link?.needs ?? ''} />
        <span className="hint">{t.linkNeedsHelp}</span>
      </label>
      <ApprovalFields item={link} />
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.saveAnswer}
        </button>
        {children}
      </div>
    </form>
  );
}
