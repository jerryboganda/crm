'use client';

import type { CustomFields } from '../../src/custom-fields';
import { fieldsPath } from './custom-fields';
import { CustomerImport } from './customer-import';
import { useRecord } from './data';
import { Definitions } from './definitions';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

export function FieldSettings() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<CustomFields>(fieldsPath);
  return (
    <Page title={t.customerFields} note={t.customerFieldsHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.fieldsError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <Definitions
            rows={value.rows}
            mayEdit={value.mayEdit}
            kind={{
              path: fieldsPath,
              words: {
                title: 'customerFields',
                none: 'fieldsNone',
                add: 'fieldAdd',
                save: 'fieldSave',
                choice: 'fieldChoice',
                choicesHelp: 'fieldChoicesHelp',
                archived: 'fieldsArchived',
                archivedHelp: 'fieldsArchivedHelp',
              },
              facts: ({ required, used }) => [
                ...(required ? [t.fieldMust] : []),
                ...(used === null ? [] : [fill(t.fieldUsed, { count: count(used) })]),
              ],
              settings: ({ row }) => (
                <label className="toggle">
                  <input type="checkbox" name="required" defaultChecked={row?.required} />
                  {t.fieldMustHelp}
                </label>
              ),
              read: (form) => ({ required: form.has('required') }),
            }}
          />
          {active.role === 'owner' && <CustomerImport />}
        </>
      )}
    </Page>
  );
}
