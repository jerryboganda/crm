'use client';

import * as m from 'motion/react-m';
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { accentTokens } from '../../src/accent';
import type { Branding } from '../../src/branding';
import { standardAccent as neutralAccent } from '../../src/platform-names';
import { CopyButton } from './copy-field';
import { CurrencyOptions } from './currency-options';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { useEachMinute } from './time-left';
import { Segmented } from './toolbar';
import { type Business, Wordmark } from './wordmark';

const logoLimit = 512 * 1024;

/** Off until the owner says so, because a locked phone lies on many tables. */
function NamesInNotices() {
  const t = useText();
  const { active, busy, run, write } = useWorkspace();
  return (
    <section className="panel stack">
      <PanelHead icon="bell" title={t.namesTitle} />
      <label className="toggle is-switch">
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
      <p className="small muted fades-in" key={String(active.names_in_notices)}>
        {active.names_in_notices ? t.deviceSaysNames : t.deviceSays} {t.namesHelp}
      </p>
    </section>
  );
}

const partsOfWorld: Record<string, string> = {
  Africa: '002',
  America: '019',
  Antarctica: 'AQ',
  Asia: '142',
  Australia: 'AU',
  Europe: '150',
  Pacific: '009',
};
const seas = { Atlantic: 'zoneAtlantic', Indian: 'zoneIndian', Arctic: 'zoneArctic' } as const;

/** Hundreds of time zones, found by the part of the world and then by the city, which is what a typed letter jumps to. */
function ZoneOptions({ chosen }: { chosen: string }) {
  const t = useText();
  const { locale } = usePreferences();
  const groups = useMemo(() => {
    const zones = [...new Set([chosen, 'UTC', ...Intl.supportedValuesOf('timeZone')])].sort();
    return Object.entries(Object.groupBy(zones, (zone) => (zone.includes('/') ? zone.split('/')[0] : '')));
  }, [chosen]);
  const names = new Intl.DisplayNames(locale, { type: 'region' });
  const named = (part: string) =>
    part in seas
      ? t[seas[part as keyof typeof seas]]
      : partsOfWorld[part]
        ? names.of(partsOfWorld[part])
        : t.zoneOther;
  return groups.map(([part, zones]) => (
    <optgroup key={part} label={named(part)} suppressHydrationWarning>
      {zones!.map((zone) => (
        <option key={zone} value={zone}>
          {(part ? zone.slice(part.length + 1) : zone).replaceAll('_', ' ').replaceAll('/', ', ')}
        </option>
      ))}
    </optgroup>
  ));
}

export function BusinessDetails() {
  const t = useText();
  const { active } = useWorkspace();
  return (
    <Page title={t.businessDetails} note={t.businessHelp}>
      <DetailsForm
        key={JSON.stringify([
          active.name,
          active.sender_name,
          active.locale,
          active.currency,
          active.time_zone,
        ])}
      />
      <NamesInNotices />
    </Page>
  );
}

function DetailsForm() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, flags, submit, write } = useWorkspace();
  const [language, setLanguage] = useState(active.locale);
  const [zone, setZone] = useState(active.time_zone);
  useEachMinute();
  const there = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zone,
  }).format(new Date());
  return (
    <form
      className="panel stack is-roomy"
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({
            action: 'business',
            name: fields.get('name'),
            senderName: flags.links ? active.sender_name : String(fields.get('senderName')).trim() || null,
            locale: language,
            currency: fields.get('currency'),
            timeZone: zone,
          }),
        )
      }
    >
      <div className="fields">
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
      </div>
      <section className="stack parted" aria-labelledby="region">
        <PanelHead icon="globe" title={<span id="region">{t.regionTitle}</span>} />
        <div className="stack tight">
          <span className="choice-name" aria-hidden="true">
            {t.businessLanguage}
          </span>
          <Segmented
            label={t.businessLanguage}
            value={language}
            options={[
              { value: 'en', label: 'English' },
              { value: 'ar', label: 'العربية' },
            ]}
            onChange={setLanguage}
          />
          <span className="hint">{t.businessLanguageHint}</span>
        </div>
        <div className="fields">
          <label>
            {t.currency}
            <select name="currency" defaultValue={active.currency}>
              <CurrencyOptions />
            </select>
            <span className="hint">{t.currencyHint}</span>
          </label>
          <label>
            {t.timeZone}
            <select name="timeZone" value={zone} onChange={(event) => setZone(event.target.value)}>
              <ZoneOptions chosen={active.time_zone} />
            </select>
            <span className="hint" suppressHydrationWarning>
              {fill(t.zoneNow, { time: `\u2068${there}\u2069` })}
            </span>
          </label>
        </div>
      </section>
      <div>
        <Save>{t.saveBusiness}</Save>
      </div>
    </form>
  );
}

export function Look() {
  const t = useText();
  const { active, busy, run, post, refresh, notify, ask } = useWorkspace();
  const standardAccent = usePreferences().look.accent ?? neutralAccent;
  const [accent, setAccent] = useState(active.accent ?? standardAccent);
  const { light, dark } = accentTokens(accent);
  const [over, setOver] = useState(false);
  // Without a colour of its own the business shows the standard one as it is, with nothing derived from it.
  const plain = !active.accent && accent === neutralAccent;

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
      <div className="looks">
        <Preview
          accent={plain ? undefined : accent}
          scheme="light"
          label={t.lightPreview}
          business={active}
        />
        <Preview accent={plain ? undefined : accent} scheme="dark" label={t.darkPreview} business={active} />
      </div>
      <section className="panel stack">
        <PanelHead icon="image" title={t.logo} />
        <div className={`drop logo-drop ${over ? 'is-over' : ''}`}>
          {active.logo_id ? (
            <m.span
              key={active.logo_id}
              className="logo-paper"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2 }}
            >
              <Wordmark business={active} />
            </m.span>
          ) : (
            <Icon name="upload" />
          )}
          <strong aria-hidden="true">{active.logo_id ? t.replaceLogo : t.chooseLogo}</strong>
          <span className="small muted" id="logo-hint">
            {t.logoDrop} {t.logoHint}
          </span>
          {/* It lies over the whole place, so the browser itself takes a picture that is dropped there. */}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label={active.logo_id ? t.replaceLogo : t.chooseLogo}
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
        {active.logo_id && (
          <div>
            <button
              className="text"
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
        className="panel stack"
        onSubmit={(event) => {
          event.preventDefault();
          void change({ action: 'accent', accent });
        }}
      >
        <PanelHead icon="palette" title={t.brandColour} />
        <label className="colour-pick">
          <input type="color" value={accent} onChange={(event) => setAccent(event.target.value)} />
          <span className="stack tight">
            {t.pickColour}
            <code dir="ltr">{accent}</code>
          </span>
        </label>
        {!plain && (light !== accent || dark !== accent) && (
          <p className="hint" role="status">
            {fill(t.colourAdjusted, { light: `\u2068${light}\u2069`, dark: `\u2068${dark}\u2069` })}
          </p>
        )}
        <div className="row">
          <Save>{t.saveColour}</Save>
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

/** The app in small, drawn with its real colours, so a colour is judged where it will be used. */
export function Preview({
  accent,
  scheme,
  label,
  business,
}: {
  /** Left out, the colours are those of the app itself. */
  accent?: string;
  scheme: 'light' | 'dark';
  label: string;
  business?: Business;
}) {
  const t = useText();
  return (
    <figure className="look">
      <div
        className="mini"
        data-theme={scheme}
        style={accent ? (accentTokens(accent).tokens as CSSProperties) : undefined}
        aria-hidden="true"
      >
        <div className="mini-rail">
          <Wordmark business={business} named />
          <span className="is-here">{t.inbox}</span>
          <span>{t.customers}</span>
          <span>{t.sales}</span>
        </div>
        <div className="mini-page">
          <p className="mini-said">{t.previewAsk}</p>
          <p className="mini-said is-ours">{t.previewAnswer}</p>
          <span className="mini-button">{t.previewSend}</span>
        </div>
      </div>
      <figcaption className="small muted">{label}</figcaption>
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
      className="text"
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

  // How the domain stands, said at the step it belongs to.
  const waiting = own && (
    <p role="status" className={own.taken || own.missing_since ? 'notice warning' : undefined}>
      {own.taken
        ? t.domainTaken
        : own.missing_since
          ? fill(t.domainMissing, { time: date(own.missing_since) })
          : own.verified_at
            ? t.domainReady
            : t.domainWaiting}
    </p>
  );

  return (
    <Page title={t.webAddress} note={t.addressHelp}>
      {failed && <LoadFault label={t.addressLoadError} onRetry={() => void load()} />}
      {!loaded && !failed && <Skeleton rows={2} label={t.loading} />}
      {loaded && !loaded.parent && !loaded.target && <Empty icon="globe" title={t.addressesUnavailable} />}
      {loaded?.parent && (
        <section className="panel stack">
          <PanelHead icon="link" title={t.serviceAddress} />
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
                <Save>{t.useAddress}</Save>
              </div>
            </form>
          )}
        </section>
      )}
      {loaded?.target && (
        <section className="panel stack">
          <PanelHead icon="globe" title={t.ownDomain} />
          {own ? (
            <>
              <ol className="on-thread way">
                <li className="is-done">
                  <h3>{t.wayAdded}</h3>
                  <strong dir="ltr">{own.host}</strong>
                  {own.taken && waiting}
                </li>
                <li className={own.verified_at && !own.missing_since ? 'is-done' : 'is-open'}>
                  <h3>{t.wayRecords}</h3>
                  {!own.taken && !(own.verified_at && !own.missing_since) && waiting}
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
                  <div className="row">
                    <button
                      className={own.verified_at ? 'quiet' : 'primary'}
                      disabled={busy}
                      onClick={() => void run(() => send({ action: 'check-address' }))}
                    >
                      <Icon name="refresh" size={20} />
                      {t.checkNow}
                    </button>
                    {own.checked_at && (
                      <span className="hint">{fill(t.lastChecked, { time: date(own.checked_at) })}</span>
                    )}
                  </div>
                </li>
                <li className={own.verified_at && !own.missing_since ? 'is-done' : undefined}>
                  <h3>{t.wayReady}</h3>
                  {own.verified_at && !own.missing_since && !own.taken && waiting}
                  {own.verified_at && visit(own.url, own.host, own.seen_at)}
                </li>
              </ol>
              <div>{remove('custom', own.host)}</div>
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
                <Save className={loaded.parent && !service ? 'quiet' : 'primary'}>{t.addDomain}</Save>
              </div>
            </form>
          )}
        </section>
      )}
    </Page>
  );
}
