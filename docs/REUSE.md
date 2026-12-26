# Upstream decisions

## Chatwoot Community

Use the Community container for messaging. Candidate `v4.21.0`, commit `75a09870f9df4f885a09608ade7b6d524aa57c5a`, image `chatwoot/chatwoot:v4.21.0-ce@sha256:e27f75dd02652da0da511d5f19cf025272ef883937be5e6da145b4e136232a95`. The tag and registry digest resolved. The upstream image pins Ruby 3.4.13 and Node 24.22.1. Companion PostgreSQL 16 with pgvector and Redis images are digest-pinned in the local Compose recipe. The release and licence were reviewed. [Release](https://github.com/chatwoot/chatwoot/releases/tag/v4.21.0) · [Community licence](https://github.com/chatwoot/chatwoot/blob/v4.21.0/LICENSE)

Reviewed the pinned `swagger/tag_groups/platform_swagger.json`, `application_swagger.json` and `client_swagger.json`, Community `app/views/api/v1/models/_inbox.json.jbuilder`, `app/listeners/webhook_listener.rb` and API conversation routing. Keep provisioning credentials in the local CLI only. Use distinct per-account credentials for inbox messages. The adapter contract test exercises the documented paths and bearer authentication. Live provisioning, both directions of message exchange, signed deliveries, connectors, attachments, presence, templates, CSAT, reporting and exports still require runtime evidence. No fork or patches. [API documentation](https://developers.chatwoot.com/introduction)

## Chatwoot-Kanban and WaCRM

- Chatwoot-Kanban `f1b466efb9db31bdb8a8475b03a1b8c458a57384`, MIT. `app/routers/kanban.py` writes tasks to contact-scoped attributes and uses one active task per contact. `app/routers/webhooks.py` uses contact-scoped reconciliation, which is incompatible with independent opportunity deadlines. The product owns independent opportunities and tasks. The two-opportunity test passed. No code imported. [Kanban repository](https://github.com/CrisAlva1414/Chatwoot-Kanban/tree/f1b466efb9db31bdb8a8475b03a1b8c458a57384)
- WaCRM `187492f8ec4f1c6da1d76c37e88981af76c69aca`, MIT. `src/lib/ai/context.ts` reads WaCRM-specific message rows through Supabase and excludes non-text media. `src/lib/ai/knowledge.ts` uses WaCRM’s storage and retrieval layer. The dashboard broadcast and flow editors depend on its separate sender and storage. These components are coupled to its authentication, teams and customer database. Build the quote draft and remaining controls against the product’s own records. No code imported. [WaCRM repository](https://github.com/ArnasDon/wacrm/tree/187492f8ec4f1c6da1d76c37e88981af76c69aca)

## Speech

Whisper candidate `v20250625`, commit `31243bad24cc746f07d4c8bfdd2d974872cb1803`. The upstream code and weights are MIT. `whisper/transcribe.py` and the pinned runtime are candidates for a separate local worker. Not used in this build. Each client's own speech service writes the transcripts, and staff can type them. The operator needs approved test audio and a hosting decision before comparative testing. [Whisper release and licence](https://github.com/openai/whisper/tree/v20250625)

## AI services

`src/ai` calls each client's own provider through the Vercel AI SDK, `ai@7.1.18` with the `@ai-sdk/*` adapters for OpenAI, Anthropic, Google, Azure, Groq, Mistral, DeepSeek, xAI and compatible services, and `@openrouter/ai-sdk-provider@3.1.0`. All are Apache-2.0. Every request goes through the app's own address guard, which refuses private networks and redirects. The SDK's telemetry stays off. No prompt or answer is written to a log. [AI SDK](https://github.com/vercel/ai) · [OpenRouter provider](https://github.com/OpenRouterTeam/ai-sdk-provider)

Consumer subscriptions such as ChatGPT, Claude and OpenCode plans are not offered, because their terms do not cover a hosted service for several businesses. NVIDIA trial addresses are refused, because they are for evaluation and exclude personal data. Checked on 2026-12-23. Each client accepts its provider's terms itself.

## Object storage and imports

The unmodified SeaweedFS `4.59` Windows binary at `60e76eee9075655a9020b59f1251431b2241f40a` ran the authenticated loopback S3 test. The binary is a local test dependency under its Apache-2.0 licence and is absent from the repository. Its digest, launch constraints and integration recipe are recorded in [private conversation files](ATTACHMENTS.md). `src/object-store.ts` uses the standard AWS SDK v3 S3 client at `3.1195.0` for private writes and reads. The application authorizes downloads itself. Local filesystem fixtures remain available for deterministic tests. [SeaweedFS licence](https://github.com/seaweedfs/seaweedfs/blob/4.59/LICENSE) · [AWS SDK licence](https://github.com/aws/aws-sdk-js-v3/blob/main/LICENSE)

`src/catalogue-import.ts` uses `csv-parse@7.0.3` (MIT) for quoting, BOM and record boundaries. The application owns schema checks, workspace scope and import transactions. Review dependency changes against the lockfile and rerun preview, replay, rejection and stale-revision tests before upgrading. [CSV Parse source](https://github.com/adaltas/node-csv/tree/master/packages/csv-parse)

`src/mail.ts` uses `nodemailer@11.1.0` (MIT-0) to send account emails over SMTP. It adds no further runtime packages. [Nodemailer source](https://github.com/nodemailer/nodemailer)

## Notifications on phones

`src/push.ts` uses `web-push@4.0.0` (MPL-2.0, unmodified) to encrypt and sign what goes to a browser's push service. The request itself goes through the app's own checked sender. `src/web-push.d.ts` holds the few types the app needs. `scripts/icons.mjs` draws the app icons from the product's own mark. [web-push source](https://github.com/web-push-libs/web-push)

## Billing

`src/platform` uses `stripe@23.4.0` (MIT) for what clients pay for this product, with API version `2026-12-16.endive` fixed in code. Card details are entered on Stripe's own pages and never reach this app. Hosted checkout and the hosted portal replace any payment form of our own. [stripe-node](https://github.com/stripe/stripe-node)

`src/zip.ts` writes the files an owner takes away in the plain ZIP format with Node's own `zlib`, so it adds no dependency.

## Interface

`app/ui` uses `motion@15.0.3` (MIT) through its small `m` components for layout changes, gestures and exits, and React view transitions for page changes. `@fontsource-variable/readex-pro@5.3.1` (OFL-1.1) serves the typeface from the app, so no font request leaves the product. `@axe-core/playwright@4.14.1` (MPL-2.0) is a test-only dependency and is not shipped. [Motion](https://github.com/motiondivision/motion) · [Readex Pro](https://github.com/fontsource/font-files) · [axe-core](https://github.com/dequelabs/axe-core-npm)

## Upgrade

Record candidate tag, commit and digests in an isolated checkout. Review release notes and Community availability, check notices against the current dependency tree, start a clean disposable stack and run the local contract and real smoke. Also restore an exported test database into the candidate and rerun the checks. A failed migration requires restoring the matching pre-upgrade volumes and image digests together. The current Chatwoot recipe has yet to pass that exercise.

## Deployed images

`deploy/` pins each image by digest and changes none of them: Node.js 26.12.1, PostgreSQL 18.7, pgvector on PostgreSQL 16, SeaweedFS 4.59 (Apache-2.0), rclone 1.76.1 (MIT), Chatwoot Community 4.21.0 and Redis 8.12.2. [images.json](images.json) holds the exact list with each licence, and a test compares it with the recipes. The private rehearsal adds Mailpit (MIT) and Caddy (Apache-2.0). Redis serves Chatwoot only, on a private network. This release comes under a choice of three licences: RSALv2, SSPLv1 or AGPLv3 ([its licence file](https://github.com/redis/redis/blob/8.12.2/LICENSE.txt)). The owner has not recorded a choice yet. Read the licence again before each update, because it differs between versions.
