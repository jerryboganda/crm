import { spawn, type ChildProcess } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';

/**
 * The helper behind the `ai-cli` container: it owns the official Claude Code, Codex, Cline and Kilo CLIs, one
 * isolated home folder per account, and the link + code sign-in for each. It never touches the database. The app calls
 * it over the private Docker network with a bearer token; see docs/AI_PROVIDERS.md for the wire contract.
 */

export type CliProvider = 'claude-code' | 'codex' | 'cline' | 'kilo';
export type CliEffort = 'off' | 'low' | 'medium' | 'high' | 'max' | null;

export const cliProviders: CliProvider[] = ['claude-code', 'codex', 'cline', 'kilo'];
const profilePattern = /^[a-z0-9][a-z0-9-]{7,63}$/;

/* ---------- Output parsers (pure, also used by tests) ---------- */

export const stripAnsi = (text: string) =>
  text
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\r/g, '');

const firstUrl = (text: string, hosts: string[]): string | null => {
  for (const match of text.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    try {
      const url = new URL(match[0].replace(/[).,;]+$/, ''));
      if (hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return url.href;
    } catch {
      // Not a URL after all.
    }
  }
  return null;
};

/** `claude auth login --claudeai` prints the authorize link for the person to open. */
export function parseClaudeLoginUrl(text: string): string | null {
  return firstUrl(stripAnsi(text), ['claude.ai', 'anthropic.com']);
}

/** `claude auth status` answers one JSON object. */
export function parseClaudeStatus(raw: string): {
  connected: boolean;
  label: string;
  externalId: string | null;
} {
  let data: any = {};
  try {
    data = JSON.parse(raw.trim());
  } catch {
    return { connected: false, label: '', externalId: null };
  }
  const connected = data?.loggedIn === true;
  if (!connected) return { connected: false, label: '', externalId: null };
  const email = String(data?.email ?? data?.account?.email ?? '').trim();
  const label = String(data?.orgName ?? data?.organizationName ?? data?.organization?.name ?? email ?? '')
    .trim()
    .slice(0, 200);
  const externalId =
    data?.orgId ?? data?.organizationId ?? data?.account?.id ?? data?.accountId ?? (email || null);
  return {
    connected,
    label: label || 'Claude Code',
    externalId: externalId == null ? null : String(externalId).slice(0, 200),
  };
}

export type CliText = { text: string; input: number; output: number };

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** `claude -p --output-format json` answers one result object. */
export function parseClaudeResult(stdout: string): CliText & { error: boolean } {
  let data: any = null;
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start >= 0 && end >= start) {
    try {
      data = JSON.parse(stdout.slice(start, end + 1));
    } catch {
      data = null;
    }
  }
  if (!data) return { text: '', input: 0, output: 0, error: true };
  return {
    text: typeof data.result === 'string' ? data.result : '',
    input:
      num(data.usage?.input_tokens) +
      num(data.usage?.cache_read_input_tokens) +
      num(data.usage?.cache_creation_input_tokens),
    output: num(data.usage?.output_tokens),
    error: data.is_error === true || data.subtype === 'error_during_execution' || data.type === 'error',
  };
}

/** `codex login --device-auth` prints the device link and one-time code. */
export function parseCodexDevice(text: string): { url: string; code: string } | null {
  const plain = stripAnsi(text);
  const url = firstUrl(plain, ['auth.openai.com', 'openai.com']);
  const code = plain.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,6})\b/)?.[1] ?? null;
  return url && code ? { url, code } : null;
}

export function parseCodexLoginStatus(raw: string, exitCode: number | null) {
  const plain = stripAnsi(raw).trim();
  const connected = exitCode === 0 && plain.length > 0 && !/not logged in|logged out/i.test(plain);
  const first =
    plain
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean) ?? '';
  return { connected, label: (first || 'ChatGPT Codex').slice(0, 200), externalId: null as string | null };
}

/** `codex app-server` model/list answer. */
export type CliModelInfo = {
  id: string;
  name: string;
  featured: boolean;
  contextLimit: number | null;
  efforts?: string[];
  defaultEffort?: string;
};

export function parseCodexModels(jsonl: string): CliModelInfo[] {
  let found: CliModelInfo[] = [];
  for (const line of jsonl.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const event = JSON.parse(trimmed);
      const data = event?.result?.data;
      if (!Array.isArray(data)) continue;
      found = data
        .map((raw: any) => {
          const id = String(raw?.id ?? raw?.model ?? '').trim();
          if (!id) return null;
          const efforts = Array.isArray(raw?.supportedReasoningEfforts)
            ? raw.supportedReasoningEfforts
                .map((entry: any) => String(entry?.reasoningEffort ?? '').trim())
                .filter(Boolean)
            : undefined;
          const item: CliModelInfo = {
            id,
            name: String(raw?.displayName ?? id).slice(0, 200),
            featured: Boolean(raw?.isDefault),
            contextLimit: null,
          };
          if (efforts?.length) item.efforts = efforts;
          if (typeof raw?.defaultReasoningEffort === 'string')
            item.defaultEffort = raw.defaultReasoningEffort;
          return item;
        })
        .filter(Boolean) as CliModelInfo[];
    } catch {
      // Not a complete JSON line.
    }
  }
  return found;
}

export type CodexCall = { text: string; input: number; output: number };

/** `codex exec --json` events, with the last message file as the reliable copy of the answer. */
export function parseCodexEvents(stdout: string): CodexCall {
  let text = '';
  let input = 0;
  let output = 0;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const event = JSON.parse(trimmed);
      if (
        event?.type === 'item.completed' &&
        event?.item?.type === 'agent_message' &&
        typeof event.item.text === 'string'
      )
        text = event.item.text;
      const usage = event?.usage ?? event?.item?.usage;
      if (usage && typeof usage === 'object') {
        const inNow = num(usage.input_tokens ?? usage.inputTokens);
        const outNow = num(usage.output_tokens ?? usage.outputTokens);
        // turn.completed carries the totals of the whole turn; per-item usage is added up instead.
        if (event?.type === 'turn.completed') {
          input = Math.max(input, inNow);
          output = Math.max(output, outNow);
        } else {
          input += inNow;
          output += outNow;
        }
      }
    } catch {
      // Ignore a partial line.
    }
  }
  return { text, input, output };
}

/** `cline auth cline` prints the device link and code the same way Cline's own clients show them. */
export function parseClineLogin(text: string): { url: string; code: string } | null {
  const plain = stripAnsi(text);
  const url = firstUrl(plain, ['cline.bot', 'authkit.cline.bot']);
  const code =
    plain.match(/user_code=([A-Za-z0-9-]{4,20})/)?.[1] ??
    plain.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/)?.[1] ??
    null;
  return url && code ? { url, code } : null;
}

/** `kilo account login --device` prints "Open <url>" and "Enter code: <code>". */
export function parseKiloLogin(text: string): { url: string; code: string } | null {
  const plain = stripAnsi(text);
  const url = firstUrl(plain, ['kiloapps.io', 'kilo.ai']);
  const code = plain.match(/Enter code:\s*([A-Za-z0-9-]{4,20})/i)?.[1] ?? null;
  return url && code ? { url, code } : null;
}

export function parseKiloAccountStatus(raw: string, exitCode: number | null) {
  const plain = stripAnsi(raw).trim();
  return { connected: exitCode === 0 && !/not signed in/i.test(plain) };
}

export function parseKiloProfile(raw: string): { label: string; externalId: string | null } {
  try {
    const data = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const label = String(
      data?.name ?? data?.user?.name ?? data?.email ?? data?.user?.email ?? 'Kilo account',
    ).slice(0, 200);
    const id = data?.id ?? data?.user?.id ?? data?.email ?? data?.user?.email ?? null;
    return { label: label || 'Kilo account', externalId: id == null ? null : String(id).slice(0, 200) };
  } catch {
    return { label: 'Kilo account', externalId: null };
  }
}

/** `kilo models kilo` prints one model id per line. */
export function parseKiloModels(raw: string): CliModelInfo[] {
  const ids = new Set<string>();
  for (const line of stripAnsi(raw).split('\n')) {
    const id = line.trim();
    if (!id.startsWith('kilo/') || /\s/.test(id)) continue;
    ids.add(id);
  }
  return [...ids]
    .sort()
    .slice(0, 600)
    .map((id) => ({ id, name: id, featured: false, contextLimit: null }));
}

/** Cline's public model list, as its API returns it. */
export function parseClineCatalogue(data: unknown): CliModelInfo[] {
  const list = Array.isArray((data as any)?.data) ? (data as any).data : [];
  const ids = new Set<string>();
  for (const raw of list) {
    const id = typeof raw?.id === 'string' ? raw.id : '';
    if (id) ids.add(id);
  }
  return [...ids].sort().map((id) => ({ id, name: id, featured: false, contextLimit: null }));
}

/** `cline --json` prints one message object per line. */
export function parseClineEvents(stdout: string): CliText {
  let text = '';
  let input = 0;
  let output = 0;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const event = JSON.parse(trimmed);
      const kind = String(event?.type ?? event?.say ?? '');
      if (
        typeof event?.text === 'string' &&
        /assistant|text|completion|message|say/i.test(kind) &&
        !/user|tool/i.test(kind)
      )
        text = event.text;
      const usage = event?.usage ?? event?.metrics;
      if (usage && typeof usage === 'object') {
        input = Math.max(input, num(usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens));
        output = Math.max(output, num(usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens));
      }
    } catch {
      // Not a JSON message.
    }
  }
  return { text, input, output };
}

/** `kilo run --format json` prints OpenCode-style part events. */
export function parseKiloEvents(stdout: string): CliText {
  const texts: string[] = [];
  let input = 0;
  let output = 0;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const event = JSON.parse(trimmed);
      const part = event?.part ?? event;
      const type = String(event?.type ?? part?.type ?? '');
      if (type === 'text' && typeof part?.text === 'string') texts.push(part.text);
      if (type === 'step_finish' || type === 'step-finish') {
        const tokens = part?.tokens ?? event?.tokens;
        if (tokens) {
          input += num(tokens.input);
          output += num(tokens.output);
        }
      }
    } catch {
      // Not a JSON event.
    }
  }
  return { text: texts.join(''), input, output };
}

export const claudeModels: CliModelInfo[] = [
  {
    id: 'opus',
    name: 'Claude Opus 5.6',
    featured: true,
    contextLimit: 1_000_000,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
  },
  {
    id: 'sonnet',
    name: 'Claude Sonnet 5.6',
    featured: true,
    contextLimit: 1_000_000,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
  },
  {
    id: 'haiku',
    name: 'Claude Haiku 5.5',
    featured: true,
    contextLimit: 1_000_000,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
  },
  {
    id: 'fable',
    name: 'Claude Fable 5.2',
    featured: false,
    contextLimit: 1_000_000,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'high',
  },
];

/* ---------- Effort mapping for the CLIs ---------- */

export function claudeEffort(effort: CliEffort): string | null {
  if (!effort) return null;
  return effort === 'off' ? 'low' : effort;
}
export function codexEffort(effort: CliEffort): string | null {
  if (!effort) return null;
  return effort === 'off' ? 'low' : effort;
}
export function clineEffort(effort: CliEffort): string | null {
  if (!effort) return null;
  return effort === 'max' ? 'xhigh' : effort;
}
export function kiloVariant(effort: CliEffort): string | null {
  if (!effort) return null;
  return effort === 'off' ? 'minimal' : effort;
}

/** Turns a CLI's own refusal into a plain code the app maps to its AI failure words and fallback rule. */
export function classifyCliFailure(text: string): 'key' | 'busy' | 'credit' | 'model' | 'refused' {
  const words = stripAnsi(text).toLowerCase();
  if (/usage limit|rate.?limit|too many requests|quota|429|limit reached|overloaded/.test(words))
    return 'busy';
  if (/credit|balance|payment|billing|402/.test(words)) return 'credit';
  if (
    /unauthori[sz]ed|authentication|not logged in|login required|invalid api key|401|expired|re-?authenticate/.test(
      words,
    )
  )
    return 'key';
  if (/model.*(not found|unknown|unavailable|not supported|does not exist)|404/.test(words)) return 'model';
  return 'refused';
}

/* ---------- The helper process manager ---------- */

type LoginSession = {
  state: string;
  provider: CliProvider;
  profile: string;
  child: ChildProcess | null;
  url: string;
  code: string | null;
  input: 'code' | 'none';
  status: 'pending' | 'connected' | 'expired' | 'failed';
  reason?: string;
  label?: string;
  externalId?: string | null;
  expiresAt: number;
  buffer: string;
  exitCode: number | null;
};

export type HelperConfig = {
  homes: string;
  token: string;
  bins: Record<CliProvider, string>;
  clineOrigin: string;
  loginSeconds: number;
};

export const helperConfig = (env: NodeJS.ProcessEnv = process.env): HelperConfig => ({
  homes: resolve(env.CRM_AI_CLI_HOMES?.trim() || '/homes'),
  token: env.CRM_AI_CLI_TOKEN?.trim() || '',
  bins: {
    'claude-code': env.CRM_AI_CLI_CLAUDE_BIN?.trim() || 'claude',
    codex: env.CRM_AI_CLI_CODEX_BIN?.trim() || 'codex',
    cline: env.CRM_AI_CLI_CLINE_BIN?.trim() || 'cline',
    kilo: env.CRM_AI_CLI_KILO_BIN?.trim() || 'kilo',
  },
  clineOrigin: (env.CRM_AI_CLI_CLINE_ORIGIN?.trim() || 'https://api.cline.bot').replace(/\/+$/, ''),
  loginSeconds: 600,
});

const basePath = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

export function profileEnv(home: string): Record<string, string> {
  return {
    PATH: process.env.PATH?.trim() || basePath,
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    HOME: home,
    USER: 'crm',
    LOGNAME: 'crm',
    SHELL: '/bin/sh',
    TERM: 'dumb',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    CI: '1',
    TMPDIR: join(home, 'tmp'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    CLINE_CONFIG_DIR: join(home, '.cline'),
    CLINE_DATA_DIR: join(home, '.cline', 'data'),
    CLINE_TRUST_WORKSPACE: '1',
    KILO_DISABLE_TELEMETRY: '1',
  };
}

const killTree = (child: ChildProcess) => {
  if (!child.pid) return;
  try {
    if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
    else child.kill('SIGKILL');
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // Already gone.
    }
  }
};

type RunResult = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

function run(
  config: HelperConfig,
  provider: CliProvider,
  home: string,
  args: string[],
  options: { input?: string; cwd?: string; timeoutMs?: number; envExtra?: Record<string, string> } = {},
): Promise<RunResult> {
  return new Promise((resolvePromise) => {
    const child = spawn(config.bins[provider], args, {
      cwd: options.cwd ?? home,
      env: { ...profileEnv(home), ...options.envExtra } as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, options.timeoutMs ?? 60_000);
    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolvePromise({ code: null, stdout, stderr: `${stderr}\n${error.message}`, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      // Some CLIs keep a handle open a moment after they are done; nothing waits on it here.
      resolvePromise({ code, stdout, stderr, timedOut });
    });
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    } else {
      child.stdin?.end();
    }
  });
}

export function createHelper(config: HelperConfig) {
  const sessions = new Map<string, LoginSession>();
  const homes = config.homes;

  const homeFor = async (profile: string) => {
    if (!profilePattern.test(profile)) throw Object.assign(new Error('bad profile'), { failure: 'profile' });
    const home = join(homes, profile);
    if (!home.startsWith(homes)) throw Object.assign(new Error('bad profile'), { failure: 'profile' });
    // The CLIs expect their config directories to exist (Codex refuses a missing CODEX_HOME).
    for (const inside of [
      'tmp',
      '.work',
      '.claude',
      '.codex',
      '.cline/data',
      '.config',
      '.local/share',
      '.local/state',
      '.cache',
    ])
      await mkdir(join(home, inside), { recursive: true, mode: 0o700 });
    return home;
  };

  const workDir = async (home: string) => {
    const dir = join(home, '.work', crypto.randomUUID());
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return dir;
  };

  const statusOf = async (provider: CliProvider, home: string) => {
    if (provider === 'claude-code') {
      const answer = await run(config, provider, home, ['auth', 'status'], { timeoutMs: 20_000 });
      return parseClaudeStatus(answer.stdout);
    }
    if (provider === 'codex') {
      const answer = await run(config, provider, home, ['login', 'status'], { timeoutMs: 20_000 });
      return parseCodexLoginStatus(`${answer.stdout}\n${answer.stderr}`, answer.code);
    }
    if (provider === 'kilo') {
      const answer = await run(config, provider, home, ['account', 'status'], { timeoutMs: 30_000 });
      const state = parseKiloAccountStatus(`${answer.stdout}\n${answer.stderr}`, answer.code);
      if (!state.connected) return { connected: false, label: '', externalId: null as string | null };
      const profile = await run(config, provider, home, ['account', 'profile'], { timeoutMs: 20_000 });
      const about = parseKiloProfile(`${profile.stdout}\n${profile.stderr}`);
      return { connected: true, ...about };
    }
    // Cline keeps its sign-in in the config directory it was given.
    const dir = join(home, '.cline');
    try {
      const entries = await readdir(dir, { recursive: true });
      const files = entries.filter((name) => !name.startsWith('data') && !name.endsWith('.log'));
      const found = files.length > 0 && (await stat(join(dir, files[0]))).size > 0;
      return { connected: found, label: found ? 'Cline account' : '', externalId: null as string | null };
    } catch {
      return { connected: false, label: '', externalId: null as string | null };
    }
  };

  const finishSession = async (session: LoginSession) => {
    if (session.status !== 'pending') return;
    const home = join(homes, session.profile);
    if (session.exitCode !== 0) {
      session.status = 'failed';
      session.reason = classifyCliFailure(session.buffer);
      return;
    }
    const about = await statusOf(session.provider, home);
    if (about.connected) {
      session.status = 'connected';
      session.label = about.label;
      session.externalId = about.externalId;
    } else {
      session.status = 'failed';
      session.reason = 'signin';
    }
  };

  const startLogin = async (provider: CliProvider, profile: string) => {
    const home = await homeFor(profile);
    for (const [key, existing] of sessions) {
      if (existing.provider === provider && existing.profile === profile) {
        if (existing.child) killTree(existing.child);
        sessions.delete(key);
      }
    }
    const args: string[] = [];
    if (provider === 'claude-code') args.push('auth', 'login', '--claudeai');
    else if (provider === 'codex') args.push('login', '--device-auth');
    else if (provider === 'cline')
      args.push(
        'auth',
        'cline',
        '--config',
        join(home, '.cline'),
        '--data-dir',
        join(home, '.cline', 'data'),
      );
    else args.push('account', 'login', '--device');

    const state = crypto.randomUUID();
    const session: LoginSession = {
      state,
      provider,
      profile,
      child: null,
      url: '',
      code: null,
      input: provider === 'claude-code' ? 'code' : 'none',
      status: 'pending',
      expiresAt: Date.now() + config.loginSeconds * 1000,
      buffer: '',
      exitCode: null,
    };
    const child = spawn(config.bins[provider], args, {
      cwd: home,
      env: profileEnv(home) as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    session.child = child;
    const collect = (chunk: Buffer) => {
      session.buffer = (session.buffer + String(chunk)).slice(-32_000);
      const plain = stripAnsi(session.buffer);
      if (!session.url) {
        if (provider === 'claude-code') session.url = parseClaudeLoginUrl(plain) ?? '';
        else if (provider === 'codex') {
          const found = parseCodexDevice(plain);
          if (found) {
            session.url = found.url;
            session.code = found.code;
          }
        } else if (provider === 'cline') {
          const found = parseClineLogin(plain);
          if (found) {
            session.url = found.url;
            session.code = found.code;
          }
        } else {
          const found = parseKiloLogin(plain);
          if (found) {
            session.url = found.url;
            session.code = found.code;
          }
        }
      }
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    child.on('error', () => {
      session.exitCode = 1;
      session.buffer += '\nnot available';
    });
    child.on('close', (code) => {
      session.exitCode = code;
      session.child = null;
      void finishSession(session);
    });
    sessions.set(state, session);

    // Wait briefly for the link and code to appear before answering.
    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline && !session.url && session.exitCode === null) {
      await new Promise((done) => setTimeout(done, 150));
    }
    if (!session.url) {
      // Claude Code may print its link on stderr; the buffer already holds both streams.
      killTree(child);
      sessions.delete(state);
      throw Object.assign(new Error('no sign-in link'), { failure: 'signin' });
    }
    return {
      state,
      url: session.url,
      code: session.code,
      input: session.input,
      expiresIn: config.loginSeconds,
    };
  };

  const pollLogin = async (state: string) => {
    const session = sessions.get(state);
    if (!session) return { status: 'expired' as const };
    if (session.status === 'pending' && Date.now() > session.expiresAt) {
      session.status = 'expired';
      if (session.child) killTree(session.child);
      session.child = null;
    }
    if (session.status === 'pending' && session.exitCode !== null) await finishSession(session);
    if (session.status === 'pending') return { status: 'pending' as const };
    if (session.status === 'connected')
      return {
        status: 'connected' as const,
        label: session.label ?? '',
        externalId: session.externalId ?? null,
      };
    if (session.status === 'expired') return { status: 'expired' as const };
    return { status: 'failed' as const, reason: session.reason ?? 'signin' };
  };

  const completeLogin = async (state: string, code: string) => {
    const session = sessions.get(state);
    if (!session || session.status !== 'pending' || session.input !== 'code' || !session.child)
      throw Object.assign(new Error('no such sign-in'), { failure: 'signin' });
    const clean = code.replace(/[\r\n]/g, '').trim();
    if (!/^[\x21-\x7e]{4,4000}$/.test(clean))
      throw Object.assign(new Error('bad code'), { failure: 'signin' });
    session.child.stdin?.write(`${clean}\n`);
    return { ok: true };
  };

  const listModels = async (provider: CliProvider, profile: string): Promise<CliModelInfo[]> => {
    const home = await homeFor(profile);
    if (provider === 'claude-code') return claudeModels;
    if (provider === 'codex') {
      // The app server's model/list works before sign-in and reports each model's reasoning efforts.
      const child = spawn(config.bins.codex, ['app-server'], {
        cwd: home,
        env: profileEnv(home) as NodeJS.ProcessEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      let out = '';
      child.stdout?.on('data', (chunk) => {
        out += String(chunk);
      });
      const send = (body: object) => child.stdin?.write(`${JSON.stringify(body)}\n`);
      send({
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'crm', version: '1.0' }, capabilities: { experimentalApi: true } },
      });
      const timer = setTimeout(() => send({ id: 2, method: 'model/list', params: { limit: 100 } }), 900);
      const result = await new Promise<CliModelInfo[]>((done) => {
        const finish = () => {
          clearTimeout(timer);
          clearTimeout(deadline);
          killTree(child);
          done(parseCodexModels(out));
        };
        const deadline = setTimeout(finish, 12_000);
        child.stdout?.on('data', () => {
          if (out.includes('"id":2') && parseCodexModels(out).length) finish();
        });
        child.on('error', finish);
        child.on('close', finish);
      });
      return result;
    }
    if (provider === 'kilo') {
      const answer = await run(config, provider, home, ['models', 'kilo'], { timeoutMs: 45_000 });
      return parseKiloModels(`${answer.stdout}\n${answer.stderr}`.replace(/^.*(INFO|WARN).*$/gm, ''));
    }
    try {
      const response = await fetch(`${config.clineOrigin}/api/v1/models`, {
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) return [];
      return parseClineCatalogue(await response.json());
    } catch {
      return [];
    }
  };

  const call = async (body: {
    provider: CliProvider;
    profile: string;
    model: string;
    effort?: CliEffort;
    system?: string;
    prompt: string;
    timeoutMs?: number;
  }) => {
    const home = await homeFor(body.profile);
    const dir = await workDir(home);
    const timeoutMs = Math.max(5_000, Math.min(600_000, Number(body.timeoutMs) || 60_000));
    const effort = body.effort ?? null;
    const system = String(body.system ?? '');
    const prompt = String(body.prompt ?? '');
    try {
      if (body.provider === 'claude-code') {
        const args = [
          '-p',
          '--output-format',
          'json',
          '--model',
          body.model,
          '--system-prompt',
          system,
          '--no-session-persistence',
          '--strict-mcp-config',
        ];
        const level = claudeEffort(effort);
        if (level) args.push('--effort', level);
        args.push('--tools', '');
        const answer = await run(config, 'claude-code', home, args, { input: prompt, cwd: dir, timeoutMs });
        if (answer.timedOut) return { ok: false, failure: 'timeout' };
        const parsed = parseClaudeResult(answer.stdout);
        if (parsed.error || (!parsed.text && answer.code !== 0)) {
          return { ok: false, failure: classifyCliFailure(`${answer.stdout}\n${answer.stderr}`) };
        }
        return { ok: true, text: parsed.text, usage: { input: parsed.input, output: parsed.output } };
      }
      if (body.provider === 'codex') {
        const lastFile = join(dir, 'last.txt');
        const args = [
          'exec',
          '--json',
          '--color',
          'never',
          '--skip-git-repo-check',
          '--sandbox',
          'read-only',
          '-C',
          dir,
          '-m',
          body.model,
          '-o',
          lastFile,
        ];
        const level = codexEffort(effort);
        if (level) args.push('--effort', level);
        args.push('-');
        const answer = await run(config, 'codex', home, args, {
          input: `${system}\n\n${prompt}`,
          cwd: dir,
          timeoutMs,
        });
        if (answer.timedOut) return { ok: false, failure: 'timeout' };
        const events = parseCodexEvents(answer.stdout);
        let text = events.text;
        try {
          const saved = (await readFile(lastFile, 'utf8')).trim();
          if (saved) text = saved;
        } catch {
          // Keep the streamed message.
        }
        if (answer.code !== 0 || !text) {
          return {
            ok: false,
            failure: answer.code === 0 ? 'refused' : classifyCliFailure(`${answer.stdout}\n${answer.stderr}`),
          };
        }
        return { ok: true, text, usage: { input: events.input, output: events.output } };
      }
      if (body.provider === 'cline') {
        const args = [
          '-p',
          '--json',
          '--config',
          join(home, '.cline'),
          '--data-dir',
          join(home, '.cline', 'data'),
          '-c',
          dir,
          '-P',
          'cline',
          '-m',
          body.model,
          '-s',
          system,
          '-t',
          String(Math.max(5, Math.floor(timeoutMs / 1000) - 3)),
        ];
        const level = clineEffort(effort);
        if (level) args.push('--thinking', level);
        args.push('--', prompt);
        const answer = await run(config, 'cline', home, args, { cwd: dir, timeoutMs });
        if (answer.timedOut) return { ok: false, failure: 'timeout' };
        const parsed = parseClineEvents(answer.stdout);
        if (answer.code !== 0 && !parsed.text) {
          return { ok: false, failure: classifyCliFailure(`${answer.stdout}\n${answer.stderr}`) };
        }
        if (!parsed.text) return { ok: false, failure: 'refused' };
        return { ok: true, text: parsed.text, usage: { input: parsed.input, output: parsed.output } };
      }
      const args = ['run', '--format', 'json', '--dir', dir, '-m', body.model, '--agent', 'plan'];
      const variant = kiloVariant(effort);
      if (variant) args.push('--variant', variant);
      args.push(`${system}\n\n${prompt}`);
      const answer = await run(config, 'kilo', home, args, { cwd: dir, timeoutMs });
      if (answer.timedOut) return { ok: false, failure: 'timeout' };
      const parsed = parseKiloEvents(answer.stdout);
      if (answer.code !== 0 && !parsed.text) {
        return { ok: false, failure: classifyCliFailure(`${answer.stdout}\n${answer.stderr}`) };
      }
      if (!parsed.text) return { ok: false, failure: 'refused' };
      return { ok: true, text: parsed.text, usage: { input: parsed.input, output: parsed.output } };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  };

  const logout = async (provider: CliProvider, profile: string) => {
    for (const [key, existing] of sessions) {
      if (existing.provider === provider && existing.profile === profile) {
        if (existing.child) killTree(existing.child);
        sessions.delete(key);
      }
    }
    if (!profilePattern.test(profile)) return { ok: false };
    const home = join(homes, profile);
    if (provider === 'claude-code')
      await run(config, provider, home, ['auth', 'logout'], { timeoutMs: 15_000 }).catch(() => undefined);
    if (provider === 'codex')
      await run(config, provider, home, ['logout'], { timeoutMs: 15_000 }).catch(() => undefined);
    if (provider === 'kilo')
      await run(config, provider, home, ['account', 'logout'], { timeoutMs: 20_000 }).catch(() => undefined);
    await rm(home, { recursive: true, force: true }).catch(() => undefined);
    return { ok: true };
  };

  const cancelLogin = (state: string) => {
    const session = sessions.get(state);
    if (!session) return { ok: true };
    if (session.child) killTree(session.child);
    session.child = null;
    session.status = 'expired';
    sessions.delete(state);
    return { ok: true };
  };

  return { startLogin, pollLogin, completeLogin, statusOf, listModels, call, logout, homeFor, cancelLogin };
}

/* ---------- HTTP server ---------- */

const send = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

export async function startHelperServer(config: HelperConfig, port = 4100) {
  if (!config.token) throw new Error('CRM_AI_CLI_TOKEN is required');
  const helper = createHelper(config);
  await mkdir(config.homes, { recursive: true, mode: 0o700 });
  const expected = Buffer.from(config.token);
  const allowed = (request: IncomingMessage) => {
    const given = Buffer.from((request.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
    return given.length === expected.length && timingSafeEqual(given, expected);
  };
  const server = createServer(async (request, response) => {
    if (request.method !== 'POST') return send(response, 405, { failure: 'method' });
    if (!allowed(request)) return send(response, 401, { failure: 'token' });
    if (request.url === '/health') return send(response, 200, { ok: true, providers: cliProviders });
    try {
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of request) {
        size += (part as Buffer).length;
        if (size > 2 * 1024 * 1024) return send(response, 413, { failure: 'size' });
        parts.push(part as Buffer);
      }
      const body = (parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}) as any;
      // Login poll, complete and cancel know their provider from the state; every other route names it.
      const named = ['/login/complete', '/login/poll', '/login/cancel'].includes(request.url ?? '');
      if (!named && !cliProviders.includes(body.provider))
        return send(response, 400, { failure: 'provider' });
      const provider = body.provider as CliProvider;
      switch (request.url) {
        case '/login/start':
          return send(response, 200, await helper.startLogin(provider, String(body.profile ?? '')));
        case '/login/complete':
          return send(
            response,
            200,
            await helper.completeLogin(String(body.state ?? ''), String(body.code ?? '')),
          );
        case '/login/poll':
          return send(response, 200, await helper.pollLogin(String(body.state ?? '')));
        case '/login/cancel':
          return send(response, 200, helper.cancelLogin(String(body.state ?? '')));
        case '/account/status': {
          const home = await helper.homeFor(String(body.profile ?? ''));
          return send(response, 200, await helper.statusOf(provider, home));
        }
        case '/logout':
          return send(response, 200, await helper.logout(provider, String(body.profile ?? '')));
        case '/models': {
          const profile = String(body.profile ?? '');
          await helper.homeFor(profile);
          return send(response, 200, { models: await helper.listModels(provider, profile) });
        }
        case '/call':
          return send(
            response,
            200,
            await helper.call({
              provider,
              profile: String(body.profile ?? ''),
              model: String(body.model ?? ''),
              effort: body.effort ?? null,
              system: body.system ?? '',
              prompt: body.prompt ?? '',
              timeoutMs: body.timeoutMs,
            }),
          );
        default:
          return send(response, 404, { failure: 'path' });
      }
    } catch (error: any) {
      const failure = typeof error?.failure === 'string' ? error.failure : 'unavailable';
      return send(response, ['signin', 'profile', 'provider'].includes(failure) ? 400 : 502, { failure });
    }
  });
  await new Promise<void>((resolvePromise) => server.listen(port, '0.0.0.0', resolvePromise));
  return server;
}
