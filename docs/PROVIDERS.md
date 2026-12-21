# Provider verification and authorisations

## Disposable Chatwoot Community environment

The current Windows host has neither Docker nor a working WSL installation. The image manifest and contracts were verified without starting a container. Run this recipe on an authorised local host with a Docker engine. Never reuse an existing business’s Chatwoot server for this smoke test.

1. Copy `infra/.env.chatwoot.example` to `infra/.env.chatwoot.local`. Fill `SECRET_KEY_BASE`, `POSTGRES_PASSWORD` and `REDIS_PASSWORD` with independent random secrets from a local password manager. Mount provider credentials from a secret manager in any future staging setup. Keep credentials and unmasked payloads out of files tracked by Git and out of screenshots and shell transcripts.
2. Start Chatwoot’s dependencies and prepare the database. [Chatwoot Docker guide](https://developers.chatwoot.com/self-hosted/deployment/docker)

   ```powershell
   docker compose -f infra/compose.chatwoot.yml up -d postgres redis
   docker compose -f infra/compose.chatwoot.yml run --rm rails bundle exec rails db:chatwoot_prepare
   docker compose -f infra/compose.chatwoot.yml up -d rails sidekiq
   ```

3. Create a super admin on the disposable instance and create a platform app using the super admin interface. Supply its provisioning token as `CHATWOOT_LOCAL_PLATFORM_TOKEN` to the terminal process through the password manager. Platform permissions are for creating synthetic accounts/users and assigning a user to its own account. The two resulting per-account user tokens are used for API inbox, messages and reads. They expire with disposal of the environment. [Platform API](https://developers.chatwoot.com/api-reference/accounts/create-an-account)

   ```powershell
   $env:CHATWOOT_URL = 'http://127.0.0.1:3200'
   $env:CHATWOOT_ALLOW_LOCAL_FIXTURES = '1'
   npm.cmd run test:chatwoot
   ```

4. Verify the harness creates two separate accounts, creates an API inbox, posts an enquiry, sends a reply and a private note, reads the resulting message state and gets a denial when the other account’s token tries to read it. The harness leaves only synthetic records on the disposable instance. If a write times out, inspect the instance before retrying. The script has no automatic POST retry. The app uses its local sink until its own provision, mapping, signed ingestion, relay status and reconciliation pass on this runtime.

## Approvals and missing contracts

| Provider | Exact action and minimum access | Affected acceptance | Interim flow and evidence required |
| --- | --- | --- | --- |
| WhatsApp Cloud and coexistence | An authorised business administrator completes Tech Provider access verification or authorises a partner. Get App Review and Advanced Access for the exact WhatsApp business management and messaging permissions required by Embedded Signup. Authorise a dedicated eligible test number and its WABA. Use current Embedded Signup v4, onboarding and history permissions only where the owner opts in. [Tech Provider](https://developers.facebook.com/docs/development/release/tech-providers/) · [Coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) | `S1.07`, `S2.06`, `0.02–0.04`, `1.01`, `1.05`, `3.07–3.09` | Use the demo sink. Test both directions and phone echoes, duplicates, non-identifiable senders, reauthorisation, revocation, permission refusal, consent and history rules. Confirm available six-month scope and the 24-hour initiation deadline in the eligible flow. Group messages remain in the phone app. Historical data must be excluded from automations and new-enquiry metrics. |
| Instagram and Messenger | Business authorises only the test professional Instagram account or Page through official Chatwoot onboarding. Request messaging, webhook and Page permissions required by the chosen connector and current App Review. [Meta partner access](https://developers.facebook.com/docs/development/release/tech-providers/) · [Messenger setup](https://developers.chatwoot.com/self-hosted/configuration/features/integrations/facebook-channel-setup) | `S1.07`, `0.02`, `1.02`, `3.08` | Use the demo sink. Verify one incoming and outgoing thread for each service and prove revocation in one business leaves the other intact. |
| Web chat, email and Telegram | Use a disposable test site, one local test mailbox and a dedicated test bot. Restrict the mailbox credentials to that inbox and keep the bot token scoped to the test bot. [Chatwoot inbox API](https://developers.chatwoot.com/api-reference/inboxes/create-an-inbox) | `0.02`, `0.05`, `1.02`, `1.08` | Start with the local Chatwoot smoke. Test real round trips, attachments, failed delivery, attribution and routing for each test asset. |
| OET and Fawaterak | Obtain the authorised OET sandbox API base, hashed or signed sample events, read-only access to eligibility and dated offers, scoped checkout rights, order-status reconciliation and an isolated Fawaterak staging merchant identity. [Fawaterak sandbox API](https://fawaterak-api.readme.io/reference/initiate-and-process-payments-step-2) | `0.08–0.09`, `2.01–2.10`, `4.01–4.02` | Use synthetic catalogue and signed fixtures. Agree stable identifiers and event authority for registration, enrolment, regional quote, payment, refund, activation and renewal. Confirm Tutor Book eligibility for enrolled and unenrolled accounts and reconcile after duplicate and reversed event delivery. |
| Retail pilot | Authorise a demo catalogue and read-only stock and fulfilment state, with scoped test checkout permissions if using an existing merchant’s provider. | `S1.10`, `S2.10`, `2.04–2.09` | Use the built-in synthetic catalogue. Test item quantity, stock reservation, shipping, refund and dispatch reconciliation with a retail owner. |
| SaaS billing | Authorise a dedicated Stripe sandbox. Use restricted test permissions for customer and subscription management, hosted checkout, billing portal and webhooks. Keep merchant data and credentials separate. [Stripe Billing webhooks](https://docs.stripe.com/billing/subscriptions/webhooks) · [Stripe customer portal](https://docs.stripe.com/customer-management) | `S2.01–S2.04`, `S2.07`, `S2.10` | No subscription charging in this build. Test signed events, out-of-order subscription updates, retry, grace periods, cancellation, allowances and independence from merchant receipts. |
| AI and transcription | Authorise benchmark audio and knowledge, budget, processing location, retention and a redacted hosted evaluation. Local Whisper has no external service credentials. [Whisper model card](https://github.com/openai/whisper/blob/v20250625/model-card.md) | `0.09`, `4.01–4.10` | Send an editable catalogue-derived draft and transcribe manually while unavailable. Compare Egyptian Arabic, English and mixed speech on validated labels, prices, names, ambiguity, latency and cost. |
| Commercial release | Confirm licence and brand rights, privacy and subprocessors, hosting, backup and support, pilot results and pricing approvals. | `S2.10`, `5.08–5.10` | No public deployment or paid onboarding. Obtain evidence from the two distinct pilots, independent QA and the owner. |
