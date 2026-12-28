'use client';

import type { CustomFields } from '../../src/custom-fields';
import { fieldsPath } from './custom-fields';
import { CustomerImport } from './customer-import';
import { useRecord } from './data';
import { Definitions } from './definitions';
import { LoadFault } from './load-fault';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

export function FieldSettings() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<CustomFields>(fieldsPath);
  return (
    <Definitions
      value={value}
      fault={error && <LoadFault label={t.fieldsError} onRetry={retry} />}
      note={t.customerFieldsHelp}
      kind={{
        path: fieldsPath,
        icon: 'note',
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
    >
      {active.role === 'owner' && (
        <div className="panel">
          <CustomerImport />
        </div>
      )}
    </Definitions>
  );
}
