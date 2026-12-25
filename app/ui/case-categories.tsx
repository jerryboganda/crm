'use client';

import * as m from 'motion/react-m';
import type { CaseCategory, CaseSettings } from '../../src/cases';
import { useRecord } from './data';
import { Page } from './frame';
import { usePreferences, useText } from './preferences';
import { useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const path = '/api/case-categories';

function useChange() {
  const { post, refresh, notify, cache } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function CaseCategories() {
  const t = useText();
  const { value, error, retry } = useRecord<CaseSettings>(path);
  const mayEdit = !!value?.mayEdit;
  const [used, hidden] = [false, true].map(
    (as) => value?.categories.filter((one) => one.hidden === as) ?? [],
  );
  return (
    <Page title={t.categoriesTitle} note={t.categoriesHelp}>
      {error && (
        <div role="alert" className="row">
          <p>{t.categoriesLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!mayEdit && <p className="muted">{t.categoriesLead}</p>}
          <section className="section" aria-labelledby="categories-used">
            <h2 id="categories-used">{t.categoriesUsed}</h2>
            <ul className="lines">
              {used.map((one) => (
                <Line key={one.id} one={one} mayEdit={mayEdit} canHide={used.length > 1} />
              ))}
            </ul>
            {mayEdit && <Add count={value.categories.length} />}
          </section>
          {hidden.length > 0 && (
            <section className="section" aria-labelledby="categories-hidden">
              <h2 id="categories-hidden">{t.categoriesHidden}</h2>
              <p className="muted">{t.categoriesHiddenHelp}</p>
              <ul className="lines">
                {hidden.map((one) => (
                  <Line key={one.id} one={one} mayEdit={mayEdit} canHide />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Page>
  );
}

function Line({ one, mayEdit, canHide }: { one: CaseCategory; mayEdit: boolean; canHide: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, run, submit } = useWorkspace();
  const change = useChange();
  const [name, other] = locale === 'ar' ? [one.ar, one.en] : [one.en, one.ar];
  const label = one.hidden ? t.stageShow : t.stageHide;
  return (
    <m.li layout="position" className="line line-wraps stage-line">
      <span className="stack tight">
        <span>
          <strong>
            <bdi>{name}</bdi>
          </strong>{' '}
          <span className="small muted">
            <bdi>{other}</bdi>
          </span>
        </span>
        {one.kind === 'activation' && <span className="small muted">{t.categoriesLate}</span>}
      </span>
      {mayEdit && canHide && (
        <div className="row">
          <button
            className="quiet"
            disabled={busy}
            aria-label={`${label}: ${name}`}
            onClick={() => void run(() => change({ action: one.hidden ? 'show' : 'hide', id: one.id }))}
          >
            {label}
          </button>
        </div>
      )}
      {mayEdit && (
        // A saved change closes the form, and a refused one leaves the words in it.
        <details key={`${one.en} ${one.ar}`}>
          <summary aria-label={`${t.stageEdit}: ${name}`}>{t.stageEdit}</summary>
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, (fields) =>
                change({ action: 'save', id: one.id, en: fields.get('en'), ar: fields.get('ar') }),
              )
            }
          >
            <Names one={one} />
            <div>
              <button className="primary" disabled={busy}>
                {t.saveFlow}
              </button>
            </div>
          </form>
        </details>
      )}
    </m.li>
  );
}

function Names({ one }: { one?: CaseCategory }) {
  const t = useText();
  return (
    <div className="fields">
      <label>
        {t.stageNameEn}
        <input name="en" lang="en" dir="ltr" required maxLength={60} defaultValue={one?.en} />
      </label>
      <label>
        {t.stageNameAr}
        <input name="ar" lang="ar" dir="rtl" required maxLength={60} defaultValue={one?.ar} />
      </label>
    </div>
  );
}

function Add({ count }: { count: number }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const change = useChange();
  return (
    <details key={count}>
      <summary>{t.categoryAdd}</summary>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, (fields) => change({ action: 'add', en: fields.get('en'), ar: fields.get('ar') }))
        }
      >
        <Names />
        <div>
          <button className="primary" disabled={busy}>
            {t.categoryAdd}
          </button>
        </div>
      </form>
    </details>
  );
}
