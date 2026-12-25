'use client';

import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import type { Library, LibraryImage } from '../../src/library';
import {
  ApprovalFields,
  ApprovalLines,
  approvalOf,
  ApprovedRow,
  LoadFault,
  RetireButton,
  useApprove,
  usePictureAddress,
} from './approval';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { Refused } from './refused';
import { useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

export const libraryPath = '/api/library';
const largest = 5 * 1024 * 1024;

/** The items a picture shows, as one phrase. */
export function useShown() {
  const t = useText();
  const { locale } = usePreferences();
  return ({ products }: Pick<LibraryImage, 'products'>) => {
    const names = new Intl.ListFormat(locale).format(products.map(({ name }) => `\u2068${name}\u2069`));
    return products.length > 1 ? fill(t.imageCompares, { products: names }) : names;
  };
}

export function PictureLibrary() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const { value, error, retry } = useRecord<Library>(libraryPath);
  const approve = useApprove(libraryPath);
  const address = usePictureAddress();
  const shown = useShown();
  const [added, setAdded] = useState(0);
  const sells = snapshot.products.length > 0;
  return (
    <Page title={t.libraryTitle} note={t.libraryHelp}>
      {error && <LoadFault label={t.libraryLoadError} onRetry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!value.images.length && <p>{t.libraryEmpty}</p>}
          {value.mayEdit &&
            (sells ? (
              <details key={added} open={!value.images.length}>
                <summary>{t.imageAdd}</summary>
                <PictureForm onSaved={() => setAdded((times) => times + 1)} />
              </details>
            ) : (
              <p>
                {t.libraryNoProducts}{' '}
                <Link className="line-link" href="/settings/catalogue">
                  {t.catalogue}
                </Link>
              </p>
            ))}
          <ul className="lines">
            <AnimatePresence initial={false}>
              {value.images.map((image) => (
                <ApprovedRow key={image.id}>
                  <figure className="library-picture">
                    <a className="picture" href={address(image.id)} target="_blank" rel="noreferrer">
                      <img
                        src={address(image.id)}
                        alt={image.caption}
                        width={280}
                        height={200}
                        loading="lazy"
                      />
                    </a>
                    <figcaption className="stack tight">
                      <h2 className="line-title">
                        <bdi>{image.caption}</bdi>
                      </h2>
                      <p className="small">{shown(image)}</p>
                      <ApprovalLines item={image} />
                    </figcaption>
                  </figure>
                  {value.mayEdit && !image.retired_at && (
                    <details key={image.version}>
                      <summary>
                        {t.change}
                        <span className="sr-only">: {image.caption}</span>
                      </summary>
                      <PictureForm image={image}>
                        <RetireButton
                          item={image}
                          name={image.caption}
                          detail="imageRetireConfirm"
                          onRetire={() => approve({ action: 'retire', image: image.asset_id })}
                        />
                      </PictureForm>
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

function PictureForm({
  image,
  onSaved,
  children,
}: {
  image?: LibraryImage;
  onSaved?: () => void;
  children?: ReactNode;
}) {
  const t = useText();
  const { active, snapshot, busy, submit, cache, refresh, notify } = useWorkspace();
  const approve = useApprove(libraryPath);
  const chosen = image?.products ?? [];
  // An item that is no longer sold stays in the list while this picture shows it.
  const offered = [
    ...snapshot.products,
    ...chosen.filter(({ id }) => !snapshot.products.some((product) => product.id === id)),
  ];

  async function upload(file: File, details: object) {
    if (file.size > largest) throw new Error('imageTooLarge');
    const response = await fetch(`${libraryPath}/pictures`, {
      method: 'POST',
      body: file,
      headers: {
        'x-workspace': active.id,
        // A header holds plain letters only, and a caption can be Arabic.
        'x-details': encodeURIComponent(JSON.stringify(details)),
      },
    });
    const result = await response.json().catch(() => ({ error: 'unavailable' }));
    if (!response.ok) throw new Refused(response.status, result);
    cache.set(libraryPath, result);
    await refresh();
    notify('saved');
  }

  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const products = fields.getAll('products');
          if (!products.length) throw new Error('imageProductsNone');
          const file = fields.get('file');
          const details = {
            ...(image && { image: image.asset_id }),
            caption: fields.get('caption'),
            products,
            ...approvalOf(fields, active.time_zone),
          };
          if (file instanceof File && file.size) await upload(file, details);
          else await approve({ action: 'save', ...details });
          onSaved?.();
        })
      }
    >
      <label>
        {image ? t.imageFileNew : t.imageFile}
        <input type="file" name="file" accept="image/jpeg,image/png" required={!image} />
        <span className="hint">{t.imageFileHelp}</span>
      </label>
      <label>
        {t.imageCaption}
        <textarea name="caption" dir="auto" required rows={2} maxLength={300} defaultValue={image?.caption} />
        <span className="hint">{t.imageCaptionHelp}</span>
      </label>
      <fieldset>
        <legend>{t.imageProducts}</legend>
        <p className="hint">{t.imageProductsHelp}</p>
        <div className="library-items">
          {offered.map(({ id, name }) => (
            <label className="toggle" key={id}>
              <input
                type="checkbox"
                name="products"
                value={id}
                defaultChecked={chosen.some((product) => product.id === id)}
              />
              <bdi>{name}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
      <ApprovalFields item={image} />
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.saveAnswer}
        </button>
        {children}
      </div>
    </form>
  );
}
