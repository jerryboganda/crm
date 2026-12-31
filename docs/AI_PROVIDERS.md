# AI providers: platform pool, client pool, model and reasoning effort

Built 31 December 2026 on branch `features-31dec`. Design agreed with the owner in the design interview of the same day.

## What it does

Two AI pools can serve a business's AI features:

1. **Platform pool** (the operator's accounts, connected in the service console at `/operator/ai`). Every provider can be
   connected once or several times with its **official CLI sign-in** and with an **API key or gateway token**. Accounts of
   one provider are tried in priority order, then the next connected provider in the fixed order OpenCode, Claude Code,
   ChatGPT Codex, Cline, Kilo Code (wrapping around).
2. **Client pool** (the business's own accounts, linked at Settings â†’ AI, `/settings/ai`). Same five providers and the
   same two ways in. OpenCode keeps one account per workspace, as before; Claude Code, Codex, Cline and Kilo may each
   have several accounts, ordered and reorderable, with failover.

For each client the operator chooses the **pool**:

- **Platform AI** (the default for a client with no operator routing once a platform default exists): the platform
  accounts answer and the client sees Settings â†’ AI read-only with a note that the service manages it. Usage is
  recorded in `ai_usage` with `platform_account_id` and `provider`, counts against the client's plan `ai_calls`
  allowance, `text_cap`, `speech_cap`, `planStops`, pauses and holds exactly like our provision pool. It never touches
  `linked_usage`, the plan-free ledger of client-owned accounts.
- **Client's own AI**: the client manages everything in Settings â†’ AI (accounts, per-feature source, model, effort,
  fallback switch), with maximum flexibility. Nothing in the platform pool restricts them.

Per-client routing for the platform pool: a client default (provider, model, reasoning effort) and optional per-feature
overrides for `draft_reply`, `draft_comment`, `check_reply`, `agent_reply`, `profile_trial`. `agent_test` follows
`agent_reply` and `calibration` follows `check_reply`; voice transcription stays on the feature's own pool as before.
A client with no operator row follows the platform default when one is set; otherwise the client pool serves them.
While the platform pool serves a client, only the operator can change any of it (the API answers `409 aiManaged`).

Reasoning effort is one shared scale everywhere: provider default (empty), Off, Low, Medium, High, Max. It is stored in
`ai_feature_settings.effort` (client pool), `workspace_ai_routing.effort` and `workspace_ai_feature_routing.effort`
(platform pool), and `platform_ai_settings.default_effort`. The AI SDK receives the value as its top-level `reasoning`
option (`off` â†’ `none`), which each SDK maps to its own request shape (Anthropic `output_config.effort`, OpenAI
`reasoning.effort`, OpenAI-compatible `reasoning_effort`). The CLI helper maps the same scale:

| Scale | Claude Code CLI `--effort` | Codex CLI `--effort` | Cline CLI `--thinking` | Kilo CLI `--variant` |
| --- | --- | --- | --- | --- |
| default | flag left out | flag left out | flag left out | flag left out |
| off | low | low | none | minimal |
| low / medium / high | same | same | same | same |
| max | max | max | xhigh | max |

## Providers and routes

| Provider | CLI sign-in | Key or gateway | Notes |
| --- | --- | --- | --- |
| OpenCode | Console device sign-in (existing) | Console API key (`oc_sk_â€¦`) | Go and Console models, usage meters, refresh rotation, as built before |
| Claude Code | `claude auth login --claudeai` in the helper: link shown, code pasted back | Anthropic API key (`x-api-key`, `GET /v1/models`) | Models: `sonnet`, `opus`, `haiku`, `fable` for the CLI; the API key lists live models |
| ChatGPT Codex | `codex login --device-auth`: link and code | OpenAI API key (`GET /v1/models`, Responses API) | CLI models come from `codex app-server` `model/list` |
| Cline | `cline auth cline`: link and code | Cline API key (`GET /api/v1/users/me`, `GET /api/v1/models`, chat completions with `X-Response-Format: openai`) | Existing Cline accounts only: new sign-ups closed 16 December 2026 and credits end 15 January 2027 |
| Kilo Code | `kilo account login --device`: link and code | Kilo Gateway personal access token (`kilo_pat_â€¦`, `GET /api/v1/models` with the token answers 401 for a bad one) | CLI models from `kilo models kilo`; gateway is OpenAI-compatible |

### Terms, told plainly

- **Anthropic** does not permit third-party products to offer Claude.ai login or route Pro/Max plan usage on behalf of
  their users. It allows a person to sign in to the unmodified Claude Code CLI with their own subscription, which is
  what the CLI route does (the same route OpenCode 2's Claude Agent uses), and API keys. Using a personal subscription
  to serve many clients carries the risk that Anthropic limits the account; the API key route is the sanctioned one.
- **OpenAI** supports "Sign in with ChatGPT" for local and open-source apps and requires partner approval for paid
  hosted services. The Codex CLI device sign-in is the working route here, with the same risk; the OpenAI API key is the
  sanctioned route.
- The operator console states these facts beside the buttons. The choice of route is the owner's.

## The CLI helper container

`ai-cli` is one extra service in `deploy/compose.yml`, built from the `ai-cli` target of `deploy/Dockerfile` with
pinned versions of the four official CLIs (`@anthropic-ai/claude-code@2.1.358`, `@openai/codex@0.180.0`,
`cline@3.0.77`, `@kilocode/cli@7.11.3`) and `scripts/ai-cli-server.mjs`. It holds no database credentials and no app
settings. Its only volume is `ai-cli-homes`, mounted at `/homes`.

**One folder per account.** Each connected account gets its own profile name:

- platform accounts: `p-<account id without dashes>`
- client accounts: `w-<workspace id first 16 hex>-<sign-in state id without dashes>`

The helper runs each CLI with `HOME=/homes/<profile>` and its config directories under it (`CLAUDE_CONFIG_DIR`,
`CODEX_HOME`, `XDG_*`, `--config`/`--data-dir` for Cline). No profile can read another. A call runs in a fresh empty
directory under the profile and is deleted afterwards. Prompts are sent with no tools (Claude Code `--tools ""`, Codex
`--sandbox read-only`, Cline plan mode, Kilo `--agent plan`). Disconnecting runs the CLI's logout where it has one and
deletes the profile folder; workspace closure does the same for every account of the business.

**Authentication.** Every request carries `Authorization: Bearer $CRM_AI_CLI_TOKEN` (timing-safe compare). The app and
worker reach it at `http://ai-cli:4100` on the internal `data` network. `CRM_AI_CLI_TOKEN` is a random secret in
`env/compose.env`; when it or `CRM_AI_CLI_URL` is absent the CLI buttons answer `409 aiCliMissing` and key routes still
work.

## Helper HTTP contract (JSON, POST)

| Path | Body | Answer |
| --- | --- | --- |
| `/login/start` | `{ provider, profile }` | `{ state, url, code, input: 'code' \| 'none', expiresIn }` |
| `/login/complete` | `{ state, code }` | `{ ok: true }` (Claude Code pastes the code into the CLI's stdin) |
| `/login/poll` | `{ state }` | `{ status: 'pending' \| 'connected' \| 'expired' \| 'failed', label?, externalId?, reason? }` |
| `/login/cancel` | `{ state }` | `{ ok: true }` |
| `/account/status` | `{ provider, profile }` | `{ connected, label, externalId }` |
| `/logout` | `{ provider, profile }` | `{ ok: true }` |
| `/models` | `{ provider, profile }` | `{ models: [{ id, name, featured, contextLimit?, efforts?, defaultEffort? }] }` |
| `/call` | `{ provider, profile, model, effort, system, prompt, timeoutMs }` | `{ ok: true, text, usage: { input, output } }` or `{ ok: false, failure }` |

`failure` is one of `key`, `busy`, `credit`, `model`, `timeout`, `refused`, `unavailable`, `signin`, `profile`, mapped by
the gateway to the existing AI failure codes. Login sessions live in the helper's memory; a helper restart ends pending
sign-ins (the page shows the sign-in failed and the person starts again).

## Fallback chain

For a text feature when the platform pool serves the client:

1. accounts of the chosen provider that carry the chosen model, in priority order;
2. the other connected providers of the platform pool, each with its first featured model and provider-default effort;
3. the client's own pool: their linked accounts for the feature, then the other providers they linked;
4. our provision pool (`text`, then `backup` on an outage), counted as provision usage.

Only fallback-eligible failures move on: timeout, unavailable, busy/429, credit/402, missing or refused model/credential,
not connected. A content refusal, an unreadable answer or bad input returns as it does today. A test conversations run
or accuracy run (`alone`) never falls back: another model would be answering. For a client-pool client the existing rule
stands: the fallback switch (default off) enables next provider â†’ provision on the same codes.

## Files

- Migration `188-ai-providers.sql`: `platform_ai_accounts`, `platform_ai_models`, `platform_ai_settings`,
  `platform_ai_sign_ins`, `workspace_ai_routing`, `workspace_ai_feature_routing`, `operator_ai_routing()`, effort and
  priority columns, `ai_usage.platform_account_id`/`provider`, `ai_calibrations.platform_account_id`/`effort`.
- `src/ai/linked/providers.ts`, `gateways.ts`, `cli.ts`, `accounts.ts`, `credentials.ts`, `opencode.ts`.
- `src/ai/cli/helper.ts`, `scripts/ai-cli-server.mjs`.
- `src/ai/platform/routing.ts`, `credentials.ts`, `console.ts`.
- `src/ai/gateway.ts`, `features.ts`, `feature-settings.ts`, `mode.ts`, `versions.ts`, `topics.ts`, `calibration.ts`,
  and the feature call sites.
- `app/api/operator/ai/route.ts`, `app/(operator)/operator/ai/page.tsx`, `app/ui/platform/ai-providers.tsx`.
- `app/ui/ai-settings.tsx`, `app/words/ai-providers.ts`.
- Tests: `tests/ai-providers.spec.ts` (in process, stand-in helper and gateways), `tests/ai-providers-screens.spec.ts`
  (client screen, EN/AR), `tests/ai-providers-operator-screens.spec.ts` (operator console and locked client page, on
  PostgreSQL), plus the existing `tests/opencode.spec.ts`, `tests/opencode-screens.spec.ts`, `tests/ai-screens.spec.ts`.

## Checks run and what stays unverified

- In-process tests cover: operator connects by CLI (link, wrong code refused, pasted code, poll, stored), OpenCode key
  and device sign-in, platform default, lock, per-feature override, usage and plan counting, fallback order (second
  account, next provider, own pool, provision, no fallback for tests, no spill on unclear answers), client own pool with
  several accounts and ordering, Anthropic/OpenAI/Cline/Kilo validation and catalogues, Anthropic and Cline calls with
  effort, Gateway and CLI fallback calls, helper parsers against the exact output captured from the four CLIs.
- Screen tests cover EN/light and AR/dark at eight widths with axe: the client page linking Claude Code by CLI and
  choosing model and effort; the operator console connecting Claude Code, saving the platform default, assigning a
  client and the client's locked page. Existing OpenCode and AI screen tests still pass.
- **Unverified live**: a real sign-in with a paid Claude Code, ChatGPT Codex, Cline or Kilo account through the
  helper, and real calls through those subscriptions. The helper's parsers were written from the help output and test
  launches of the pinned CLI versions on this workstation. The first live sign-in of each provider is the remaining
  check; the helper is deployed and its `/login/start` for each provider returns the real link and code.
- The production image builds the four CLIs inside the `ai-cli` target; the first build on the server is the proof of
  the Linux binaries.

## Environment and deploy

- `env/compose.env`: add `CRM_AI_CLI_TOKEN=<random 64 hex>` before deploying.
- Compose passes `CRM_AI_CLI_URL=http://ai-cli:4100` and `CRM_AI_CLI_TOKEN` to `app` and `worker`; the `ai-cli` service
  reads only `CRM_AI_CLI_TOKEN`, `CRM_AI_CLI_HOMES=/homes`, `CRM_AI_CLI_PORT=4100`.
- `deploy/up.sh` builds three images: `conversation-sales`, `conversation-sales-keeper`, `conversation-sales-ai-cli`.
- Copy `deploy/compose.yml`, `deploy/Dockerfile` and `deploy/up.sh` from the commit to `/opt/stacks/conversation-sales/`
  before `./up.sh production <commit>` because those files are kept on the server.
- Optional test overrides: `CRM_ANTHROPIC_URL`, `CRM_OPENAI_URL`, `CRM_KILO_URL`, `CRM_CLINE_URL`, `CRM_AI_CLI_URL`.
