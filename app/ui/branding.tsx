'use client';

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { accentTokens, pageOf } from '../../src/accent';
import type { Branding } from '../../src/branding';
import { standardAccent as neutralAccent } from '../../src/platform-names';
import { CopyButton } from './copy-field';
import { CurrencyOptions } from './currency-options';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { Wordmark } from './wordmark';

const logoLimit = 512 * 1024;

/** Off until the owner says so, because a locked phone lies on many tables. */
function NamesInNotices() {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  return (
    <section className="section">
      <h2>{t.namesTitle}</h2>
      <p className="muted">{t.namesHelp}</p>
      <label className="toggle">
        <input
          type="checkbox"
          checked={active.names_in_notices}
          disabled={busy}
          onChange={(event) => {
            const names = event.target.checked;
            void run(() => write({ action: 'phone-notices', names }));
          }}
        />
        {t.namesOn}
      </label>
    </section>
  );
}

export function BusinessDetails() {
  const t = useText();
  const { active, flags, busy, submit, write } = useWorkspace();
  return (
    <Page title={t.businessDetails} note={t.businessHelp}>
      <form
        className="stack"
        key={JSON.stringify([
          active.name,
          active.sender_name,
          active.locale,
          active.currency,
          active.time_zone,
        ])}
        onSubmit={(event) =>
          submit(event, (fields) =>
            write({
              action: 'business',
              name: fields.get('name'),
              senderName: flags.links ? active.sender_name : String(fields.get('senderName')).trim() || null,
              locale: fields.get('locale'),
              currency: fields.get('currency'),
              timeZone: fields.get('timeZone'),
            }),
          )
        }
      >
        <label>
          {t.business}
          <input name="name" required maxLength={140} dir="auto" defaultValue={active.name} />
        </label>
        {!flags.links && (
          <label>
            {t.senderName}
            <input name="senderName" maxLength={60} dir="auto" defaultValue={active.sender_name ?? ''} />
            <span className="hint">{t.senderHint}</span>
          </label>
        )}
        <label>
          {t.businessLanguage}
          <select name="locale" defaultValue={active.locale}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
          <span className="hint">{t.businessLanguageHint}</span>
        </label>
        <label>
          {t.currency}
          <select name="currency" defaultValue={active.currency}>
            <CurrencyOptions />
          </select>
          <span className="hint">{t.currencyHint}</span>
        </label>
        <label>
          {t.timeZone}
          <select name="timeZone" defaultValue={active.time_zone}>
            {[...new Set([active.time_zone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </label>
        <div>
          <button disabled={busy} className="primary">
            {t.saveBusiness}
          </button>
        </div>
      </form>
      <NamesInNotices />
    </Page>
  );
}

export function Look() {
  const t = useText();
  const { active, busy, run, post, refresh, notify, ask } = useWorkspace();
  const standardAccent = usePreferences().look.accent ?? neutralAccent;
  const [accent, setAccent] = useState(active.accent ?? standardAccent);
  const { light, dark } = accentTokens(accent);

  const change = (action: object) =>
    run(async () => {
      await post('/api/branding', action);
      await refresh();
      notify('saved');
    });

  const upload = (file: File) =>
    run(async () => {
      if (file.size > logoLimit) throw new Error('logoTooLarge');
      const response = await fetch('/api/branding/logo', {
        method: 'POST',
        headers: { 'x-workspace': active.id },
        body: file,
      });
      if (!response.ok) throw new Error((await response.json()).error);
      await refresh();
      notify('saved');
    });

  return (
    <Page title={t.look} note={t.lookHelp}>
      <section className="section">
        <h2>{t.logo}</h2>
        {active.logo_id && (
          <div>
            <Wordmark business={active} />
          </div>
        )}
        <label>
          {active.logo_id ? t.replaceLogo : t.chooseLogo}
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
        {active.logo_id && (
          <div>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                void ask({ title: t.removeLogo, detail: t.removeLogoConfirm, confirm: t.removeLogo }).then(
                  (agreed) => {
                    if (agreed) void change({ action: 'remove-logo' });
                  },
                )
              }
            >
              {t.removeLogo}
            </button>
          </div>
        )}
      </section>
      <form
        className="section"
        onSubmit={(event) => {
          event.preventDefault();
          void change({ action: 'accent', accent });
        }}
      >
        <h2>{t.brandColour}</h2>
        <label className="colour">
          {t.pickColour}
          <input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} />
        </label>
        <div className="fields">
          <Preview accent={accent} scheme="light" label={t.lightPreview} />
          <Preview accent={accent} scheme="dark" label={t.darkPreview} />
        </div>
        {(light !== accent || dark !== accent) && (
          <p className="hint" role="status">
            {fill(t.colourAdjusted, { light: `\u2068${light}\u2069`, dark: `\u2068${dark}\u2069` })}
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={busy}>
            {t.saveColour}
          </button>
          {active.accent && (
            <button
              className="quiet"
              type="button"
              disabled={busy}
              onClick={() =>
                void change({ action: 'accent', accent: null }).then((done) => {
                  if (done) setAccent(standardAccent);
                })
              }
            >
              {t.standardColour}
            </button>
          )}
        </div>
      </form>
    </Page>
  );
}

export function Preview({
  accent,
  scheme,
  label,
}: {
  accent: string;
  scheme: 'light' | 'dark';
  label: string;
}) {
  const t = useText();
  return (
    <figure
      className="look"
      style={{ colorScheme: scheme, ...pageOf[scheme], ...accentTokens(accent).tokens } as CSSProperties}
    >
      <figcaption className="small">{label}</figcaption>
      <div className="look-sample" aria-hidden="true">
        <span className="look-row">{t.inbox}</span>
        <span className="look-link">{t.customers}</span>
        <span className="look-button">{t.saveColour}</span>
      </div>
    </figure>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="stack tight">
      <label>
        {label}
        <input value={value} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
      </label>
      <div>
        <CopyButton value={value} name={label} look="quiet" />
      </div>
    </div>
  );
}

export function WebAddress() {
  const t = useText();
  const { active, busy, run, post, submit, ask, notify } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const workspace = active.id;
  const [loaded, setLoaded] = useState<Branding>();
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setFailed(false);
      try {
        const response = await fetch('/api/branding', {
          headers: { 'x-workspace': workspace },
          cache: 'no-store',
          signal,
        });
        if (!response.ok) throw new Error('branding');
        setLoaded(await response.json());
      } catch {
        if (!signal?.aborted) setFailed(true);
      }
    },
    [workspace],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const send = async (action: object) => setLoaded(await post('/api/branding', action));
  const own = loaded?.addresses.find(({ kind }) => kind === 'custom');
  const service = loaded?.addresses.find(({ kind }) => kind === 'platform');

  const remove = (kind: 'platform' | 'custom', host: string) => (
    <button
      className="danger"
      disabled={busy}
      onClick={() =>
        void ask({ title: host, detail: t.removeAddressConfirm, confirm: t.removeAddress }).then((agreed) => {
          if (agreed)
            void run(async () => {
              await send({ action: 'remove-address', kind });
              notify('saved');
            });
        })
      }
    >
      {t.removeAddress}
    </button>
  );
  const visit = (url: string, host: string, seen: string | null, extra?: ReactNode) => (
    <>
      <div className="row">
        <a className="button quiet" href={url} target="_blank" rel="noreferrer">
          {fill(t.openAddress, { host: `\u2068${host}\u2069` })}
        </a>
        {extra}
      </div>
      <p className="hint">{seen ? t.addressInUse : t.openOnce}</p>
    </>
  );

  return (
    <Page title={t.webAddress} note={t.addressHelp}>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.addressLoadError}</p>
          <div>
            <button className="quiet" onClick={() => void load()}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!loaded && !failed && (
        <p className="muted" role="status">
          {t.loading}
        </p>
      )}
      {loaded && !loaded.parent && !loaded.target && <p>{t.addressesUnavailable}</p>}
      {loaded?.parent && (
        <section className="section">
          <h2>{t.serviceAddress}</h2>
          {service ? (
            visit(service.url, service.host, service.seen_at, remove('platform', service.host))
          ) : (
            <form
              className="stack"
              onSubmit={(event) =>
                submit(event, async (fields) => {
                  await send({ action: 'platform-address', name: fields.get('name') });
                  notify('saved');
                })
              }
            >
              <label>
                {t.addressName}
                <span className="address-field" dir="ltr">
                  <input
                    name="name"
                    required
                    minLength={3}
                    maxLength={40}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                  <span>.{loaded.parent}</span>
                </span>
                <span className="hint">{t.addressNameHint}</span>
              </label>
              <div>
                <button className="primary" disabled={busy}>
                  {t.useAddress}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
      {loaded?.target && (
        <section className="section">
          <h2>{t.ownDomain}</h2>
          {own ? (
            <>
              <p>
                <strong dir="ltr">{own.host}</strong>
              </p>
              <p role="status" className={own.taken || own.missing_since ? 'notice warning' : undefined}>
                {own.taken
                  ? t.domainTaken
                  : own.missing_since
                    ? fill(t.domainMissing, { time: date(own.missing_since) })
                    : own.verified_at
                      ? t.domainReady
                      : t.domainWaiting}
              </p>
              {own.verified_at && visit(own.url, own.host, own.seen_at)}
              {(!own.verified_at || own.missing_since) && own.record && (
                <>
                  <fieldset className="fields">
                    <legend>{t.ownershipRecord}</legend>
                    <CopyField label={t.recordName} value={own.record.name} />
                    <CopyField label={t.recordValue} value={own.record.value} />
                  </fieldset>
                  <fieldset className="fields">
                    <legend>{t.routingRecord}</legend>
                    <CopyField label={t.recordName} value={own.host} />
                    <CopyField label={t.recordValue} value={loaded.target} />
                  </fieldset>
                </>
              )}
              {own.checked_at && (
                <p className="hint">{fill(t.lastChecked, { time: date(own.checked_at) })}</p>
              )}
              <div className="row">
                <button
                  className={own.verified_at ? 'quiet' : 'primary'}
                  disabled={busy}
                  onClick={() => void run(() => send({ action: 'check-address' }))}
                >
                  {t.checkNow}
                </button>
                {remove('custom', own.host)}
              </div>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(event) =>
                submit(event, (fields) => send({ action: 'custom-address', host: fields.get('host') }))
              }
            >
              <label>
                {t.domainName}
                <input
                  name="host"
                  required
                  maxLength={253}
                  dir="ltr"
                  inputMode="url"
                  autoCapitalize="none"
                  spellCheck={false}
                />
                <span className="hint">{t.domainHint}</span>
              </label>
              <div>
                <button className="primary" disabled={busy}>
                  {t.addDomain}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </Page>
  );
}
