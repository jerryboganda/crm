'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ConsoleFrame } from '../console-frame';
import { CopyButton } from '../copy-field';
import { Empty, Skeleton } from '../empty';
import { Fold } from '../fold';
import { Icon } from '../icons';
import { LoadFault } from '../load-fault';
import { NumberTable } from '../number-table';
import { PanelHead } from '../panel-head';
import { fill, useText } from '../preferences';
import { Save } from '../save';
import { useSession } from '../session';
import { State } from '../toolbar';
import {
  actions,
  roles,
  scopes,
  writeScopes,
  type Action,
  type Role,
  type Scope,
} from '../../../src/platform/management/lists';
import {
  Facts,
  Id,
  onSend,
  proofFrom,
  ProofFields,
  text,
  useDays,
  useManaged,
  useWords,
  type Act,
} from './shared';

type Identity = {
  id: string;
  client_id: string;
  name: string;
  role: Role;
  connection: 'oauth' | 'server';
  environment: string;
  redirect_uris: string[];
  scopes: Scope[];
  actions: Action[];
  companies: string[] | null;
  shared: boolean;
  revoked_at: string | null;
  stopped_at: string | null;
  stop_reason: string | null;
  last_used_at: string | null;
};
type Business = { id: string; name: string };
type Event = {
  seq: number;
  at: string;
  actor: string;
  actorKind: string;
  approver: string | null;
  action: string;
  businessId: string | null;
  operationId: string | null;
  outcome: string;
  reason: string | null;
};
type View = {
  environment: string;
  needsCode: boolean;
  addresses: Record<'api' | 'openapi' | 'mcp' | 'authorize' | 'token', string>;
  identities: Identity[];
  roleScopes: Record<Role, Scope[]>;
  businesses: Business[];
  writeEnabled: boolean;
  stoppedAt: string | null;
  stopReason: string | null;
  alerts: { code: string; detail: string; openedAt: string }[];
  incidentLead: string;
  escalation: string;
  auditBrokenAt: number | null;
  record: { events: Event[]; next: number | null };
};
type Secret = { id: string; clientId: string; secret: string };

const scopeWord = (scope: Scope) => `plScope_${scope.replace('.', '_')}`;

export function Assistants() {
  const t = useText();
  const [filter, setFilter] = useState('');
  const { seen, failed, load, act } = useManaged<View>('assistants', filter);
  return (
    <ConsoleFrame title={t.plAssistants} note={t.plAssistantsHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton rows={6} label={t.loading} />}
      {seen && (
        <>
          <Changes view={seen} act={act} />
          <Programs view={seen} act={act} />
          <Addresses view={seen} />
          <Record view={seen} onFilter={setFilter} />
        </>
      )}
    </ConsoleFrame>
  );
}

/** Whether programs may change anything right now, and the one button that stops all of them. */
function Changes({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const word = useWords();
  const { ask, busy } = useSession();
  const stopped = !!view.stoppedAt;
  const hold = async () => {
    const yes = await ask({ title: t.plHoldWrites, detail: t.plHoldWritesAsk, confirm: t.plHoldWrites });
    if (yes) await act({ action: 'write-release', enabled: false, proof: null });
  };
  return (
    <section className="panel stack" aria-labelledby="changes">
      <PanelHead icon="shield" title={<span id="changes">{t.plChanges}</span>} tone={stopped ? 'danger' : ''}>
        <State tone={stopped ? 'bad' : view.writeEnabled ? 'good' : 'off'}>
          {stopped
            ? fill(t.plStoppedState, { reason: view.stopReason ?? '' })
            : view.writeEnabled
              ? t.plWritesOn
              : t.plWritesOff}
        </State>
      </PanelHead>
      {view.auditBrokenAt ? (
        <p className="notice warning">{fill(t.plChainBroken, { seq: String(view.auditBrokenAt) })}</p>
      ) : null}
      {view.alerts.length > 0 && (
        <ul className="lines" aria-label={t.plAlerts}>
          {view.alerts.map(({ code }) => {
            const [kind, ...rest] = code.split('.');
            return (
              <li className="line" key={code}>
                <State tone="bad">{fill(word(`plAlert_${kind}`, code), { currency: rest.join('.') })}</State>
              </li>
            );
          })}
        </ul>
      )}
      <div className="actions">
        {stopped ? (
          <Fold key="lift" label={t.plLiftStop} look="quiet">
            <form
              className="stack"
              onSubmit={onSend((fields) => act({ action: 'lift-stop', proof: proofFrom(fields) }))}
            >
              <ProofFields needsCode={view.needsCode} />
              <div>
                <Save>{t.plLiftStop}</Save>
              </div>
            </form>
          </Fold>
        ) : (
          <>
            <Fold key="stopAll" label={t.plStopAll} icon="stop" look="quiet">
              <form
                className="stack"
                onSubmit={onSend((fields) => act({ action: 'stop', reason: text(fields, 'reason') }))}
              >
                <p className="muted">{t.plStopAllHelp}</p>
                <label>
                  {t.plReason}
                  <input name="reason" minLength={3} maxLength={300} required />
                </label>
                <div>
                  <Save className="danger">{t.plStopAll}</Save>
                </div>
              </form>
            </Fold>
            {view.writeEnabled ? (
              <button type="button" className="quiet" disabled={busy} onClick={() => void hold()}>
                {t.plHoldWrites}
              </button>
            ) : (
              <Fold label={t.plAllowWrites} look="quiet">
                <form
                  className="stack"
                  onSubmit={onSend((fields) =>
                    act({ action: 'write-release', enabled: true, proof: proofFrom(fields) }),
                  )}
                >
                  <p className="muted">{t.plAllowWritesHelp}</p>
                  <ProofFields needsCode={view.needsCode} />
                  <div>
                    <Save>{t.plAllowWrites}</Save>
                  </div>
                </form>
              </Fold>
            )}
          </>
        )}
      </div>
      <Facts
        rows={[
          [t.plEnvironment, word(`plEnv_${view.environment}`)],
          [t.plIncidentLead, view.incidentLead || <Link href="/operator/policy">{t.plNotSet}</Link>],
          [t.plEscalation, view.escalation || <Link href="/operator/policy">{t.plNotSet}</Link>],
        ]}
      />
    </section>
  );
}

function Companies({ businesses, chosen }: { businesses: Business[]; chosen: string[] | null }) {
  const t = useText();
  const [some, setSome] = useState(!!chosen);
  return (
    <fieldset className="stack tight">
      <legend>{t.plCompanies}</legend>
      <label className="toggle">
        <input
          type="radio"
          name="companiesKind"
          value="all"
          checked={!some}
          onChange={() => setSome(false)}
        />
        {t.plCompaniesAll}
      </label>
      <label className="toggle">
        <input type="radio" name="companiesKind" value="some" checked={some} onChange={() => setSome(true)} />
        {t.plCompaniesSome}
      </label>
      {some && (
        <div className="ticks">
          {businesses.map((business) => (
            <label className="toggle" key={business.id}>
              <input
                type="checkbox"
                name="company"
                value={business.id}
                defaultChecked={chosen?.includes(business.id)}
              />
              <bdi>{business.name}</bdi>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
const companiesOf = (fields: FormData) =>
  text(fields, 'companiesKind') === 'some' ? fields.getAll('company').map(String) : null;
const linesOf = (value: string) =>
  value
    .split(/\s+/)
    .map((line) => line.trim())
    .filter(Boolean);

function SecretShown({ made }: { made: Secret }) {
  const t = useText();
  return (
    <div className="one-time stack tight" role="status">
      <p className="hint">{t.plShownOnce}</p>
      {(
        [
          [t.plClientId, made.clientId],
          [t.plClientSecret, made.secret],
        ] as const
      ).map(([label, value]) => (
        <div className="row" key={label}>
          <span className="small muted">{label}</span>
          <Id>{value}</Id>
          <CopyButton value={value} name={label} look="quiet" />
        </div>
      ))}
    </div>
  );
}

function Programs({ view, act }: { view: View; act: Act }) {
  const t = useText();
  const [made, setMade] = useState<Secret>();
  return (
    <section className="panel stack" aria-labelledby="programs">
      <PanelHead icon="plug" title={<span id="programs">{t.plPrograms}</span>} />
      {made && <SecretShown made={made} />}
      {!view.identities.length && <Empty icon="plug" title={t.plNoPrograms} />}
      <ul className="lines">
        {view.identities.map((identity) => (
          <Program key={identity.id} identity={identity} view={view} act={act} onSecret={setMade} />
        ))}
      </ul>
      <AddProgram view={view} act={act} onSecret={setMade} />
    </section>
  );
}

function AddProgram({ view, act, onSecret }: { view: View; act: Act; onSecret: (made: Secret) => void }) {
  const t = useText();
  const word = useWords();
  const [connection, setConnection] = useState<'oauth' | 'server'>('oauth');
  return (
    <Fold label={t.plAddProgram} icon="plus" look="primary">
      <form
        className="stack"
        onSubmit={onSend((fields) =>
          act(
            {
              action: 'identity-create',
              identity: {
                name: text(fields, 'name'),
                role: text(fields, 'role'),
                connection,
                redirectUris: connection === 'oauth' ? linesOf(text(fields, 'redirects')) : [],
                companies: companiesOf(fields),
                shared: fields.get('shared') === 'on',
              },
              proof: proofFrom(fields),
            },
            onSecret,
          ),
        )}
      >
        <label>
          {t.plName}
          <input name="name" maxLength={60} required />
        </label>
        <fieldset className="stack tight">
          <legend>{t.plRole}</legend>
          {roles.map((role, at) => (
            <label className="toggle" key={role}>
              <input type="radio" name="role" value={role} defaultChecked={at === 0} />
              {word(`plRole_${role}`)}
            </label>
          ))}
        </fieldset>
        <fieldset className="stack tight">
          <legend>{t.plConnection}</legend>
          {(['oauth', 'server'] as const).map((one) => (
            <label className="toggle" key={one}>
              <input type="radio" checked={connection === one} onChange={() => setConnection(one)} />
              {one === 'oauth' ? t.plConnectionOauth : t.plConnectionServer}
            </label>
          ))}
        </fieldset>
        {connection === 'oauth' && (
          <label>
            {t.plRedirects}
            <textarea name="redirects" rows={3} dir="ltr" required />
          </label>
        )}
        <label className="toggle">
          <input type="checkbox" name="shared" />
          {t.plShared}
        </label>
        <p className="small muted">{t.plSharedHelp}</p>
        <Companies businesses={view.businesses} chosen={null} />
        <ProofFields needsCode={view.needsCode} />
        <div>
          <Save>{t.plCreate}</Save>
        </div>
      </form>
    </Fold>
  );
}

function Program({
  identity,
  view,
  act,
  onSecret,
}: {
  identity: Identity;
  view: View;
  act: Act;
  onSecret: (made: Secret) => void;
}) {
  const t = useText();
  const word = useWords();
  const { ask, busy } = useSession();
  const { date } = useDays();
  const revoked = !!identity.revoked_at;
  const allowed = view.roleScopes[identity.role];
  const remove = async () => {
    const yes = await ask({
      title: t.plRemove,
      detail: fill(t.plRemoveAsk, { name: identity.name }),
      confirm: t.plRemove,
    });
    if (yes) await act({ action: 'identity-revoke', id: identity.id });
  };
  return (
    <li className="line line-wraps">
      <div className="stack tight line-field">
        <strong>
          <bdi>{identity.name}</bdi>
        </strong>
        <span className="small muted">
          {word(`plRoleShort_${identity.role}`)} · {word(`plEnv_${identity.environment}`)} ·{' '}
          {identity.last_used_at ? fill(t.plLastUsed, { date: date(identity.last_used_at) }) : t.plNeverUsed}
        </span>
        <State tone={revoked ? 'off' : identity.stopped_at ? 'bad' : 'good'}>
          {revoked
            ? t.plRevoked
            : identity.stopped_at
              ? fill(t.plStoppedOne, { reason: identity.stop_reason ?? '' })
              : t.plActive}
        </State>
        {identity.shared && <span className="small">{t.plSharedTag}</span>}
        {!revoked && !identity.shared && identity.role !== 'reviewer' && (
          <>
            {identity.role === 'executor' &&
              (!identity.scopes.includes('operations.execute') || !identity.actions.length) && (
                <span className="small notice">{t.plCannotSubmit}</span>
              )}
            {identity.role === 'drafter' && !identity.scopes.includes('proposals.draft') && (
              <span className="small notice">{t.plCannotDraft}</span>
            )}
          </>
        )}
        {!revoked && (
          <ul className="tags" aria-label={t.plScopes}>
            {identity.scopes.map((scope) => (
              <li key={scope}>{word(scopeWord(scope))}</li>
            ))}
            {identity.actions.map((action) => (
              <li key={action}>{word(`plAction_${action}`)}</li>
            ))}
          </ul>
        )}
        <span className="small muted">
          {t.plClientId}: <Id>{identity.client_id}</Id>
        </span>
      </div>
      {!revoked && (
        <div className="actions">
          <Fold label={t.plRights} look="text">
            <form
              className="stack"
              onSubmit={onSend((fields) =>
                act({
                  action: 'identity-rights',
                  rights: {
                    id: identity.id,
                    name: text(fields, 'name'),
                    scopes: fields.getAll('scope').map(String),
                    actions: fields.getAll('act').map(String),
                    companies: companiesOf(fields),
                    redirectUris: identity.connection === 'oauth' ? linesOf(text(fields, 'redirects')) : [],
                    shared: fields.get('shared') === 'on',
                  },
                  proof: proofFrom(fields),
                }),
              )}
            >
              <label>
                {t.plName}
                <input name="name" maxLength={60} defaultValue={identity.name} required />
              </label>
              <fieldset className="stack tight">
                <legend>{t.plScopes}</legend>
                <div className="ticks">
                  {scopes
                    .filter((scope) => allowed.includes(scope))
                    .map((scope) => (
                      <label className="toggle" key={scope}>
                        <input
                          type="checkbox"
                          name="scope"
                          value={scope}
                          defaultChecked={identity.scopes.includes(scope)}
                          disabled={identity.shared && writeScopes.includes(scope)}
                        />
                        {word(scopeWord(scope))}
                      </label>
                    ))}
                </div>
              </fieldset>
              {identity.role === 'executor' && (
                <fieldset className="stack tight">
                  <legend>{t.plActions}</legend>
                  <div className="ticks">
                    {actions.map((action) => (
                      <label className="toggle" key={action}>
                        <input
                          type="checkbox"
                          name="act"
                          value={action}
                          defaultChecked={identity.actions.includes(action)}
                        />
                        {word(`plAction_${action}`)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {identity.connection === 'oauth' && (
                <label>
                  {t.plRedirects}
                  <textarea
                    name="redirects"
                    rows={3}
                    dir="ltr"
                    defaultValue={identity.redirect_uris.join('\n')}
                  />
                </label>
              )}
              <label className="toggle">
                <input type="checkbox" name="shared" defaultChecked={identity.shared} />
                {t.plShared}
              </label>
              <Companies businesses={view.businesses} chosen={identity.companies} />
              <ProofFields needsCode={view.needsCode} />
              <div>
                <Save>{t.plSaveRights}</Save>
              </div>
            </form>
          </Fold>
          <Fold label={t.plNewSecret} look="text">
            <form
              className="stack"
              onSubmit={onSend((fields) =>
                act({ action: 'identity-rotate', id: identity.id, proof: proofFrom(fields) }, onSecret),
              )}
            >
              <p className="muted">{t.plNewSecretHelp}</p>
              <ProofFields needsCode={view.needsCode} />
              <div>
                <Save>{t.plNewSecret}</Save>
              </div>
            </form>
          </Fold>
          {identity.stopped_at ? (
            <Fold key="start" label={t.plStart} look="text">
              <form
                className="stack"
                onSubmit={onSend((fields) =>
                  act({ action: 'identity-lift', id: identity.id, proof: proofFrom(fields) }),
                )}
              >
                <ProofFields needsCode={view.needsCode} />
                <div>
                  <Save>{t.plStart}</Save>
                </div>
              </form>
            </Fold>
          ) : (
            <Fold key="stop" label={t.plStop} look="text">
              <form
                className="stack"
                onSubmit={onSend((fields) =>
                  act({ action: 'identity-stop', id: identity.id, reason: text(fields, 'reason') }),
                )}
              >
                <label>
                  {t.plReason}
                  <input name="reason" minLength={3} maxLength={300} required />
                </label>
                <div>
                  <Save className="danger">{t.plStop}</Save>
                </div>
              </form>
            </Fold>
          )}
          <button type="button" className="text with-icon" disabled={busy} onClick={() => void remove()}>
            <Icon name="trash" size={20} />
            {t.plRemove}
          </button>
        </div>
      )}
    </li>
  );
}

function Addresses({ view }: { view: View }) {
  const t = useText();
  const rows = [
    [t.plConnectMcp, view.addresses.mcp],
    [t.plConnectAuthorize, view.addresses.authorize],
    [t.plConnectToken, view.addresses.token],
    [t.plConnectApi, view.addresses.api],
    [t.plConnectOpenapi, view.addresses.openapi],
  ] as const;
  return (
    <section className="panel stack" aria-labelledby="addresses">
      <PanelHead icon="link" title={<span id="addresses">{t.plConnect}</span>} />
      <ul className="lines">
        {rows.map(([label, value]) => (
          <li className="line line-wraps" key={label}>
            <div className="stack tight line-field">
              <span className="small muted">{label}</span>
              <Id>{value}</Id>
            </div>
            <CopyButton value={value} name={label} look="quiet" />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Record({ view, onFilter }: { view: View; onFilter: (query: string) => void }) {
  const t = useText();
  const word = useWords();
  const { date } = useDays();
  const [chosen, setChosen] = useState('');
  const names = new Map(view.businesses.map((one) => [one.id, one.name]));
  const programs = new Map(view.identities.map((one) => [one.id, one.name]));
  const who = (event: Event) => programs.get(event.actor) ?? word(`plActor_${event.actorKind}`);
  /** What was done, in words. A step of an operation is named by the step. */
  const did = (action: string) => {
    const step = action.startsWith('operation.') && word(`plStep_${action.slice(10)}`, '');
    return step ? `${t.plDidStep}: ${step}` : word(`plDid_${action.replaceAll('.', '_')}`, action);
  };
  return (
    <section className="panel stack" aria-labelledby="record">
      <PanelHead icon="history" title={<span id="record">{t.plRecord}</span>}>
        {!view.auditBrokenAt && <State tone="good">{t.plChainOk}</State>}
      </PanelHead>
      <p className="small muted">{t.plRecordHelp}</p>
      <form
        className="fields"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const query = new URLSearchParams();
          for (const name of ['business', 'operation', 'from', 'to'])
            if (text(fields, name)) query.set(name, text(fields, name));
          const made = query.size ? `&${query}` : '';
          setChosen(made);
          onFilter(made);
        }}
      >
        <label>
          {t.plBusiness}
          <select name="business" defaultValue="">
            <option value="">{t.plAll}</option>
            {view.businesses.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.plOperationId}
          <input name="operation" dir="ltr" pattern="op_[0-9a-f]{24}" />
        </label>
        <label>
          {t.plFrom}
          <input type="date" name="from" />
        </label>
        <label>
          {t.plTo}
          <input type="date" name="to" />
        </label>
        <div>
          <button className="quiet">{t.plShow}</button>
        </div>
      </form>
      {!view.record.events.length ? (
        <p className="muted">{t.plRecordEmpty}</p>
      ) : (
        <NumberTable role="region" aria-label={t.plRecord}>
          <table className="numbers is-record">
            <thead>
              <tr>
                {[t.plWhen, t.plWho, t.plWhat, t.plBusiness, t.plOutcome].map((heading) => (
                  <th scope="col" key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.record.events.map((event) => (
                <tr key={event.seq}>
                  <th scope="row">{date(event.at)}</th>
                  <td>
                    <bdi>{who(event)}</bdi>
                  </td>
                  <td>
                    {did(event.action)}
                    {event.operationId && (
                      <span className="small muted stacked">
                        <Id>{event.operationId}</Id>
                      </span>
                    )}
                  </td>
                  <td>{event.businessId && <bdi>{names.get(event.businessId) ?? event.businessId}</bdi>}</td>
                  <td>
                    {word(`plOutcome_${event.outcome}`)}
                    {event.reason && <span className="small muted"> · {word(event.reason)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      )}
      {view.record.next && (
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() => onFilter(`${chosen}&before=${view.record.next}`)}
          >
            {t.plOlder}
          </button>
        </div>
      )}
    </section>
  );
}
