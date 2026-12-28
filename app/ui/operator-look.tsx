'use client';

import * as m from 'motion/react-m';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { accentTokens } from '../../src/accent';
import type { OperatorLook as View } from '../../src/platform-look-edit';
import { standardAccent } from '../../src/platform-names';
import { Preview } from './branding';
import { ConsoleFrame } from './console-frame';
import { Skeleton } from './empty';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useSession } from './session';

const logoLimit = 512 * 1024;
const side = 512;

/** Draws the logo on a white square with room around it, because phones cut the corners off. */
async function square(file: File) {
  const picture = await createImageBitmap(file);
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, side, side);
  const scale = (side * 0.62) / Math.max(picture.width, picture.height);
  const [width, height] = [picture.width * scale, picture.height * scale];
  pen.drawImage(picture, (side - width) / 2, (side - height) / 2, width, height);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('unavailable'))), 'image/png'),
  );
}

async function send(picture: Blob, madeFrom?: string): Promise<View> {
  const response = await fetch(`/api/operator/look/picture${madeFrom ? `?square=${madeFrom}` : ''}`, {
    method: 'POST',
    body: picture,
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

export function OperatorLook() {
  const t = useText();
  const router = useRouter();
  const { notify, run, post } = useSession();
  const [seen, setSeen] = useState<View>();
  const [failed, setFailed] = useState<'operatorDenied' | 'platformLookError'>();
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/operator/look', { cache: 'no-store' });
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'platformLookError');
      setSeen(await response.json());
      setFailed(undefined);
    } catch {
      setFailed('platformLookError');
    }
  }, []);
  useEffect(() => void load(), [load]);

  /** The name at the top and in the title comes from the server. */
  const show = (view: View) => {
    setSeen(view);
    router.refresh();
  };
  const change = (action: object) =>
    run(async () => {
      show(await post('/api/operator/look', action));
      notify('saved');
    });

  return (
    <ConsoleFrame title={t.platformLook} note={t.platformLookHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton label={t.loading} />}
      {seen && (
        <>
          <NameAndColour view={seen} save={change} />
          <Logo
            view={seen}
            remove={() => change({ action: 'remove-logo' })}
            upload={(file) =>
              run(async () => {
                if (file.size > logoLimit) throw new Error('logoTooLarge');
                const saved = await send(file);
                show(saved);
                try {
                  show(await send(await square(file), saved.look.logo!));
                  notify('saved');
                } catch {
                  notify('platformNoIcon');
                }
              })
            }
          />
        </>
      )}
    </ConsoleFrame>
  );
}

function NameAndColour({ view, save }: { view: View; save: (action: object) => Promise<unknown> }) {
  const t = useText();
  const { busy, notify } = useSession();
  const { look, neutral } = view;
  const [accent, setAccent] = useState(look.accent);
  const shown = accent ?? standardAccent;
  const { light, dark } = accentTokens(shown);
  return (
    <div className="look-frame">
      <div className="look-now stack">
        <div className="looks">
          <Preview accent={shown} scheme="light" label={t.lightPreview} />
          <Preview accent={shown} scheme="dark" label={t.darkPreview} />
        </div>
        {(light !== shown || dark !== shown) && (
          <p className="hint" role="status">
            {fill(t.colourAdjusted, { light: `\u2068${light}\u2069`, dark: `\u2068${dark}\u2069` })}
          </p>
        )}
      </div>
      <form
        className="panel stack"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const [nameEn, nameAr] = [String(fields.get('nameEn')).trim(), String(fields.get('nameAr')).trim()];
          if (!nameEn !== !nameAr) return notify('platformBothNames');
          void save({ action: 'save', nameEn, nameAr, accent, support: fields.get('support') });
        }}
      >
        <fieldset className="stack tight pages-fact">
          <legend>{t.platformName}</legend>
          <p className="hint" id="platform-name-hint">
            {fill(t.platformNameHint, { en: `\u2068${neutral.en}\u2069`, ar: `\u2068${neutral.ar}\u2069` })}
          </p>
          <div className="fields">
            <label>
              {t.english}
              <input
                name="nameEn"
                lang="en"
                dir="ltr"
                maxLength={60}
                placeholder={neutral.en}
                defaultValue={look.named ? look.names.en : ''}
                aria-describedby="platform-name-hint"
              />
            </label>
            <label>
              {t.arabic}
              <input
                name="nameAr"
                lang="ar"
                dir="rtl"
                maxLength={60}
                placeholder={neutral.ar}
                defaultValue={look.named ? look.names.ar : ''}
                aria-describedby="platform-name-hint"
              />
            </label>
          </div>
        </fieldset>
        <label>
          {t.platformSupport}
          <input
            name="support"
            type="email"
            dir="ltr"
            maxLength={254}
            autoComplete="off"
            defaultValue={look.support ?? ''}
          />
          <span className="hint">{t.platformSupportHint}</span>
        </label>
        <label className="colour-pick">
          <input type="color" value={shown} onChange={(event) => setAccent(event.target.value)} />
          <span className="stack tight">
            {t.pickColour}
            <code dir="ltr">{shown}</code>
          </span>
        </label>
        <div className="row">
          <Save>{t.platformSave}</Save>
          {accent && (
            <button className="quiet" type="button" disabled={busy} onClick={() => setAccent(null)}>
              {t.standardColour}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function Logo({
  view: { look },
  upload,
  remove,
}: {
  view: View;
  upload: (file: File) => Promise<unknown>;
  remove: () => Promise<unknown>;
}) {
  const t = useText();
  const { busy, ask } = useSession();
  const [over, setOver] = useState(false);
  return (
    <section className="panel stack">
      <PanelHead icon="image" title={t.logo} />
      <div className={`drop logo-drop ${over ? 'is-over' : ''}`}>
        {look.logo ? (
          <m.span
            key={look.logo}
            className="logo-paper"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2 }}
          >
            <span className="wordmark has-logo">
              <img src={`/api/look/${look.logo}`} alt={t.logo} height={32} />
            </span>
          </m.span>
        ) : (
          <Icon name="upload" />
        )}
        <strong aria-hidden="true">{look.logo ? t.replaceLogo : t.chooseLogo}</strong>
        <span className="small muted" id="logo-hint">
          {t.logoDrop} {t.logoHint}
        </span>
        {/* It lies over the whole place, so the browser itself takes a picture that is dropped there. */}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-label={look.logo ? t.replaceLogo : t.chooseLogo}
          aria-describedby="logo-hint"
          disabled={busy}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
          onChange={(event) => {
            const field = event.currentTarget;
            const file = field.files?.[0];
            if (file) void upload(file).then(() => (field.value = ''));
          }}
        />
      </div>
      {look.logo && (
        <div>
          <button
            className="text"
            disabled={busy}
            onClick={() =>
              void ask({ title: t.removeLogo, detail: t.platformLogoConfirm, confirm: t.removeLogo }).then(
                (agreed) => {
                  if (agreed) void remove();
                },
              )
            }
          >
            {t.removeLogo}
          </button>
        </div>
      )}
    </section>
  );
}
