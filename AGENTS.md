<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Product rules

This is a multi-tenant sales workspace for many unrelated businesses. OET With Dr Hesham is one client. Every client website speaks the same contract, `docs/CONNECTOR.md`. Anything specific to one client lives on that client's side of it, never in this code, copy, defaults or schema.

### Interface, copy and comments

1. Read `DESIGN.md` for direction.
2. Load `.claude/skills/antislop/SKILL.md` plus the skill for the work: `antislop-ui`, `antislop-layoutmobile`, `antislop-human`, `antislop-copywriting`, `antislop-code`.
3. The owner chose the mode on 2026-12-23: audit the existing screens and fix the findings, then **during** for all later work. Do not ask again.
4. Run the full Delivery Gate for each new screen and save the report in `anti-slop/`.

Every string ships in English and Arabic. Check both directions, both themes, keyboard use and 360px width.

### Server, data and infrastructure

anti-slop leaves this work out of scope except for comments. These rules carry the same standard:

- **AI never sends audio.** Owner, 30 December 2026: never build AI voice replies, text to speech, or any automatic path that can attach a sound file to a customer message. Staff may record their own voice notes, and speech may be turned into text.
- **Works or does not exist.** No stub endpoints, fake success or settings that change nothing.
- **Evidence over claims.** Start from a failing test. Record what ran. A mock never closes a live integration check.
- **Tenant scope.** Every business table has `workspace_id`, a composite key, forced row security and an entry in `tenantTables`. Every query runs through `scoped()`. Jobs carry IDs and recheck permission and state when they run.
- **One sender.** Chatwoot sends customer messages. The two exceptions are comments on Facebook and Instagram, which `src/comment-sending.ts` alone sends, and letters from a Microsoft 365 mailbox, which `src/microsoft.ts` sends through Microsoft Graph before the message server records them. `src/calls.ts` also sends Meta's own request to allow calls, when a member of staff asks for it. An uncertain send is reconciled before it is retried.
- **Money.** Integer minor units with a currency. Never add across currencies. Only verified commerce events create paid status.
- **Secrets.** Encrypted, scoped, rotatable, absent from logs, responses and this public repository. Do not commit server addresses or customer data.
- **Acceptance.** Update `docs/requirement-evidence.json` and run `npm run requirements`. Only an independent reviewer marks a row accepted.
