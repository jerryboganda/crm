'use client';

import { LoadFault } from './load-fault';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import type { Library, LibraryImage } from '../../src/library';
import {
  ApprovalLines,
  approvalOf,
  ApprovalState,
  ApprovedRow,
  ChangeFold,
  isOver,
  MoreFields,
  RetireButton,
  useApprove,
  usePictureAddress,
  useShelf,
} from './approval';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { Refused } from './refused';
import { Save } from './save';
import { useWorkspace } from './session';
import { SearchBox } from './toolbar';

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
  const {
    bar,
    none,
    shown: images,
  } = useShelf(value?.images ?? [], t.imagesFind, (image) => [
    image.caption,
    ...image.products.map(({ name }) => name),
  ]);
  return (
    <Page title={t.libraryTitle} note={t.libraryHelp}>
      {error && <LoadFault label={t.libraryLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {value.mayEdit && sells ? (
            <Fold key={added} look="primary" icon="plus" label={t.imageAdd} open={!value.images.length}>
              {!value.images.length && <p>{t.libraryEmpty}</p>}
              <PictureForm onSaved={() => setAdded((times) => times + 1)} />
            </Fold>
          ) : value.mayEdit ? (
            <Empty
              icon="box"
              title={value.images.length ? t.imageAdd : t.libraryEmpty}
              text={t.libraryNoProducts}
              action={
                <Link className="button primary" href="/settings/catalogue">
                  {t.catalogue}
                </Link>
              }
            />
          ) : (
            !value.images.length && <Empty icon="image" title={t.libraryEmpty} />
          )}
          {bar}
          {none}
          <ul className="lines library-grid">
            <AnimatePresence initial={false}>
              {images.map((image) => (
                <ApprovedRow key={image.id} over={isOver(image)}>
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
                      <ApprovalState item={image} />
                      <p className="small">{shown(image)}</p>
                      <ApprovalLines item={image} />
                    </figcaption>
                  </figure>
                  {value.mayEdit && !image.retired_at && (
                    <ChangeFold key={image.version} name={image.caption}>
                      <PictureForm image={image}>
                        <RetireButton
                          item={image}
                          name={image.caption}
                          detail="imageRetireConfirm"
                          onRetire={() => approve({ action: 'retire', image: image.asset_id })}
                        />
                      </PictureForm>
                    </ChangeFold>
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
  const { active, snapshot, submit, cache, refresh, notify } = useWorkspace();
  const approve = useApprove(libraryPath);
  const [sought, setSought] = useState('');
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
    onSaved?.();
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
          else await approve({ action: 'save', ...details }, onSaved);
        })
      }
    >
      <PictureField label={image ? t.imageFileNew : t.imageFile} required={!image} />
      <label>
        {t.imageCaption}
        <textarea name="caption" dir="auto" required rows={2} maxLength={300} defaultValue={image?.caption} />
        <span className="hint">{t.imageCaptionHelp}</span>
      </label>
      <fieldset>
        <legend>{t.imageProducts}</legend>
        <p className="hint">{t.imageProductsHelp}</p>
        {offered.length >= 8 && (
          <SearchBox
            label={t.imageItemsFind}
            placeholder={t.imageItemsFind}
            value={sought}
            onChange={setSought}
          />
        )}
        <div className="library-items">
          {offered.map(({ id, name }) => (
            // One that the search passes over is only out of sight, so what was ticked is still sent.
            <label
              className="toggle"
              key={id}
              hidden={!name.toLocaleLowerCase().includes(sought.trim().toLocaleLowerCase())}
            >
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
      <MoreFields item={image} />
      <div className="row row-apart">
        <Save>{t.saveAnswer}</Save>
        {children}
      </div>
    </form>
  );
}

/**
 * The file input, as large as a place to drop a picture. The input itself lies over it, so a press, a drop, the
 * keyboard and "required" all work as the browser does them.
 */
function PictureField({ label, required }: { label: string; required: boolean }) {
  const t = useText();
  const [file, setFile] = useState<{ name: string; address: string }>();
  const [over, setOver] = useState(false);
  useEffect(() => () => void (file && URL.revokeObjectURL(file.address)), [file]);
  return (
    <label>
      {label}
      <span className="picture-drop" data-over={over ? '' : undefined} data-full={file ? '' : undefined}>
        {file ? (
          <>
            <img src={file.address} alt="" />
            <bdi className="small">{file.name}</bdi>
          </>
        ) : (
          <>
            <Icon name="upload" />
            <span>
              <strong>{t.imagePick}</strong> <span className="drop-words">{t.imageDrop}</span>
            </span>
          </>
        )}
        <input
          type="file"
          name="file"
          accept="image/jpeg,image/png"
          required={required}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
          onChange={({ currentTarget }) => {
            const chosen = currentTarget.files?.[0];
            setFile(chosen && { name: chosen.name, address: URL.createObjectURL(chosen) });
          }}
        />
      </span>
      <span className="hint">{t.imageFileHelp}</span>
    </label>
  );
}
