'use client';

import { LoadFault } from './load-fault';
import { AnimatePresence } from 'motion/react';
import { type ReactNode, useState } from 'react';
import type { ApprovedLink, LinkList, LinkPurpose } from '../../src/approved-links';
import type { en } from '../language';
import {
  ApprovalLines,
  approvalOf,
  ApprovalState,
  ApprovedRow,
  ChangeFold,
  isOver,
  MoreFields,
  ProductChoice,
  RetireButton,
  useApprove,
  useShelf,
} from './approval';
import { CopyButton } from './copy-field';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useWorkspace } from './session';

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
  const { bar, none, shown } = useShelf(value?.links ?? [], t.linksFind, (link) => [
    link.title,
    link.url,
    link.needs,
    link.product,
  ]);
  const groups = (Object.keys(purposes) as LinkPurpose[])
    .map((purpose) => ({ purpose, links: shown.filter((link) => link.purpose === purpose) }))
    .filter(({ links }) => links.length > 0);
  return (
    <Page title={t.linksTitle} note={t.linksHelp}>
      {error && <LoadFault label={t.linksLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!value.links.length && !value.mayEdit && <Empty icon="link" title={t.linksEmpty} />}
          {value.mayEdit && (
            <Fold key={added} look="primary" icon="plus" label={t.linkAdd} open={!value.links.length}>
              {!value.links.length && <p>{t.linksEmpty}</p>}
              <LinkForm onSaved={() => setAdded((times) => times + 1)} />
            </Fold>
          )}
          {bar}
          {none}
          {groups.map(({ purpose, links }) => (
            <section className="panel approved" key={purpose} aria-label={t[purposes[purpose]]}>
              <h2>{t[purposes[purpose]]}</h2>
              <ul className="lines">
                <AnimatePresence initial={false}>
                  {links.map((link) => (
                    <ApprovedRow key={link.id} over={isOver(link)}>
                      <div className="approved-head">
                        <h3>
                          <bdi>{link.title}</bdi>
                        </h3>
                        <ApprovalState item={link} />
                      </div>
                      <div className="link-line">
                        <a href={link.url} target="_blank" rel="noreferrer">
                          <bdi dir="ltr" className="address">
                            {link.url}
                          </bdi>
                          <Icon name="open" size={18} />
                        </a>
                        <CopyButton value={link.url} name={link.title} look="icon" />
                      </div>
                      {link.needs && <p dir="auto">{fill(t.linkNeedsShown, { needs: link.needs })}</p>}
                      {link.product && (
                        <p className="small">
                          <bdi>{link.product}</bdi>
                        </p>
                      )}
                      <ApprovalLines item={link} />
                      {value.mayEdit && !link.retired_at && (
                        <ChangeFold key={link.version} name={link.title}>
                          <LinkForm link={link}>
                            <RetireButton
                              item={link}
                              name={link.title}
                              detail="linkRetireConfirm"
                              onRetire={() => approve({ action: 'retire', link: link.link_id })}
                            />
                          </LinkForm>
                        </ChangeFold>
                      )}
                    </ApprovedRow>
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          ))}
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
  const { active, submit } = useWorkspace();
  const approve = useApprove(linksPath);
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await approve(
            {
              action: 'save',
              ...(link && { link: link.link_id }),
              purpose: fields.get('purpose'),
              title: fields.get('title'),
              url: String(fields.get('url')).trim(),
              needs: String(fields.get('needs')).trim() || null,
              product: fields.get('product') || null,
              ...approvalOf(fields, active.time_zone),
            },
            onSaved,
          );
        })
      }
    >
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
        {t.linkTitleField}
        <input name="title" dir="auto" required maxLength={200} defaultValue={link?.title} />
      </label>
      <label className="is-short">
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
        {t.linkNeeds}
        <textarea name="needs" dir="auto" rows={2} maxLength={1000} defaultValue={link?.needs ?? ''} />
        <span className="hint">{t.linkNeedsHelp}</span>
      </label>
      <MoreFields item={link} open={!!link?.product_id}>
        <label>
          {t.answerProduct}
          <ProductChoice value={link?.product_id} name={link?.product} />
        </label>
      </MoreFields>
      <div className="row row-apart">
        <Save>{t.saveAnswer}</Save>
        {children}
      </div>
    </form>
  );
}
