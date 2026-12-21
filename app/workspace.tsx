'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Snapshot } from '../src/workspace';
import { ar, en } from './language';

type Locale = 'en' | 'ar';
type View = 'today' | 'inbox' | 'customers';
type Filter = 'all' | 'unread' | 'followups' | 'due' | 'awaiting';
type Quote = { ref: string; url: string; offer: { name: string; amount: number; currency: string } };
const stages: Record<string, keyof typeof en> = {
  New: 'new',
  Interested: 'interested',
  'Offer sent': 'offered',
  'Awaiting payment': 'awaiting',
  Paid: 'paidStage',
  Fulfilled: 'fulfilled',
  Lost: 'lost',
};
const taskStates: Record<string, keyof typeof en> = {
  scheduled: 'scheduled',
  cancelled: 'cancelled',
  done: 'completed',
};

export default function Workspace() {
  const [locale, setLocale] = useState<Locale>('en');
  const [snapshot, setSnapshot] = useState<Snapshot | null>();
  const [view, setView] = useState<View>('today');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState('');
  const [opportunity, setOpportunity] = useState('');
  const [search, setSearch] = useState('');
  const [signup, setSignup] = useState(false);
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<keyof typeof en>();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState(false);
  const [quote, setQuote] = useState<Quote>();
  const [checkout, setCheckout] = useState('');
  const [invitation, setInvitation] = useState<{ workspace: string; token: string }>();
  const [inviteLink, setInviteLink] = useState('');
  const t = locale === 'ar' ? ar : en;
  const activeId = snapshot?.active?.id ?? '';
  const draftKey = `crm:draft:${activeId}:${selected}`;

  async function refresh(id = '') {
    const response = await fetch('/api/workspace', { headers: { 'x-workspace': id }, cache: 'no-store' });
    if (response.status === 401) return setSnapshot(null);
    if (!response.ok) throw new Error((await response.json()).error);
    const current: Snapshot = await response.json();
    setSnapshot(current);
    if (current.active) localStorage.setItem('crm:active', current.active.id);
    return current;
  }

  useEffect(() => {
    setLocale(localStorage.getItem('crm:locale') === 'ar' ? 'ar' : 'en');
    refresh(localStorage.getItem('crm:active') ?? '').catch(() =>
      refresh().catch(() => setFeedback('unavailable')),
    );
    const opened = new URLSearchParams(location.search).get('checkout');
    if (opened) setCheckout(opened);
    const invite = location.hash.match(/^#invite=([a-f0-9-]{36})\.([a-f0-9]{64})$/);
    if (invite) {
      setInvitation({ workspace: invite[1], token: invite[2] });
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  useEffect(() => {
    setDraft(localStorage.getItem(draftKey) ?? '');
  }, [draftKey]);

  function edit(value: string) {
    setDraft(value);
    if (value) localStorage.setItem(draftKey, value);
    else localStorage.removeItem(draftKey);
  }

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await operation();
    } catch (error) {
      const key = error instanceof Error ? error.message : 'unavailable';
      setFeedback(
        !navigator.onLine ? 'offline' : Object.hasOwn(t, key) ? (key as keyof typeof en) : 'unavailable',
      );
      if (key === 'changed') await refresh(activeId).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function post(path: string, body: object, workspace = activeId) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-workspace': workspace },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(path.startsWith('/api/auth/') ? 'signInError' : result.error);
    return result;
  }

  function submit(event: FormEvent<HTMLFormElement>, operation: (form: FormData) => Promise<void>) {
    event.preventDefault();
    void run(() => operation(new FormData(event.currentTarget)));
  }

  function open(id: string) {
    setSelected(id);
    setView('inbox');
    setOpportunity('');
    setQuote(undefined);
    setNote(false);
  }

  const language = (
    <button
      className="quiet"
      onClick={() => {
        const next = locale === 'en' ? 'ar' : 'en';
        setLocale(next);
        localStorage.setItem('crm:locale', next);
      }}
    >
      {t.language}
    </button>
  );
  const status = (
    <p
      className={feedback && !['saved', 'positive'].includes(feedback) ? 'notice warning' : 'notice'}
      role="status"
    >
      {feedback ? t[feedback] : busy ? t.loading : ''}
    </p>
  );

  if (snapshot === undefined)
    return (
      <main className="entry">
        <h1>{t.brand}</h1>
        <p>{feedback ? t[feedback] : t.loading}</p>
      </main>
    );
  if (snapshot === null)
    return (
      <main className="entry">
        <header>
          <span className="wordmark">{t.brand}</span>
          {language}
        </header>
        <div className="entry-grid">
          <div>
            <span className="flag">{t.demo}</span>
            <h1>{t.loginTitle}</h1>
            <p className="intro">{t.loginText}</p>
          </div>
          <form
            className="card stack"
            onSubmit={(event) =>
              submit(event, async (fields) => {
                await post(`/api/auth/${signup ? 'sign-up' : 'sign-in'}/email`, Object.fromEntries(fields));
                await refresh();
              })
            }
          >
            <h2>{signup ? t.signUp : t.signIn}</h2>
            {signup && (
              <label>
                {t.name}
                <input name="name" autoComplete="name" maxLength={140} required />
              </label>
            )}
            <label>
              {t.email}
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder={t.exampleEmail}
                maxLength={254}
                required
              />
            </label>
            <label>
              {t.password}
              <input
                name="password"
                type="password"
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={12}
                maxLength={128}
                required
              />
            </label>
            {signup && <p className="muted small">{t.synthetic}</p>}
            <button className="primary" disabled={busy}>
              {signup ? t.signUp : t.signIn}
            </button>
            <button className="quiet" disabled={busy} type="button" onClick={() => setSignup(!signup)}>
              {signup ? t.signIn : t.signUp}
            </button>
            {status}
          </form>
        </div>
      </main>
    );

  if (invitation)
    return (
      <main className="entry">
        <header>
          <span className="wordmark">{t.brand}</span>
          {language}
        </header>
        <section className="card stack setup">
          <h1>{t.accept}</h1>
          <span className="flag">{t.demo}</span>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post(
                  '/api/workspace',
                  { action: 'join', token: invitation.token },
                  invitation.workspace,
                );
                await refresh(invitation.workspace);
                setInvitation(undefined);
              })
            }
          >
            {t.accept}
          </button>
          <button className="quiet" disabled={busy} onClick={() => setInvitation(undefined)}>
            {t.cancel}
          </button>
          {status}
        </section>
      </main>
    );

  if (setup || !snapshot.active)
    return (
      <main className="entry">
        <header>
          <span className="wordmark">{t.brand}</span>
          {language}
        </header>
        <form
          className="card stack setup"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              const created = await post('/api/workspace', {
                action: 'create',
                locale,
                ...Object.fromEntries(fields),
              });
              setSelected('');
              await refresh(created.id);
              setSetup(false);
              setView('today');
            })
          }
        >
          <span className="flag">{t.demo}</span>
          <h1>{t.setup}</h1>
          <label>
            {t.business}
            <input name="name" required maxLength={140} />
          </label>
          <label>
            {t.template}
            <select name="template">
              <option value="blank">{t.blank}</option>
              <option value="education">{t.education}</option>
              <option value="retail">{t.retail}</option>
            </select>
          </label>
          <label>
            {t.currency}
            <select name="currency" defaultValue="USD">
              {Intl.supportedValuesOf('currency').map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {t.create}
          </button>
          {setup && (
            <button className="quiet" type="button" onClick={() => setSetup(false)}>
              {t.cancel}
            </button>
          )}
          {!setup && (
            <button
              className="quiet"
              type="button"
              onClick={() =>
                void run(async () => {
                  await post('/api/auth/sign-out', {});
                  setSnapshot(null);
                })
              }
            >
              {t.signOut}
            </button>
          )}
          {status}
        </form>
      </main>
    );

  const {
    active,
    workspaces,
    conversations,
    messages,
    opportunities,
    tasks,
    products,
    orders,
    summary,
    staff,
  } = snapshot;
  const conversation = conversations.find(({ id }) => id === selected);
  const timeline = messages.filter(({ conversation_id }) => conversation_id === selected);
  const deals = opportunities.filter(({ conversation_id }) => conversation_id === selected);
  const deal = deals.find(({ id }) => id === opportunity) ?? deals[0];
  const dealTasks = tasks.filter(({ opportunity_id }) => opportunity_id === deal?.id);
  const now = Date.now();
  const assignedTasks = tasks.filter(({ status }) => status === 'scheduled');
  const overdue = assignedTasks.filter(({ due_at }) => Date.parse(due_at) <= now);
  const due = assignedTasks.filter(({ due_at }) => Date.parse(due_at) > now);
  const unpaid = opportunities.filter(({ stage }) => stage === 'Awaiting payment');
  const unanswered = conversations.filter(
    ({ id }) =>
      messages.filter((row) => row.conversation_id === id && row.direction !== 'note').at(-1)?.direction ===
      'incoming',
  );
  const unpaidIds = new Set(unpaid.map(({ conversation_id }) => conversation_id));
  const taskIds = (rows: typeof tasks) =>
    new Set(
      opportunities
        .filter(({ id }) => rows.some(({ opportunity_id }) => opportunity_id === id))
        .map(({ conversation_id }) => conversation_id),
    );
  const filtered = {
    all: conversations,
    unread: unanswered,
    followups: conversations.filter(({ id }) => taskIds(overdue).has(id)),
    due: conversations.filter(({ id }) => taskIds(due).has(id)),
    awaiting: conversations.filter(({ id }) => unpaidIds.has(id)),
  };
  const results = filtered[view === 'customers' ? 'all' : filter].filter(({ name, phone }) =>
    `${name} ${phone ?? ''}`.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)),
  );
  const money = (amount: number, currency: string) => {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
    return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  };
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  const order = orders.find(({ ref }) => ref === checkout);
  const pending = orders.filter(({ opportunity_id }) => opportunity_id === deal?.id);
  const work = [
    { key: 'unread', count: unanswered.length },
    { key: 'followups', count: overdue.length },
    { key: 'due', count: due.length },
    { key: 'awaiting', count: unpaid.length },
  ] as const;
  const write = async (action: object) => {
    await post('/api/workspace', action);
    await refresh(activeId);
    setFeedback('saved');
  };

  return (
    <div className="shell">
      <aside className="nav">
        <span className="wordmark">{t.brand}</span>
        <label>
          {t.workspace}
          <select
            value={activeId}
            disabled={busy}
            onChange={(event) => {
              const id = event.target.value;
              void run(async () => {
                setSelected('');
                setOpportunity('');
                setQuote(undefined);
                setCheckout('');
                setFilter('all');
                setSearch('');
                setInviteLink('');
                await refresh(id);
                setView('today');
              });
            }}
          >
            {workspaces.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <nav aria-label={t.workspace}>
          {(['today', 'inbox', 'customers'] as const).map((part) => (
            <button
              key={part}
              aria-current={view === part ? 'page' : undefined}
              disabled={busy}
              onClick={() => {
                setView(part);
                if (part === 'inbox') setFilter('all');
              }}
            >
              {t[part]}
            </button>
          ))}
        </nav>
        <div className="nav-footer">
          <button disabled={busy} onClick={() => setSetup(true)}>
            {t.newWorkspace}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/auth/sign-out', {});
                localStorage.removeItem('crm:active');
                for (const key of Object.keys(localStorage))
                  if (key.startsWith('crm:draft:')) localStorage.removeItem(key);
                setSnapshot(null);
                setSelected('');
                setCheckout('');
                setSearch('');
                setFilter('all');
                setInviteLink('');
              })
            }
          >
            {t.signOut}
          </button>
        </div>
      </aside>
      <main className="content">
        <header className="top">
          <div>
            <div className="muted">{active.name}</div>
            <h1>{t[view]}</h1>
          </div>
          <div className="top-actions">
            <span className="flag">{t.demo}</span>
            {language}
            <button
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await refresh(activeId);
                })
              }
            >
              {t.refreshing}
            </button>
          </div>
        </header>
        {status}
        {order && (
          <section className="card checkout" aria-label={t.checkPayment}>
            <div>
              <h2>{t.checkPayment}</h2>
              <p>
                {order.name} · <bdi>{money(order.amount, order.currency)}</bdi>
              </p>
              <p className="muted">{t.sandbox}</p>
            </div>
            <div className="row">
              {order.status === 'awaiting' && ['owner', 'manager'].includes(active.role) && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    if (!confirm(t.testConfirm)) return;
                    void run(async () => {
                      const result = await post('/api/workspace', {
                        action: 'sandbox-payment',
                        ref: order.ref,
                      });
                      const state = await refresh(activeId);
                      setFeedback(
                        result.status === 'applied' ||
                          state?.orders?.some((item) => item.ref === order.ref && item.settled_at)
                          ? 'positive'
                          : 'paymentPending',
                      );
                    });
                  }}
                >
                  {t.testPayment}
                </button>
              )}
              <button className="quiet" onClick={() => setCheckout('')}>
                {t.cancel}
              </button>
            </div>
          </section>
        )}
        {view === 'today' && (
          <>
            <p className="intro">{t.intro}</p>
            <div className="metrics">
              {work.map(({ key, count }) => (
                <button
                  key={key}
                  className="metric"
                  disabled={busy}
                  onClick={() => {
                    setFilter(key);
                    setSelected('');
                    setSearch('');
                    setView('inbox');
                  }}
                >
                  <span>{t[key]}</span>
                  <strong>{new Intl.NumberFormat(locale).format(count)}</strong>
                </button>
              ))}
            </div>
            <section className="card priority">
              <h2>{t.unread}</h2>
              {unanswered.length ? (
                unanswered.map((row) => (
                  <div className="list-row" key={row.id}>
                    <div>
                      <strong>{row.name}</strong>
                      <p className="muted">
                        {messages.filter(({ conversation_id }) => conversation_id === row.id).at(-1)?.text}
                      </p>
                    </div>
                    <button
                      className="quiet"
                      onClick={() => {
                        setFilter('all');
                        open(row.id);
                      }}
                    >
                      {t.open}
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">{t.noItems}</p>
              )}
            </section>
            <section className="card sales">
              <h2>{t.paid}</h2>
              <strong className="total">{summary.sales}</strong>
              <p className="muted">
                {t.net} <bdi>{money(summary.net, active.currency)}</bdi>
              </p>
              {orders
                .filter(({ settled_at }) => settled_at)
                .map((row) => (
                  <div className="list-row" key={row.ref}>
                    <span>{row.name}</span>
                    <bdi>{money(row.amount - row.refunded, row.currency)}</bdi>
                  </div>
                ))}
              {active.role === 'owner' && (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const response = await fetch('/api/exports/sales', {
                        method: 'POST',
                        headers: { 'x-workspace': activeId },
                      });
                      if (!response.ok) throw new Error((await response.json()).error);
                      const url = URL.createObjectURL(await response.blob());
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = 'settled-sales.csv';
                      link.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    })
                  }
                >
                  {t.exportSales}
                </button>
              )}
            </section>
            {active.role === 'owner' && (
              <details className="card">
                <summary>{t.team}</summary>
                <form
                  className="stack"
                  onSubmit={(event) =>
                    submit(event, async (fields) => {
                      const created = await post('/api/workspace', {
                        action: 'invite',
                        ...Object.fromEntries(fields),
                      });
                      setInviteLink(created.url);
                    })
                  }
                >
                  <label>
                    {t.email}
                    <input
                      type="email"
                      autoComplete="off"
                      name="email"
                      required
                      placeholder={t.exampleEmail}
                    />
                  </label>
                  <label>
                    {t.role}
                    <select name="role">
                      <option value="agent">{t.agent}</option>
                      <option value="manager">{t.manager}</option>
                      <option value="finance">{t.finance}</option>
                    </select>
                  </label>
                  <button className="primary" disabled={busy}>
                    {t.invite}
                  </button>
                  {inviteLink && (
                    <label>
                      {t.invitation}
                      <input
                        value={inviteLink}
                        readOnly
                        dir="ltr"
                        onFocus={(event) => event.target.select()}
                      />
                    </label>
                  )}
                </form>
                {staff.map((person) => (
                  <div className="list-row" key={person.user_id}>
                    <span>
                      {person.name} · {t[person.role]}
                    </span>
                    {person.role !== 'owner' && (
                      <button
                        className="quiet"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(t.revokeConfirm))
                            void run(() => write({ action: 'revoke', member: person.user_id }));
                        }}
                      >
                        {t.revoke}
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
          </>
        )}
        {view === 'customers' && (
          <div className="customer-grid">
            <section className="card stack">
              <h2>{t.customers}</h2>
              <label>
                {t.search}
                <input value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              {results.map((row) => (
                <div className="list-row" key={row.id}>
                  <div>
                    <strong>{row.name}</strong>
                    <p dir="ltr" className="phone muted">
                      {row.phone}
                    </p>
                  </div>
                  <button
                    className="quiet"
                    onClick={() => {
                      setFilter('all');
                      open(row.id);
                    }}
                  >
                    {t.open}
                  </button>
                </div>
              ))}
              {!results.length && <p className="muted">{t.empty}</p>}
            </section>
            <section className="card stack">
              <h2>{t.catalogue}</h2>
              {products.map((row) => (
                <div key={row.id} className="list-row">
                  <span>{row.name}</span>
                  <bdi>{money(row.amount, row.currency)}</bdi>
                </div>
              ))}
              {active.role === 'owner' && (
                <details>
                  <summary>{t.addProduct}</summary>
                  <form
                    className="stack"
                    onSubmit={(event) =>
                      submit(event, async (fields) => {
                        await write({
                          action: 'product',
                          sku: fields.get('sku'),
                          name: fields.get('name'),
                          amount: Number(fields.get('amount')),
                        });
                      })
                    }
                  >
                    <label>
                      {t.sku}
                      <input required name="sku" maxLength={140} />
                    </label>
                    <label>
                      {t.name}
                      <input required name="name" maxLength={140} />
                    </label>
                    <label>
                      {t.minor}
                      <input required name="amount" type="number" min="1" max="1000000000" />
                    </label>
                    <button disabled={busy} className="primary">
                      {t.saveProduct}
                    </button>
                  </form>
                </details>
              )}
            </section>
          </div>
        )}
        {view === 'inbox' && (
          <div className={`inbox ${conversation ? 'has-selection' : ''}`}>
            <section className="card queue stack">
              <h2>{filter === 'all' ? t.queue : t[filter]}</h2>
              <label>
                {t.search}
                <input value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              {filter !== 'all' && (
                <button className="quiet" onClick={() => setFilter('all')}>
                  {t.all}
                </button>
              )}
              {results.map((row) => (
                <button
                  className="thread-link"
                  onClick={() => open(row.id)}
                  aria-pressed={row.id === selected}
                  key={row.id}
                >
                  <strong>{row.name}</strong>
                  <span className="muted">{t.original}</span>
                </button>
              ))}
              {!results.length && <p className="muted">{t.empty}</p>}
            </section>
            {!conversation ? (
              <section className="card empty">
                <h2>{t.choose}</h2>
              </section>
            ) : (
              <>
                <section className="card thread">
                  <div className="thread-head">
                    <button className="quiet only-mobile" onClick={() => setSelected('')}>
                      {t.back}
                    </button>
                    <h2>{conversation.name}</h2>
                    <div className="muted">{t.original}</div>
                  </div>
                  <ol aria-label={t.queue} className="timeline">
                    {timeline.map((message) => (
                      <li key={message.id} className={message.direction}>
                        {message.direction === 'note' && <strong className="small">{t.note}</strong>}
                        <p dir="auto">{message.text}</p>
                        <time dateTime={message.created_at}>{date(message.created_at)}</time>
                      </li>
                    ))}
                  </ol>
                  <form
                    className="stack compose"
                    onSubmit={(event) =>
                      submit(event, async () => {
                        await write({
                          action: 'reply',
                          conversation: selected,
                          text: draft,
                          lastMessage: timeline.at(-1)?.id ?? null,
                          request: crypto.randomUUID(),
                          private: note,
                        });
                        edit('');
                      })
                    }
                  >
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={note}
                        onChange={(event) => setNote(event.target.checked)}
                      />
                      {t.note}
                    </label>
                    <label>
                      {note ? t.note : t.compose}
                      <textarea
                        value={draft}
                        dir="auto"
                        onChange={(event) => edit(event.target.value)}
                        maxLength={4000}
                        required
                        rows={4}
                      />
                    </label>
                    <button disabled={busy || !draft.trim()} className={note ? 'quiet' : 'primary'}>
                      {note ? t.saveNote : t.send}
                    </button>
                  </form>
                </section>
                <section className="card context stack">
                  <h2>{t.offers}</h2>
                  {staff.length > 1 && (
                    <form
                      className="stack"
                      key={conversation.assignee}
                      onSubmit={(event) =>
                        submit(event, async (fields) => {
                          await write({
                            action: 'assign',
                            conversation: selected,
                            member: fields.get('member'),
                          });
                        })
                      }
                    >
                      <label>
                        {t.assignee}
                        <select name="member" defaultValue={conversation.assignee}>
                          {staff
                            .filter(({ role }) => role !== 'finance')
                            .map((person) => (
                              <option key={person.user_id} value={person.user_id}>
                                {person.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button className="quiet" disabled={busy}>
                        {t.assign}
                      </button>
                    </form>
                  )}
                  <details>
                    <summary>{t.addDeal}</summary>
                    <form
                      className="stack"
                      onSubmit={(event) =>
                        submit(event, async (fields) => {
                          const created = await post('/api/workspace', {
                            action: 'opportunity',
                            conversation: selected,
                            name: fields.get('name'),
                          });
                          setOpportunity(created.id);
                          setQuote(undefined);
                          await refresh(activeId);
                        })
                      }
                    >
                      <label>
                        {t.dealName}
                        <input name="name" required maxLength={140} />
                      </label>
                      <button className="primary" disabled={busy}>
                        {t.addDeal}
                      </button>
                    </form>
                  </details>
                  {!deal ? (
                    <p className="muted">{t.noOffer}</p>
                  ) : (
                    <>
                      <label>
                        {t.deal}
                        <select
                          value={deal.id}
                          onChange={(event) => {
                            setOpportunity(event.target.value);
                            setQuote(undefined);
                          }}
                        >
                          {deals.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span className="flag">{t[stages[deal.stage]]}</span>
                      <form
                        className="stack"
                        onSubmit={(event) =>
                          submit(event, async (fields) => {
                            const checked = await post('/api/workspace', {
                              action: 'quote',
                              opportunity: deal.id,
                              product: fields.get('product'),
                            });
                            setQuote(checked);
                            await refresh(activeId);
                          })
                        }
                      >
                        <label>
                          {t.product}
                          <select name="product" required>
                            {products.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} · {money(item.amount, item.currency)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          className="primary"
                          disabled={
                            busy || !products.length || ['Lost', 'Paid', 'Fulfilled'].includes(deal.stage)
                          }
                        >
                          {t.quote}
                        </button>
                      </form>
                      {quote && (
                        <div className="offer">
                          <strong>{quote.offer.name}</strong>
                          <p>
                            <bdi>{money(quote.offer.amount, quote.offer.currency)}</bdi>
                          </p>
                          <button
                            className="quiet"
                            onClick={() => {
                              const line =
                                locale === 'ar'
                                  ? `عرضك: ${quote.offer.name} بسعر ${money(quote.offer.amount, quote.offer.currency)}.`
                                  : `Your offer: ${quote.offer.name} for ${money(quote.offer.amount, quote.offer.currency)}.`;
                              edit([draft.trim(), line, quote.url].filter(Boolean).join('\n'));
                              setNote(false);
                            }}
                          >
                            {t.copyDraft}
                          </button>
                        </div>
                      )}
                      {pending.map((item) => (
                        <button className="quiet" key={item.ref} onClick={() => setCheckout(item.ref)}>
                          {t.showCheckout} · {item.name} · {item.settled_at ? t.paidStage : t.awaiting}
                        </button>
                      ))}
                      <details>
                        <summary>{t.staffTask}</summary>
                        <form
                          className="stack"
                          onSubmit={(event) =>
                            submit(event, async (fields) => {
                              await write({
                                action: 'followup',
                                opportunity: deal.id,
                                due: new Date(String(fields.get('due'))).toISOString(),
                                note: fields.get('note'),
                              });
                            })
                          }
                        >
                          <label>
                            {t.time}
                            <input name="due" type="datetime-local" required />
                          </label>
                          <label>
                            {t.taskNote}
                            <input name="note" required maxLength={4000} />
                          </label>
                          <button
                            disabled={busy || ['Lost', 'Paid', 'Fulfilled'].includes(deal.stage)}
                            className="primary"
                          >
                            {t.task}
                          </button>
                        </form>
                      </details>
                      {dealTasks.map((task) => (
                        <div className="reminder" key={task.id}>
                          <strong>{task.note}</strong>
                          <div className="small muted">
                            {date(task.due_at)} · {t[taskStates[task.status]]}
                          </div>
                          {task.status === 'scheduled' && (
                            <button
                              className="quiet"
                              disabled={busy}
                              onClick={() => void run(() => write({ action: 'complete', task: task.id }))}
                            >
                              {t.done}
                            </button>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
