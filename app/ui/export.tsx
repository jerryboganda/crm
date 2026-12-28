'use client';

import { useState } from 'react';
import type { Exports } from '../../src/exports';
import { can } from '../../src/permissions';
import type { Format, ReportKind } from '../../src/reports/files';
import { useRecord } from './data';
import { File, formats } from './downloads';
import { Fold } from './fold';
import { Icon } from './icons';
import { usePreferences, useText } from './preferences';
import { useWorkspace } from './session';

type Asked = { kind: ReportKind; query: URLSearchParams };

/** Takes what is on the screen away as a file, under the same filters. Only for those who may export. */
export function Export(asked: Asked) {
  const { active } = useWorkspace();
  // Asking for another list closes the one before, so that a file never stands under filters it was not made from.
  return can(active, 'export_data') ? <Formats key={`${asked.kind}?${asked.query}`} {...asked} /> : null;
}

function Formats({ kind, query }: Asked) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, run, post } = useWorkspace();
  const [made, setMade] = useState<string>();
  const ask = (format: Format) =>
    run(async () => {
      const filters = Object.fromEntries([...query].filter(([, value]) => value));
      const { id } = await post('/api/exports', { action: 'request', kind, filters, format, locale });
      setMade(id);
    });
  return (
    <Fold label={t.fileExport} icon="download" panel="menu" className="export not-printed">
      <div className="stack tight file-choices">
        <p className="hint">{t.fileExportHelp}</p>
        {kind === 'customers' && <p className="hint">{t.fileShortened}</p>}
        <ul className="lines">
          {formats.map(({ format, label, help, icon }) => (
            <li key={format} className="line file-choice">
              <Icon name={icon} size={20} />
              <span>
                <strong>{t[label]}</strong>
                <span className="hint">{t[help]}</span>
              </span>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                aria-label={`${t.filePrepare}: ${t[label]}`}
                onClick={() => void ask(format)}
              >
                {t.filePrepare}
              </button>
            </li>
          ))}
        </ul>
        {made && <Made id={made} onGone={() => setMade(undefined)} />}
      </div>
    </Fold>
  );
}

function Made({ id, onGone }: { id: string; onGone: () => void }) {
  const t = useText();
  const { value, error, retry } = useRecord<Exports>('/api/exports');
  const row = value?.rows.find((one) => one.id === id);
  if (row?.state === 'gone') return null;
  return (
    <div role="status">
      {row ? (
        <ul className="lines made-file">
          <File
            row={row}
            lead
            onChange={() => {
              retry();
              onGone();
            }}
          />
        </ul>
      ) : (
        <p className="muted">{error ? t.fileLater : t.fileWaiting}</p>
      )}
    </div>
  );
}
