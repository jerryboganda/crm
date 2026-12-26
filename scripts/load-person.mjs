const second = 1000;
const beat = 50 * second;
const wholeEvery = 10 * second;
export const longest = 10 * 60 * second;
export const markForm = /\b[qr]-[0-9a-f]{12}\b/g;

const everything = { all: true, chats: null };
const both = (one, other) =>
  one
    ? {
        all: one.all || other.all,
        chats: one.chats && other.chats && [...new Set([...one.chats, ...other.chats])],
      }
    : other;
const routeOf = (method, path) =>
  `${method} ${path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '[id]')}`;

export class Refusal extends Error {
  constructor(route, status, text) {
    super(`${route} answered ${status}: ${text.slice(0, 200)}`);
    this.status = status;
  }
}

/** Requests of one browser: it keeps the sign-in, and `note` hears how long each one took. */
export class Browser {
  constructor({ base, origin, address, note }) {
    Object.assign(this, { base, origin, address, note });
    this.cookies = new Map();
    this.workspace = '';
    this.gone = new AbortController();
  }

  get headers() {
    return {
      'x-forwarded-for': this.address,
      'x-workspace': this.workspace,
      cookie: [...this.cookies].map((pair) => pair.join('=')).join('; '),
    };
  }

  async ask(path, body) {
    const method = body ? 'POST' : 'GET';
    const route = routeOf(method, path);
    const began = performance.now();
    let status = 0;
    try {
      const answer = await fetch(this.base + path, {
        method,
        redirect: 'manual',
        signal: AbortSignal.any([this.gone.signal, AbortSignal.timeout(30 * second)]),
        headers: {
          ...this.headers,
          ...(body && { origin: this.origin, 'content-type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      });
      const text = await answer.text();
      status = answer.status;
      for (const cookie of answer.headers.getSetCookie()) {
        const [name, ...value] = cookie.split(';')[0].split('=');
        this.cookies.set(name, value.join('='));
      }
      if (!answer.ok) throw new Refusal(route, status, text);
      return JSON.parse(text);
    } finally {
      if (status || !this.gone.signal.aborted)
        this.note({ who: this, route, status, took: performance.now() - began });
    }
  }
}

/**
 * One person with the inbox open. Asks the server for what app/ui/live.ts, data.ts, seen.ts and presence.tsx ask, at
 * the same moments, and draws nothing. Change it together with them. `shown` hears every mark when it first arrives.
 */
export class Person extends Browser {
  constructor({ shown, broke, renewed, ...rest }) {
    super(rest);
    Object.assign(this, { shown, broke, renewed });
    /** When each mark was first on this screen. */
    this.marks = new Map();
    this.delivered = new Map();
    this.chatOf = new Map();
    this.twice = new Set();
    this.known = undefined;
    this.unreported = [];
    this.watchers = new Set();
    this.turns = {};
    this.chat = undefined;
    this.record = undefined;
    this.connected = false;
    this.waiting = null;
    this.last = this.whole = this.loading = 0;
    this.saving = false;
    this.writing = false;
    this.tries = 0;
  }

  async start() {
    await this.reload();
    this.watchedFrom = Date.now();
    this.listen();
    this.poll = setInterval(() => {
      const quiet = this.connected ? (this.waiting ? 5 : 60) * second : 15 * second;
      if (Date.now() - this.last >= quiet) this.soon(everything);
      if (this.stream && Date.now() - this.heard > beat) this.stream.abort();
    }, 3 * second);
    this.presence = setInterval(() => this.chat && this.tell(), 25 * second);
  }

  stop() {
    this.over = true;
    this.gone.abort();
    for (const timer of [this.poll, this.presence]) clearInterval(timer);
    for (const timer of [this.timer, this.later, this.report, this.again]) clearTimeout(timer);
  }

  async listen() {
    if (this.over) return;
    const stream = (this.stream = new AbortController());
    const began = Date.now();
    this.heard = began;
    let ready = false;
    try {
      const answer = await fetch(`${this.base}/api/live?workspace=${this.workspace}`, {
        headers: this.headers,
        signal: AbortSignal.any([this.gone.signal, stream.signal]),
      });
      if (!answer.ok) throw new Refusal('GET /api/live', answer.status, '');
      let held = '';
      for await (const text of answer.body.pipeThrough(new TextDecoderStream())) {
        const events = (held + text).split('\n\n');
        held = events.pop();
        this.heard = Date.now();
        for (const event of events) {
          const kind = /^event: (.*)$/m.exec(event)?.[1];
          if (kind === 'ready') {
            ready = this.connected = true;
            this.tries = 0;
            this.soon(everything);
          } else if (!kind) this.hear(JSON.parse(/^data: (.*)$/m.exec(event)[1]));
        }
      }
    } catch {}
    this.connected = false;
    this.stream = undefined;
    if (this.over) return;
    // The server ends every line after ten minutes. Anything sooner is a fault.
    if (ready && Date.now() - began > longest - 5 * second) this.renewed();
    else this.broke();
    const pause = this.tries ? Math.min(30 * second, second * 2 ** this.tries) : second;
    this.tries++;
    this.again = setTimeout(() => this.listen(), pause * (0.3 + Math.random() * 0.7));
  }

  hear(update) {
    if (update.lists || update.messages.length)
      this.soon({ all: !!update.all, chats: update.messages.length ? update.messages : null });
    if (this.chat && update.presence.includes(this.chat))
      this.quietly(this.ask(`/api/conversations/${this.chat}/presence`));
  }

  /** `note` has written down what went wrong. The app shows it on the screen and asks again later. */
  quietly(work) {
    return work.catch(() => undefined);
  }

  soon(news) {
    if (this.over) return;
    this.waiting = both(this.waiting, news);
    this.timer ??= setTimeout(() => void this.look(), Math.max(0, second - (Date.now() - this.last)));
  }

  async look() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const now = (this.last = Date.now());
    if (!this.waiting || this.saving || this.over) return;
    if (now - this.loading < 15 * second) return;
    const news = this.waiting;
    this.waiting = null;
    this.loading = now;
    if (news.all) {
      this.whole = now;
      clearTimeout(this.later);
      this.later = undefined;
    } else
      this.later ??= setTimeout(
        () => {
          this.later = undefined;
          this.soon(everything);
        },
        Math.max(1.5 * second, this.whole + wholeEvery - now) + Math.random() * 2 * second,
      );
    let loaded = true;
    try {
      if (news.all) await this.reload();
      else {
        this.list();
        if (this.chat && (!news.chats || news.chats.includes(this.chat))) this.thread();
        await this.ask('/api/live/counts');
      }
    } catch {
      loaded = false;
    }
    if (this.loading === now) this.loading = 0;
    if (!loaded) this.waiting = both(this.waiting, news);
    else if (this.waiting) this.soon(this.waiting);
  }

  /** The whole screen: the business, then every list and record that is open. */
  async reload() {
    const snapshot = await this.ask('/api/workspace');
    this.list();
    this.quietly(this.ask('/api/labels'));
    if (!this.chat) return;
    this.thread();
    if (this.record) this.quietly(this.ask(`/api/contacts/${this.record.contact.id}/matches`));
    const chat = this.chat;
    if (!this.reading && snapshot.notices.some(({ conversation }) => conversation === chat)) {
      this.reading = true;
      await this.quietly(this.ask('/api/workspace', { action: 'read-notices', conversation: chat }));
      this.reading = false;
      this.soon(everything);
    }
  }

  /** Only the newest answer reaches the screen, as in `useAnswers`. */
  async newest(kind, path) {
    const turn = (this.turns[kind] ??= { asked: 0, shown: 0 });
    const mine = ++turn.asked;
    const answer = await this.quietly(this.ask(path));
    if (!answer || mine < turn.shown) return;
    turn.shown = mine;
    return answer;
  }

  async list() {
    const page = await this.newest('list', '/api/inbox?queue=all');
    if (!page) return;
    for (const { conversation, detail } of page.rows)
      for (const mark of detail?.match(markForm) ?? []) {
        this.chatOf.set(mark, conversation);
        this.saw(mark);
      }
    this.arrived(page.rows.map(({ message }) => message));
  }

  async thread() {
    const chat = this.chat;
    const record = await this.newest(chat, `/api/conversations/${chat}`);
    if (!record || chat !== this.chat) return;
    if (!this.record) this.quietly(this.ask(`/api/contacts/${record.contact.id}/matches`));
    this.record = record;
    const here = new Set();
    for (const { text, state } of record.messages)
      for (const mark of text.match(markForm) ?? []) {
        if (here.has(mark)) this.twice.add(mark);
        here.add(mark);
        this.chatOf.set(mark, chat);
        if (['delivered', 'read'].includes(state) && !this.delivered.has(mark))
          this.delivered.set(mark, Date.now());
        this.saw(mark);
      }
    this.arrived(record.messages.flatMap(({ id, direction }) => (direction === 'incoming' ? [id] : [])));
    for (const watcher of this.watchers) watcher();
  }

  saw(mark) {
    if (this.marks.has(mark)) return;
    this.marks.set(mark, Date.now());
    this.shown?.(this, mark);
    for (const watcher of this.watchers) watcher();
  }

  /** Reports new messages after four seconds, as the app does for the operator's figures. */
  arrived(ids) {
    const first = !this.known;
    this.known ??= new Set();
    for (const id of ids) {
      if (!id || this.known.has(id)) continue;
      this.known.add(id);
      if (!first) this.unreported.push({ id, at: Date.now() });
    }
    if (!this.unreported.length) return;
    this.report ??= setTimeout(() => {
      this.report = undefined;
      const messages = this.unreported.splice(0).slice(-100);
      const now = Date.now();
      this.quietly(
        this.ask('/api/live/seen', {
          messages: messages.map(({ id, at }) => ({
            id,
            ago: (now - at) / second,
            watched: Math.max(0, at - this.watchedFrom) / second,
          })),
        }),
      );
    }, 4 * second);
  }

  /** Waits until `ready` answers something, or gives up. */
  until(ready, patience) {
    return new Promise((resolve) => {
      const look = () => {
        const found = ready();
        if (found) done(found);
      };
      const done = (found) => {
        clearTimeout(timer);
        this.watchers.delete(look);
        resolve(found);
      };
      const timer = setTimeout(() => done(undefined), patience);
      this.watchers.add(look);
      look();
    });
  }

  tell() {
    return this.quietly(this.ask(`/api/conversations/${this.chat}/presence`, { replying: this.writing }));
  }

  async open(chat) {
    if (this.chat !== chat) {
      if (this.chat) this.quietly(this.ask(`/api/conversations/${this.chat}/presence`, { left: true }));
      this.chat = chat;
      this.record = undefined;
      this.tell();
      this.thread();
    }
    return this.until(() => this.record, 30 * second);
  }

  /** Nothing loads while something is being saved, and everything does afterwards. */
  async save(path, body) {
    this.saving = true;
    try {
      const saved = await this.ask(path, body);
      await this.quietly(this.reload());
      return saved;
    } finally {
      this.saving = false;
      if (this.waiting && !this.timer) this.soon(this.waiting);
    }
  }
}
