# OpenCode as a linked AI account

Agreed design, 26 December 2026. Every decision below was put to the owner in a design interview and
confirmed. The spike below settled the live questions; its free-tier outcome is recorded in the log.

**Build status, 26 December 2026.** Implemented in this repository: migration
`170-linked-ai-accounts.sql`, the linked-account layer (`src/ai/linked/`), feature routing
(`src/ai/features.ts`, `src/ai/feature-settings.ts`), the gateway switch and fallback, the OpenCode
adapter (device sign-in, API key, catalogue, Go meters, text calls, audio-chat transcription), the
calibration support for linked models, `/api/ai/linked`, and the Settings → AI hub sections (linked
account card, eight feature rows, fallback switch, monthly limits). Covered by `tests/opencode.spec.ts`,
`tests/opencode-screens.spec.ts` (English/light and Arabic/dark) and the updated
`tests/ai-screens.spec.ts`. Free-tier models are **not offered**: after the reset estimate the retest still
received HTTP 429 `FreeUsageLimitError` directly and `rate_limit` through the signed-in relay, so the agreed
decision rule ships Console pay-as-you-go and Go only, with no relay (`freeModels` stays false). Still
unverified live: linking by API key (no key was placed during the spike) and Console pay-as-you-go calls (the
test workspace balance was empty); the adapter follows the documented API and the fake these tests use.

## What changes

Two separate AI pools serve the product:

1. **Our AI provision** is the existing **Settings → AI** setup: one connected provider for `text`, one for
   `backup` and one for `speech`, paid by the client's own API keys. Its rules stay exactly as they are:
   `text_cap` tokens and `speech_cap` seconds per month, the plan's `ai_calls` allowance, `paused_at`,
   `agreed_at`, price entry and the training statement per provider.
2. **Linked AI accounts** are new. A business links its own provider account and that account powers the
   AI features the owner assigns to it. OpenCode is adapter number one. Later subscription logins
   (ChatGPT, Claude and others) add adapters to the same layer.

OpenCode usage is **not** counted toward plan `ai_calls`, **not** limited by `text_cap` or `speech_cap`,
and has **no caps of ours**. The client pays OpenCode directly. The OpenCode pool shows what OpenCode
reports: its Go meters (rolling, weekly, monthly with reset times), the cost of each call and per-feature
usage. It has its own pause switch. Per-feature on/off still applies.

## Features

Every AI entry point is its own configurable row (`ai_feature_settings`). Each row holds: on/off, source
(`provision` or `opencode`), model (OpenCode only) and an availability state with a plain reason.

| Row | Today's operation | Used for |
| --- | --- | --- |
| `draft_reply` | `draft` | Chat reply suggestions (`compose` from a conversation) |
| `draft_comment` | `draft` | Comment reply suggestions (`compose` from a comment) |
| `check_reply` | `check` | Reply checks. Keeps its existing off / trial (silent) / on mode |
| `agent_reply` | `agent` | AI agent replies in conversations, including notes and follow-up times |
| `agent_test` | `agent-test` | Agent test conversations |
| `calibration` | `calibration` | Calibration runs |
| `profile_trial` | `preview` | Trying the agent profile |
| `transcribe_voice` | `transcript` | Voice-note transcription |

- For `source = provision`, a text row uses the existing `text` (and `backup`) slot and the voice row uses
  the `speech` slot, with today's reservation, caps, `planStops` and `ai_usage` unchanged.
- For `source = opencode`, the row names an OpenCode model from the linked account's catalogue.
- A workspace-level **fallback** switch, default **off**, lets OpenCode-powered rows fall back to our
  provision (text slot for text rows, speech slot for the voice row). Once a call falls back, our caps
  and plan `ai_calls` apply and the AI page warns about that. Fallback fires on:
  - outages: timeout and service unavailable (today's `aiTimeout`, `aiUnavailable`);
  - quota and entitlement: HTTP 429 (rate limit or Go quota), 402 (Console credits exhausted), 403
    entitlement (for example Go ended and the model is Go-only).
  It does **not** fire on a content refusal, an unreadable answer or bad input; those return as today.
- **Availability**: when the OpenCode account needs re-login, is disconnected, is paused, or the chosen
  model disappears from the catalogue (retired, disabled, Go lapsed for a Go-only model), the row keeps
  its configuration and is marked unusable with the reason. A call refuses with that reason, unless
  fallback is on, in which case it falls back.
- **What is tested is what answers.** `agent_test` always uses the source and model of `agent_reply`, and
  `calibration` those of `check_reply`; the two rows only have their own on/off. Another source or model for
  `agent_reply`, or disconnecting its account, ends the pass and approval of every topic and puts the agent
  back to suggestions. Another one for `check_reply` puts findings back to a trial until it was measured.
- **One stop for everything.** The pause on the AI page (`ai_settings.paused_at`) stops linked accounts too. A linked
  account can also be paused by itself, and a new key or sign-in does not lift that pause.
- **Another account starts over.** Linking a different OpenCode workspace ends the passes and approvals. The same
  workspace with a new key keeps them. Closing the business disconnects the account.
- **A refusal ends only the credential it was about.** Only a 401 does that, and never a newer key that took its place.
- **Uncertain words stay uncertain.** A transcript that came from `reasoning`, or that was cut off, is marked unclear,
  so the agent does not answer on it before a person has confirmed it.
- **Trouble is told.** An account whose sign-in ended while a feature uses it, or five failed calls within an hour without
  one success, raises the same alert as our own service.
- **No fallback without a reader.** Automatic answers, test conversations of the automatic agent and accuracy
  tests never fall back, because an untested model would then answer.
- **The operator's stop and an ended plan** also stop linked accounts (`aiHeld`, `planEnded`). Plan `ai_calls`
  and caps still do not apply to them.
- **Off, suggestions, automatic** under Settings → AI agent switches `agent_reply`, `draft_reply` and
  `draft_comment` on or off together, as that page says. Afterwards each row can be changed by itself.
- Seed on migration from today's flags: `draft_reply`, `draft_comment` and `agent_reply` from `drafts`;
  `check_reply` from `checks <> 'off'`; `transcribe_voice` from `voice`; `agent_test`, `calibration` and
  `profile_trial` enabled as today. All start on `provision`.

## Linking an OpenCode account

One OpenCode Console account per workspace, owned by the workspace. Owner and deputy only can link,
replace, disconnect, pause, or change feature rows and the fallback switch. Managers keep read-only
access to the AI page with the same usage visibility rules as today. Linking again replaces the account
after a confirmation. Disconnecting revokes and clears the credential; rows keep their configuration and
become unusable as described above.

Two ways to connect, both offered in the same dialog:

1. **Sign in with OpenCode** (device flow, the same wire contract as the official `@opencode/console` CLI,
   read 26 December 2026):
   - `POST https://opencode.ai/console/auth/device/code` with `client_id=opencode-console-cli` and
     `supports_org_scope: true` gives `device_code`, `user_code`, `verification_uri_complete`, `interval`
     and `expires_in`. Show the link and code; the owner approves in the browser and picks the workspace.
   - Poll `POST https://opencode.ai/console/auth/device/token` with
     `grant_type=urn:ietf:params:oauth:grant-type:device_code`. Success returns `access_token`,
     `refresh_token`, `expires_in` and `org_id`.
   - Read `GET https://opencode.ai/console/api/user` and `/api/orgs` with the access token to record the
     member and workspace name.
   - Refresh with `grant_type=refresh_token` under a single-flight database lock: **refresh tokens are
     single use**, so a second refresh with the same token revokes the sign-in. Store the rotated pair
     atomically. `invalid_grant` marks the account `needs_reconnect`.
   - Disconnect calls `POST https://opencode.ai/console/auth/oauth/revoke` with the refresh token.
   - Console requests send `Authorization: Bearer <access>` and `x-org-id: <org_id>`. Token and device
     posts use `redirect: "manual"`, and a sign-in link is accepted only on the Console origin.
   - Observed in the spike: `verification_uri_complete` was returned as a path relative to
     `https://opencode.ai`; resolve it against that origin. Console endpoints sit behind Cloudflare: a
     bare scripted user agent received HTTP 403 `error code: 1010` while curl passed, so send an explicit
     application User-Agent. The access token was accepted on both the Console APIs and the inference
     endpoints (with `x-org-id`).
   - The OpenCode server's own OAuth connection (`POST /api/integration/opencode/connect/oauth` with
     `methodID=device`, client id `opencode-cli`) is the relay login, only relevant if the free-model
     decision chooses the relay.
2. **Paste a Console API key**: `oc_sk_…` created under Console → API keys, permission "Models only" is
   enough. Validate with `GET https://opencode.ai/console/api/v2/me` (workspace name, credential kind,
   role, scopes). Store sealed; show only the last four characters.

The credential, tokens and pending device codes are sealed with `vault.seal` under the workspace and
account. They never appear in responses, logs or audit rows. Linking, replacing, disconnecting, pausing
and feature changes are audited. Every request to OpenCode goes through `guardedFetch`.

**Connect dialog** (after either credential is validated):

1. Fetch the catalogue and capabilities: Console models, Go models when Go is active, and Go usage.
2. Show one starter-model picker with Console / Go badges (default: a featured Go model when Go is active,
   otherwise a Console model; free models appear only if the spike unlocks them).
3. Show the eight feature checkboxes, pre-ticked for enabled text features whose current source is
   provision. Voice transcription is tickable only when the chosen starter model accepts audio input.
4. Confirm stores the account and switches the ticked rows to `opencode` with the starter model at once.
   Each row can pick a different OpenCode model later. Cancel stores nothing.

**After linking nothing else changes automatically.** Rows not ticked keep their source. Unlinking or
re-linking never rewrites rows.

## OpenCode adapter

Sources read 26 December 2026: `opencode.ai/docs/console/` and its API, Go, harness and gateway pages,
the live public catalogues, and the official console CLI source (`anomalyco/opencode-console-cli`).

### Inference bases

| Tier | Base URL | Notes |
| --- | --- | --- |
| Console (pay-as-you-go credits) | `https://opencode.ai/inference/openai/v1` | Every Console model is served through the OpenAI-compatible API |
| Go / Go Plus / Go Teams | `https://opencode.ai/inference/go/openai/v1` | Needs a stable `x-opencode-session` per conversation; 403 `EntitlementError` without Go |

- One credential covers the whole Console workspace. The adapter detects which tiers are available and
  routes each model to its base: a model covered by Go uses the Go base, otherwise the Console base.
  Sending a Go-covered model to the Console base returns 403 `permission_error` telling the caller to
  use `opencode-go/…`; sending a model absent from the Go catalogue to the Go base returns HTTP 400
  `server_error` "… isn't included in OpenCode Go" (observed).
- Auth on inference: API keys go as `Authorization: Bearer oc_sk_…`; device sign-in access tokens go as
  `Authorization: Bearer <access>` with `x-org-id: <org_id>`. Both were accepted by the Go base.
- Requests use `@ai-sdk/openai-compatible` with `guardedFetch` and a stable `x-opencode-session` header
  (`ses_` + an id derived from workspace, feature and subject: the conversation for chat replies and the
  agent, the comment for comment drafts, the run for tests and calibration, the attachment for voice).
  The Go base rejects a call without the header with HTTP 400 `MissingSessionID` (observed). The SDK
  returns OpenCode's billing fields on `result.usage.raw` (`cost`, `opencode.*`) — verified.
- **Free-tier chat models are not offered.** Documented as available only from inside OpenCode, and the
  spike's retest could not use them anywhere: direct calls with the owner's sign-in token answered HTTP 429
  `FreeUsageLimitError`, and the signed-in relay answered `rate_limit` ("Free usage limit reached…"), both
  before and after the reset estimate. By the owner's decision rule the product ships Console paid + Go only
  and no relay. The parser still knows the `free` tier; `freeModels` in the adapter is false, so those
  models are dropped on sync.

### Catalogue

- Console catalogue: `GET https://opencode.ai/console/api/v1/models` returns providers `opencode` and,
  only with a Go subscription, `opencode-go`; each model has type, limits, cost, modalities, capabilities
  and its API base. Also available: `GET https://opencode.ai/inference/v1/models` and
  `GET https://opencode.ai/inference/go/v1/models` (public, or narrowed to the credential), where each Go
  model also carries `go.monthly_usage`, `go.training`, `go.zdr`, `go.limited_regions` and `go.featured`.
- Cached in `linked_account_models` per account, refreshed on link, when the AI page opens if the cache
  is older than ten minutes, and by the worker daily. A model missing from a later sync is treated as
  gone. Text rows list type `chat` models. The voice row lists type `chat` models whose
  `modalities.input` contains an `audio/*` entry.
- **Voice notes use audio-capable chat models only**, never the dedicated transcription models
  (`gpt-transcribe`, `whisper-*`, `gemini-transcribe-1`, `voxtral-*`). Today's public list includes
  `mimo-v2.6-flash-free` (Console, free), `mimo-v2.6-flash` and `mimo-v2.6-pro` (Go), Gemini 3.5–4.x
  Flash, Qwen3.8 Omni Flash, Muse Spark and GPT 6.3 Astra.
- The voice call is a raw OpenAI Chat Completions request, not an AI SDK file part: in
  `@ai-sdk/openai-compatible@3.0.111` only `audio/wav` and `audio/mp3`/`audio/mpeg` become
  `input_audio`, and any other audio media type throws `AI_UnsupportedFunctionalityError` (observed with
  `audio/ogg`). The adapter sends `input_audio` with the audio's own format itself (`ogg` was accepted
  for OGG Opus voice notes) plus the instruction to write the voice note down. Read the transcript from
  `choices[0].message.content`, and take `message.reasoning` (stripping a leading thinking tag) when
  `content` is empty, because thinking models sometimes put the transcript there. Feed the result into
  the existing transcript pipeline.
- Spike result on transcription quality: `gemini-4-argon` (Go) transcribed Arabic and English correctly
  into `content` (Arabic examples: «الفتح الإسلامي لمصر», «أبو زيد الهلالي»). `mimo-v2.6-flash` was
  correct on English but unreliable on Arabic (transliterated, garbled or only in `reasoning`), and
  `mimo-v2.6-pro` returned nothing on the Arabic clip tried. The voice picker still lists every
  audio-capable chat model; this evidence goes in the operator docs, and `gemini-4-argon` is the model
  the docs recommend for Arabic voice notes.

### Usage and failures

- Each OpenCode call writes a row in `linked_usage`: feature, model, tier, state, failure code, tokens,
  audio seconds, and the billing fields from the response (`usage.cost`, `usage.opencode.billing_source`,
  `list_cost`, `allowance`). Text calls go through `generateText`, where the complete provider usage
  JSON is on `result.usage.raw`; voice calls read the raw response's `usage`. No words are stored.
- Go meters come from `GET https://opencode.ai/inference/go/v1/usage` (rolling, weekly and monthly
  percent, status and `resetsAt`). Console spend this month comes from the recorded `cost` values.
- Failure codes map to plain reasons (statuses observed in the spike): 401 `authentication_error` → sign-in
  ended, reconnect; 400 on the Go base "isn't included in OpenCode Go" → the model is not covered by Go;
  403 `permission_error` → Console model disabled in the workspace, or Go model sent to the wrong base;
  402 `invalid_request_error` "billed from your balance… balance is empty" → Console credits exhausted;
  429 `FreeUsageLimitError` → free-tier limit; 400 `MissingSessionID` → the `x-opencode-session` header
  was not sent; other 429 → Go limit or rate limit; 404 → model gone; other 4xx → refused; timeouts and
  5xx → unavailable. The existing circuit breaker behaviour applies per account and model.

### Privacy

By the owner's decision: **no privacy note, no per-model training or retention badge, and no gating**.
Every listed OpenCode model is selectable regardless of whether it trains on or retains data. OpenCode's
terms and the per-model facts stay documented in `docs/PROVIDERS.md` only, with links to the Console
privacy pages. The standard owner agreement checkbox is not shown for OpenCode linking.

## Interface

One page, **Settings → AI** (existing route), in English and Arabic, both themes, keyboard usable, 360 px
wide:

1. **Your AI providers** — the existing provider cards, switches, caps and usage/spending, visually
   unchanged except the old drafts/voice switches now live in the feature rows.
2. **Linked AI accounts** — OpenCode card: connect (sign-in button + API key field), pending sign-in
   (link, code, waiting state, cancel), connected state (workspace name, credential kind, Go active or
   not, model counts, Go meters, spend this month, pause, replace, disconnect), usage per feature. Later
   providers appear as cards beside it.
3. **Features** — the eight rows: on/off, source, model (grouped Go then Console, with a Free group if
   unlocked), availability and reason, compact per-feature usage, and the fallback switch with its
   warning. The reply-check row keeps its off / trial / on mode.

## Data and code

New migration `170-linked-ai-accounts.sql`, then `docs/SCHEMA.md` and `npm run schema` updated:

| Table | Purpose and key fields |
| --- | --- |
| `linked_accounts` | One row per workspace and provider: `workspace_id`, `id`, `provider` (OpenCode first), `credential_kind` (`api_key` or `oauth`), `external_id`, `label`, `status` (`active`, `needs_reconnect`), sealed `secret`, `key_hint`, `expires_at`, `paused_at`, `failure`, `connected_by`, `connected_at`. Unique `(workspace_id, provider)`. |
| `linked_sign_ins` | Pending device sign-ins: `workspace_id`, `id`, `user_id`, `provider`, sealed `secret`, `expires_at`, poll interval. Deleted on completion or expiry. |
| `linked_account_models` | Cached catalogue per account: `workspace_id`, `account_id`, `model_id`, `tier` (`go` or `console`), `type`, `name`, `featured`, `input_modalities`, `cost`, `limits`, `go` metadata, `synced_at`. Primary key `(workspace_id, account_id, model_id)`. |
| `linked_usage` | One row per call, same shape as `ai_usage` plus `account_id`, `feature`, `model_id`, `tier`, `cost`, `allowance`, `billing_source`. No caps, no reservation; rows settle to `done` or `failed`. |
| `ai_feature_settings` | One row per workspace and feature: `enabled`, `source`, `model_id`, `mode` (reply checks only), `updated_by`, `updated_at`. |
| `ai_linked_settings` | One row per workspace: `fallback` boolean default false, `updated_by`, `updated_at`. |

The legacy `ai_settings.drafts`, `voice` and `checks` columns stay as mirrors for older screens and
triggers: `drafts` follows `agent_reply.enabled` (the row `automatic` depends on), `voice` follows
`transcribe_voice.enabled`, and `checks` follows `check_reply` and its mode. A trigger on `ai_settings`
keeps provision-sourced feature rows in step with direct legacy writes; per-feature writes set
`crm.skip_feature_sync` while they update the mirrors. The two queue triggers (`queue_reply_check`,
`queue_transcript`) now read `ai_feature_settings` directly. `ai_calibrations` accepts either a
provision `service_id` or a linked `account_id` and `model_id`.

Every new table carries `workspace_id`, a composite key, forced row-level security, grants to
`crm_runtime` and an entry in `tenantTables` in `src/postgres.ts`; all reads and writes go through
`scoped()`.

- **Adapter layer** (`src/ai/linked/`): a provider contract covering credential kinds (API key, device
  sign-in with refresh and revoke), catalogue sync, tier/entitlement probe, usage meters, text call,
  audio-in-chat call and failure mapping. `opencode.ts` implements it first. A later provider login (for
  example ChatGPT) adds an adapter, not tables.
- **Feature resolver** in the gateway: every AI call site passes its feature. `ask` and `listen` split
  into the provision path (unchanged) and the linked path. The linked path checks feature enabled,
  account active and not paused, and model availability, calls OpenCode, records `linked_usage`, and on
  the fallback codes retries once through the provision path (which records `ai_usage` and applies caps
  and `planStops`).
- Gates that read `ai_settings.drafts`, `voice` and `checks` today move to `ai_feature_settings`:
  `reserve`'s `allows`, `draftComment`, the draft action, transcript and reply-check queue functions
  (the two trigger functions in a migration), calibration, agent tests, the agent arrival check and the
  profile trial. Reply-check queuing keeps honouring the off / trial / on mode.
- New routes under `app/api/ai/` for the linked account (start sign-in, poll, link key, disconnect,
  pause, refresh status) and for feature rows and the fallback switch; owner or deputy required for
  writes, managers read-only, rate limit `limit('connection')` on connect attempts as today.
- Notices on the AI page when an account needs re-login or a chosen model is gone; no email unless the
  existing AI notice pattern is reused.

## Spike first (free models, OAuth on inference, audio transcription)

Run as a throwaway in `/tmp/opencode-spike` on the VPS only. Nothing else on the VPS is touched, and no
product code is written until the spike is read. Access: the owner saves a temporary Models-only key for
a workspace that has Go and some Console credits at `/tmp/opencode-spike/credentials` (mode 600) and
approves the device sign-in in the browser when asked. The temporary key is revoked afterwards.

1. Direct calls with the API key and with the device-login access token to a free model on
   `https://opencode.ai/inference/openai/v1/chat/completions` to see whether the documented 403 appears
   (first observation was 429 free limit; see the log).
2. Device flow end to end: code request, browser approval, token poll, refresh rotation, revoke.
   `GET /inference/go/v1/usage`, a Go model call and a Console paid model call through the AI SDK with
   `x-opencode-session`; read where the billing fields arrive in the SDK result.
3. Install the OpenCode CLI on the VPS in the spike directory, run `opencode serve` on localhost, sign in
   to the owner's account, and call a free model (`mimo-v2.6-flash-free`, `big-pickle`) through the
   server API (`/api/experimental/generate/text`), noting binary size, memory, latency and stability.
4. Send an Arabic and an English voice note to an audio-capable chat model (MiMo free through the relay
   or `mimo-v2.6-flash` through Go directly) and check transcript quality and the request shape.
5. Check the OAuth access token against the inference endpoints. The CLI uses it for Console APIs only,
   so whether `/inference` accepts it is unproven.

**Decision rule.** Direct free-model calls work with the device token → include the Free tier in the
catalogue. Only the relay works, and it is stable with modest memory → decide whether to ship the relay
for free models or go direct-only. Neither works → ship Console paid + Go only and list no free models.
If the OAuth access token is refused by `/inference`, the sign-in path is limited to what it does work
for and the API-key paste remains the documented way to call models. Audio transcription quality is
judged here too.

## Verification after the build

- Local stand-in for the Console endpoints built from spike captures; no test depends on the live
  service.
- Playwright specs for the hub, connect dialog, feature matrix, fallback warning, EN and AR, both themes,
  360 px and keyboard use.
- DB and route specs: key link and validation, device flow start/poll/expire/cancel, refresh single-use
  rotation and concurrent refresh, revoke on disconnect, tenant isolation (RLS, two workspaces), owner
  vs manager permissions, catalogue sync, model gone, account needs re-login, pause, per-tier routing,
  stable session header, audio-in-chat request, usage attribution, fallback trigger matrix (each code
  fires or does not), our caps and plan `ai_calls` untouched by OpenCode calls and charged on fallback.
- One recorded live smoke against the owner's account in `docs/evidence/`, then `docs/requirement-evidence.json`
  updated and `npm run requirements`, plus `npm run schema`, types, format and the full test suite.
- Docs updated: this file, `PROVIDERS.md` (OpenCode terms and data handling), `ARCHITECTURE.md`,
  `SCHEMA.md`, `COSTS.md`, `DATA.md`, `API.md`, the owner guide, `sbom.cdx.json` / `THIRD_PARTY_NOTICES.md`
  if any package is added.

## Sources read on 26 December 2026

- Console docs: https://opencode.ai/docs/console/ and https://opencode.ai/docs/console/models/ (served at
  `/docs/zen/`), https://opencode.ai/docs/console/go/, https://opencode.ai/docs/console/harnesses/,
  https://opencode.ai/docs/console/gateways/, https://opencode.ai/docs/console/api/,
  https://opencode.ai/docs/console/api/inference/, https://opencode.ai/docs/console/api/models/,
  https://opencode.ai/docs/console/api/management/
- Live catalogues: https://opencode.ai/inference/v1/models (145 entries) and
  https://opencode.ai/inference/go/v1/models (42 entries)
- Official Console CLI source, branch `dev`: `src/console-client.ts`, `src/contract.ts`,
  `src/credentials.ts`, `README.md` at https://github.com/anomalyco/opencode-console-cli
- OpenCode server API: https://opencode.ai/docs/build/api/ and https://opencode.ai/docs/cli/web/

## Spike log

### 26 December 2026, no-credential probes on the VPS

- VPS: Linux 6.8 x86_64, about 7.5 GB RAM available, 48 GB free on `/`. The spike lives only in
  `/tmp/opencode-spike` with its own `XDG_*` directories. Nothing else on the host was touched.
- Binary: the current standalone Linux x64 tarball (130 MB) unpacked to one 271 MB `opencode` binary,
  **v2.6.7**. `opencode serve --hostname 127.0.0.1 --port 45123` started in about 4 seconds. Memory
  (RSS): about 230 MB at idle, 320–350 MB after several calls.
- `GET /api/info` answers with version and URL. `GET /api/integration/opencode` reports three connection
  methods: `key` ("API key (service account)"), `env` (`OPENCODE_API_KEY`) and an OAuth `device` method
  labelled "OpenCode account" with a hidden server field defaulting to `https://opencode.ai/console`.
- Without any account or key, `GET /api/provider` shows provider `opencode` with `apiKey: "public"`, and
  `GET /api/model` lists the public models including the free ones (`big-pickle`,
  `mimo-v2.6-flash-free`, `deepseek-v4.1-flash-free`, …) as active and enabled.
- `POST /api/experimental/generate/text` takes `{ prompt, model?: { id, providerID, variant? } }` and
  answers `{ data: { text } }`. Calling `big-pickle` through it with no account reached the provider and
  came back `502 ProviderRequestError`, reason `rate_limit`: "Free usage limit reached. Free models work
  in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going", with `retryAfterMs`
  about 4,151,000 (about 69 minutes).
- `POST https://opencode.ai/inference/openai/v1/chat/completions` for `big-pickle` with no
  `Authorization` header answered **429** `FreeUsageLimitError` with the same wording, not 401. Whether a
  valid key gets the documented 403, and whether signing in to an OpenCode account lifts the free limit,
  is tested next with credentials.
- Device code request works without credentials:
  `POST https://opencode.ai/console/auth/device/code` with
  `{"client_id":"opencode-console-cli","supports_org_scope":true}` returned a 40-character
  `device_code`, a `user_code`, `verification_uri` `/console/device`, `verification_uri_complete`
  `/console/device?user_code=…&client_id=opencode-console-cli` (**relative to https://opencode.ai**,
  unlike what the CLI's URL parser allows for a configured server), `expires_in: 600` and `interval: 5`.
- `POST /api/session` creates a session (`{ data: { id: "ses_…", … } }`) without credentials.

### Credential phase, same day

**Console device sign-in (official CLI client id).** The owner approved the device link; polling
`/console/auth/device/token` returned an access token (39 characters), a refresh token (39 characters),
`expires_in` 2,591,999 (about 30 days) and `org_id`. `GET /console/api/v2/me` reported the workspace
"Personal", credential kind `session` and role `owner`. One refresh with `grant_type=refresh_token`
returned a new access and a new refresh token (both rotated, same org, 30 days again) and the new access
token was accepted. (Reusing an old refresh token was not tried because the source says that revokes the
sign-in.)

**Workspace capabilities.** With the OAuth token, `GET /console/api/v1/models` returned provider
`opencode-go` with 42 models and provider `opencode` with 37 models. The 37 are the free chat/decision
models plus media, speech, transcription and realtime models; no paid Console chat text model is enabled
in this workspace. Go is **Go Plus**: usage returned rolling 0%, weekly 48%, monthly 33% with reset
times. Console balance is empty: a TTS call on the Console base returned 402 "This model is from OpenCode
API, which is billed from your balance, not your Go subscription… balance is empty". Calling a disabled
Console model returned 403 "Model access is disabled for … in this workspace"; calling a Go model on the
Console base returned 403 "included in your OpenCode Go subscription. Use opencode-go/… instead".

**OAuth token on inference (it works).** `POST /inference/go/openai/v1/chat/completions` with
`Authorization: Bearer <access>`, `x-org-id` and `x-opencode-session` for `glm-5.3-flash` returned 200
"pong" in 0.67 s. `usage` carried `cost: 0` and `opencode: { billing_source: "go-plus", list_cost,
allowance, tokens }`. Without `x-opencode-session` the Go base returns 400 `MissingSessionID`. A bad
token returns 401 `authentication_error` on inference and `AuthError` on `/inference/go/v1/usage`.

**AI SDK (temp project in the spike directory, `ai@7.1.18` + `@ai-sdk/openai-compatible@3.0.111`).**
`createOpenAICompatible({ baseURL, apiKey: access, headers: { 'x-org-id', 'x-opencode-session' } })` with
`generateText` worked for text (17→8 tokens, "pong"); the full provider usage JSON including `cost` and
`opencode.*` is on `result.usage.raw`. Audio file parts work for WAV (`gemini-4-argon` transcribed an
Arabic clip as "الفتح الإسلامي لمصر"), but any other audio media type throws
`AI_UnsupportedFunctionalityError: audio media type audio/ogg` — the SDK maps only `audio/wav` and
`audio/mp3`/`audio/mpeg`. Raw Chat Completions with `input_audio.format: "ogg"` was accepted by Console.

**Relay (`opencode serve` v2.6.7 on 127.0.0.1:45123).** Its own OAuth connect
(`POST /api/integration/opencode/connect/oauth` with `methodID: "device"`) returned a browser link with
client id `opencode-cli`; after the owner approved it, the attempt became `complete` and a connection
appeared. `/api/provider` then listed `opencode` (base `/inference/openai/v1`) and `opencode-go` (base
`/inference/go/openai/v1`, header `x-opencode-org-id`, websocket transport default). The relay catalogue
had 34 Go models and 9 Console chat models (including the audio-capable ones). `/api/experimental/usage/limits`
returned the same Go meters. Relay Go calls (`glm-5.3-flash`, `mimo-v2.6-flash`) returned 200 in
1.0–1.4 s; RSS was about 334 MB after 20 minutes.

**Free models before the reset.** Every free-model route tried returned the same limit while the window was
exhausted:
- relay without an account: `big-pickle` → 502 `ProviderRequestError` `rate_limit` with
  `retryAfterMs` ≈ 4,151,000;
- direct without auth and with the device token (`/inference/openai/v1/chat/completions`):
  `big-pickle`, `mimo-v2.6-flash-free` → 429 `FreeUsageLimitError`;
- relay signed in as the owner's account (`opencode/big-pickle`, `opencode/mimo-v2.6-flash-free`,
  `opencode/deepseek-v4.1-flash-free`): same 502 `rate_limit`, `retryAfterMs` ≈ 4,398,000, implying a
  reset around 20:18 UTC.

So free models were reachable in principle from both routes, but every call hit the account or address free
limit. The retest after the reset (below) repeated the same answers and settled the decision.

**Audio transcription via Go models (raw Chat Completions, `input_audio`, OAuth).** Test clips: an OGG
English sentence, an OGG Egyptian name, a WAV Arabic phrase and an OGG Arabic quote.
- `gemini-4-argon` (Go): correct on all — English "A rolling stone gathers no moss", Arabic
  "الفتح الإسلامي لمصر" (wav), "أبو زيد الهلالي" (ogg), "كأس العرب 2021" (ogg). Transcript in `content`.
  One call (8 s wav clip) read `list_cost` $0.002392 / `allowance` $0.009568 from Go allowance. One run
  with `max_tokens: 500` ended `finish_reason: length` after thinking; with `max_tokens: 2000` it was
  fine.
- `mimo-v2.6-flash` (Go): correct on English ("A rolling stone gathers no moss") in `content` with
  `reasoning_effort: none`, sometimes only in `reasoning`; unreliable on Arabic — "Abu za'id al-hilali"
  (transliteration), "كالسنة 2021", or empty `content` with the transcript in `reasoning`.
- `mimo-v2.6-pro` (Go): empty `content` and `reasoning` on the Arabic clip tried.
- Conclusion: list every audio-capable chat model as agreed, extract `content` with `reasoning`
  fallback, and recommend `gemini-4-argon` for Arabic voice notes in operator docs.

### Retest and free-tier decision, 26 December 2026 20:20 UTC

After the 20:18 reset estimate the retest gave the same answers:
- direct OAuth calls for `mimo-v2.6-flash-free` and `big-pickle` → HTTP 429 `FreeUsageLimitError` again;
- signed-in relay `big-pickle` and `deepseek-v4.1-flash-free` → 502 `rate_limit` with `retryAfterMs`
  about 3,947,000 and 4,011,000; `mimo-v2.6-flash-free` was not in the relay's own model list (404).

Under the agreed decision rule (neither direct nor relay free models could be used), the product ships
**Console pay-as-you-go + Go only, with no free tier and no relay**. `freeModels` stays false. The remaining
unverified live items are the API-key path (no key file was placed) and Console paid calls (balance empty).

**Cleanup.** Both device sessions were revoked at OpenCode (HTTP 200), the spike's `opencode serve` was
stopped, `/tmp/opencode-spike` was removed, and the temporary signing key was never placed. The relay
credential that one debug command echoed into the local tool log no longer works.
