'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { accentTokens } from '../../src/accent';
import type { OperatorLook as View } from '../../src/platform-look-edit';
import { standardAccent } from '../../src/platform-names';
import { Preview } from './branding';
import { ConsoleFrame } from './operator';
import { fill, useText } from './preferences';
import { useSession } from './session';
import { ThreadLoader } from './thread-line';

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
    <ConsoleFrame title={t.platformLook} back>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t[failed]}</p>
          {failed === 'platformLookError' && (
            <div>
              <button className="quiet" onClick={() => void load()}>
                {t.retry}
              </button>
            </div>
          )}
        </div>
      )}
      {!seen && !failed && <ThreadLoader label={t.loading} />}
      {seen && failed !== 'operatorDenied' && (
        <>
          <p className="muted">{t.platformLookHelp}</p>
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
    <form
      className="section"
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
      <label className="colour">
        {t.pickColour}
        <input type="color" value={shown} onChange={(event) => setAccent(event.target.value)} />
      </label>
      <div className="fields">
        <Preview accent={shown} scheme="light" label={t.lightPreview} />
        <Preview accent={shown} scheme="dark" label={t.darkPreview} />
      </div>
      {(light !== shown || dark !== shown) && (
        <p className="hint" role="status">
          {fill(t.colourAdjusted, { light: `\u2068${light}\u2069`, dark: `\u2068${dark}\u2069` })}
        </p>
      )}
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.platformSave}
        </button>
        {accent && (
          <button className="quiet" type="button" disabled={busy} onClick={() => setAccent(null)}>
            {t.standardColour}
          </button>
        )}
      </div>
    </form>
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
  return (
    <section className="section">
      <h2>{t.logo}</h2>
      {look.logo && (
        <div>
          <span className="wordmark has-logo">
            <img src={`/api/look/${look.logo}`} alt={t.logo} height={32} />
          </span>
        </div>
      )}
      <label>
        {look.logo ? t.replaceLogo : t.chooseLogo}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={(event) => {
            const field = event.currentTarget;
            const file = field.files?.[0];
            if (file) void upload(file).then(() => (field.value = ''));
          }}
        />
        <span className="hint">{t.logoHint}</span>
      </label>
      {look.logo && (
        <div>
          <button
            className="danger"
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
