'use client';

import { LoadFault } from './load-fault';
import { useState } from 'react';
import type { LinkList } from '../../src/approved-links';
import type { Library } from '../../src/library';
import { isNow, usePictureAddress } from './approval';
import { linksPath } from './approved-links';
import { useRecord } from './data';
import { Skeleton } from './empty';
import { Icon } from './icons';
import { libraryPath, useShown } from './picture-library';
import { fill, useText } from './preferences';
import { useWorkspace } from './session';

type Uses = {
  onLink: (line: string) => void;
  onPicture: (image: { id: string; caption: string }) => void;
};

/** What a person may put in a reply: the pictures and links that count now, and nothing that has ended. */
export function ApprovedMaterial(uses: Uses) {
  const t = useText();
  const [open, setOpen] = useState(false);
  return (
    <details className="fold is-quiet" onToggle={({ currentTarget }) => setOpen(currentTarget.open)}>
      <summary>
        <Icon name="image" size={20} />
        {t.approvedPick}
      </summary>
      {open && <Material {...uses} />}
    </details>
  );
}

function Material({ onLink, onPicture }: Uses) {
  const t = useText();
  const { busy } = useWorkspace();
  const address = usePictureAddress();
  const shown = useShown();
  const library = useRecord<Library>(libraryPath);
  const links = useRecord<LinkList>(linksPath);
  if (library.error || links.error)
    return (
      <LoadFault
        label={t.approvedPickError}
        onRetry={() => {
          library.retry();
          links.retry();
        }}
      />
    );
  if (!library.value || !links.value) return <Skeleton rows={2} label={t.loading} />;
  const pictures = library.value.images.filter((image) => isNow(image));
  const current = links.value.links.filter((link) => isNow(link));
  if (!pictures.length && !current.length) return <p className="small muted">{t.approvedPickEmpty}</p>;
  return (
    <ul className="lines">
      {pictures.map((image) => (
        <li className="line line-wraps" key={image.id}>
          <span className="library-choice">
            <img src={address(image.id)} alt="" width={64} height={64} loading="lazy" />
            <span className="stack tight">
              <span>
                <bdi>{image.caption}</bdi>
              </span>
              <span className="small muted">{shown(image)}</span>
            </span>
          </span>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            aria-label={`${t.useInReply}: ${image.caption}`}
            onClick={() => onPicture(image)}
          >
            <Icon name="attach" size={20} />
            {t.useInReply}
          </button>
        </li>
      ))}
      {current.map((link) => (
        <li className="line line-wraps" key={link.id}>
          <span className="stack tight">
            <span>
              <bdi>{link.title}</bdi>
            </span>
            <bdi className="small muted address" dir="ltr">
              {link.url}
            </bdi>
            {link.needs && (
              <span className="small muted" dir="auto">
                {fill(t.linkNeedsShown, { needs: link.needs })}
              </span>
            )}
          </span>
          <button
            type="button"
            className="quiet"
            aria-label={`${t.approvedPickLink}: ${link.title}`}
            onClick={() => onLink([`${link.title}: ${link.url}`, link.needs].filter(Boolean).join('\n'))}
          >
            <Icon name="link" size={20} />
            {t.approvedPickLink}
          </button>
        </li>
      ))}
    </ul>
  );
}
