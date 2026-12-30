# What can cost money, and who agreed to it

This page names every outside service the product uses or can use, and says whether it is paid. Nothing here has been bought in your name. An empty cell under **Approved by** means that nobody has agreed yet, so do not order it.

No amounts stand here. The owner writes the amount after reading it at the provider on that day. [COSTS.md](COSTS.md) has what was measured, and [SUPPLY.md](SUPPLY.md) says who pays which fee.

Write names and amounts in your own copy, because this repository is public.

## Services

| Service | Used for | Is it needed? | Is it paid? | Whose account | Amount and date read | Approved by | Date |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A server at a hosting company | Runs everything | Yes | Yes, each month | Operator | | | |
| Storage outside the server, any that rclone reaches | Encrypted copies every night | No, but without it a lost server means lost data | Usually, by size | Operator | | | |
| A mail provider with SMTP | Invitations, password help, alerts | No. Without it people join by link | Often free up to a limit | Operator | | | |
| A domain | The public address | Yes | Yes, each year | Operator | | | |
| DNS, and a CDN if one is used | Leads the domain to the server | Yes | Often free, paid plans exist | Operator | | | |
| Certificates, for example Let's Encrypt | The lock in the browser | Yes | Free at Let's Encrypt | Operator | | | |
| A code host such as GitHub | Keeps the code and runs the tests on each change | Any git host will do | Free plans have limits on private code and test minutes | Operator | | | |
| A watcher outside the server | Says when the whole server is gone | Advised | Free and paid ones exist | Operator | | | |
| A password manager | Keeps the keys for two people | Advised | Free and paid ones exist | Operator | | | |
| Stripe | Lets clients pay their plan by card | No. Plans can be agreed by hand | Yes, a share of each payment | Operator | | | |
| Meta app and its review | Sign-in with Facebook for channels | For Instagram, Messenger, and WhatsApp by sign-in | No fee is known for the app or the review. Ask Meta on the day | Operator | | | |
| WhatsApp messages at Meta | Templates, and other messages that Meta charges | For WhatsApp | Yes, by message | Each business | | | |
| Adverts at Meta | Bring people into chats. The product only reads their costs | No | Yes | Each business | | | |
| TikTok Business Messaging | Messages from TikTok, if TikTok ever approves it | No | Not known | Operator | | | |
| Push services of Google, Apple and Mozilla | Ring the phones of staff | For notifications | No bill comes from them. No developer account is needed for the installed web app | Nobody | | | |
| Telegram bot | Telegram as a channel | No | No fee is known | Each business | | | |
| A mailbox with IMAP and SMTP | Email as a channel | No | Depends on the mailbox | Each business | | | |
| One AI service of the list below | Suggestions, automatic answers, checks and voice notes in words | No. AI stays off until a business connects one | Yes, by use | Each business | | | |

**AI services a business can choose:** OpenAI, Anthropic, Google Gemini, OpenRouter, Groq, Mistral, DeepSeek, xAI, Azure OpenAI, NVIDIA, and any address that speaks the OpenAI-compatible way. Some give free use for a trial. Free use can allow the provider to read or train on what it gets, so read [the table of terms](PROVIDERS.md#training-on-customer-chats) first.

**WhatsApp calls** that staff place are charged by Meta to the number's own account. AI never speaks to a customer. Prices stand in [CALL_CENTRE.md](CALL_CENTRE.md).

## Programs without a bill

These run on the operator's own server. Their makers send no invoice for the way they are used here.

| Program | What could still cost something |
| --- | --- |
| Chatwoot Community, the message server | Functions in its `enterprise` folder need a paid licence. The build used here is the Community one. Its own voice calls belong to the paid part |
| Redis, for the message server only | Free here under one of three licences. The owner records which one, because they set rules for offering Redis itself as a service |
| PostgreSQL, twice, and pgvector | Nothing known |
| SeaweedFS, the file store | A paid edition exists and is not used |
| rclone, Node.js, and in the rehearsal Mailpit and Caddy | Nothing known |
| The npm packages in [the notices](../THIRD_PARTY_NOTICES.md) | Nothing known. Next.js and the AI SDK come from a company that also sells hosting. That hosting is not used |

## Before you say yes to one

1. Read the price at the provider and write it down with the day.
2. Open the account in the name of whoever pays, never in the name of the builder.
3. Set the provider's own limit on spending, where it has one.
4. Name a second person who can sign in.
5. Fill in the row.
