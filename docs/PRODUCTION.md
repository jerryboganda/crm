# Production settings and rollback

The app starts in production only when every setting below is present and valid. A failed start names the settings to fix and never prints their values. [OPERATIONS.md](OPERATIONS.md) covers installing, upgrading, backups and recovery.

| Setting | Value |
| --- | --- |
| `APP_ORIGIN` | Public `https` origin without a path |
| `AUTH_SECRET` | At least 32 random characters |
| `CRM_DATABASE_URL` | `crm_runtime` login. Add `?sslmode=verify-full` when the database is outside the private network |
| `CRM_AUTH_DATABASE_URL` | `crm_identity` login on the same database |
| `CRM_DATABASE_POOL`, `CRM_AUTH_DATABASE_POOL` | Optional. The most database connections that one app or worker process opens for its data and for sign-in. 20 and 10 without them. See [Database connections](#database-connections) |
| `CRM_CREDENTIAL_KEYS` | `version:base64` pairs of 32-byte keys, separated by commas. The highest version encrypts, and older versions still decrypt |
| `CRM_SMTP_URL`, `CRM_MAIL_FROM` | Optional pair. Mail account and sender. `smtp:` requires TLS except on loopback. Without it [people join by link](OPERATIONS.md#without-a-mail-account) |
| `CRM_S3_ENDPOINT`, `CRM_S3_BUCKET`, `CRM_S3_ACCESS_KEY`, `CRM_S3_SECRET_KEY` | Private file store. `http` is accepted only for a container on the private network. The key needs read, write and list on this bucket and nothing else |
| `CRM_TRUSTED_PROXIES` | Addresses or CIDR ranges of the reverse proxy and the CDN |
| `CRM_SIGNUP` | Set to `open` to allow public registration, which needs the mail account. While it is closed, invited people and owners approved in the service console can register |
| `CRM_ENVIRONMENT` | Optional. `production` (the default) or `staging`. Approvals, tokens and program identities of one installation are refused by the other, so a staging copy of the database cannot act on production |
| `CRM_CHATWOOT_URL`, `CRM_CHATWOOT_PLATFORM_TOKEN` | Optional pair. Message server address and platform app token. With them each new business gets its own message account. The token reaches every client account, so it stays on the server |
| `CRM_CHATWOOT_PUBLIC_URL` | Public `https` address of the message server, for Meta. Needed when `CRM_CHATWOOT_URL` is a private address |
| `CRM_CONTACT_EMAIL` | Optional. Shown on the public front page until **Service console → Name and look of the service** holds a support address |
| `CRM_VAPID_PUBLIC_KEY`, `CRM_VAPID_PRIVATE_KEY` | Optional pair. Signs notifications to staff phones. Without it the app says that this server cannot send any. [OPERATIONS.md](OPERATIONS.md#notifications-on-phones) shows how to make one |
| `CRM_META_APP_SECRET` | Optional. Secret of the platform's Meta app. Checks deliveries of past WhatsApp chats, and Meta's messages about deleted data and removed permission. Without it those messages are refused |
| `CRM_META_APP_ID`, `CRM_META_CONFIG_ID` | Optional pair, with the secret above. Lets owners connect a WhatsApp number by signing in with Facebook. [PROVIDERS.md](PROVIDERS.md#signing-in-with-facebook) lists what Meta needs first |
| `CRM_META_WORKSPACE_ID` | Restricts Meta sign-in and incoming events to one workspace UUID. Set it before supplying credentials on a dedicated installation. Leaving it empty keeps shared sign-in and disables Lead Ads. Lead Ads requires the Page grant `leads_retrieval` and the `leadgen` webhook subscription. |
| `CRM_META_PAGES_CONFIG_ID` | Optional, with the three above. A second login configuration of the same app. Lets owners connect a Facebook Page and its Instagram account. The message server needs `FB_APP_ID` and `FB_APP_SECRET` with the same values. See [PROVIDERS.md](PROVIDERS.md#connecting-a-page-and-its-instagram-account) |
| `CRM_STRIPE_SECRET_KEY`, `CRM_STRIPE_WEBHOOK_SECRET` | Optional pair. The product's own Stripe account, for what clients pay for this product. Without them nobody is charged and no plan is on offer. A test key shows a test notice on every plan |
| `CRM_CLIENT_DOMAIN` | Optional. Parent of one address per client, such as `clients.example.com`. Needs a wildcard DNS record and certificate |
| `CRM_DOMAIN_TARGET` | Optional. Host name that a client's own domain points to. Needs a certificate for each client domain |
| `CRM_DNS_SERVERS` | Optional. Resolver addresses for the ownership check. The system resolver is used otherwise |

`CRM_LOCAL_AUTH_MAIL_DIR`, `CRM_LOCAL_AUTH` and `STARTUP_DB` must be absent. Run migrations with `NODE_ENV=production` and `CRM_MIGRATION_DATABASE_URL`. That login has to be a superuser, or [the roles have to be prepared](POSTGRES.md#how-long-an-upgrade-takes). Expose the app only through the proxy, because request limits read the forwarded address.

Keep `CRM_CREDENTIAL_KEYS` in a password manager outside the server and its backups. Without it, a restored database cannot open client connections and each client must reconnect.

## Database connections

With the usual sizes the app opens at most 31 connections, one of them for the live stream of all screens, and the worker at most 30. Together they stay under the 80 in `deploy/compose.yml`, with room for the keeper and the operator script. If you raise a size or add an app or worker process, count again and raise `max_connections` too.

Each open screen holds one request open at `/api/live`. Browsers allow six connections to one address over HTTP/1.1, so serve the app over HTTP/2, as `deploy/nginx.example.conf` does. Otherwise a person with many tabs open runs out of them.

A connection remembers how it runs the queries that every open screen repeats: the counts, the list, a chat and the page around them. PostgreSQL needed longer to plan these than to run them. A connection holds up to about 30 MB for this, so `deploy/compose.yml` gives the database 1 GB. Count that in when you raise a pool. A pooler between the app and PostgreSQL has to support prepared statements.

[LOAD.md](LOAD.md) says how 50 people at work were tested and what came out. Before the queries kept their plans, 95 in 100 messages were on the screen within 2.5 seconds in the same test on a busy machine, and now within 1.6 on a quiet one. Your own server can differ. With six times as many messages a minute, one app process is almost fully busy, and two short runs gave 1.7 and 2.0 seconds. `npm run test:load` repeats it, on a machine with a [test database](POSTGRES.md#load-test) only.

## Worker

Run `npm run worker` beside the app with the same settings. It sets up message accounts, sends replies, copies customers' files, recovers missed messages, shares out new conversations, sends queued mail, checks client domains, raises due alerts and escalations, applies authenticator resets and removes expired counters. Several workers can run together. The service console reports when no worker has checked in for two minutes. `CRM_WORKER` starts the same work inside the local app and belongs to development only.

## Operators

An operator is an ordinary verified account, added on the server. Its authenticator is not compulsory (DEC-018), but set one up, because this account reaches every client:

```bash
npm run operator -- add person@example.com
npm run operator -- remove person@example.com
npm run operator -- list
```

The command uses `CRM_MIGRATION_DATABASE_URL`, because the app's own logins cannot add an operator. The console at `/operator` shows health, stopped jobs and totals for each business. It holds no messages or customer details. To look inside a business, an operator gives a reason and the owner approves it. Access is read only, ends by itself after the hours the request named, 24 at most, and both sides can end it sooner. A request nobody answers closes after seven days. Each request, approval, opened record and ending is in that business's audit log.

An operator can also approve a new owner while registration is closed, make a password link for someone who owns a business on a server without mail, and start the reset of a lost authenticator. The reset waits 24 hours, warns the person by email, and stops if they object or sign in with the authenticator.

Under **Service console → Businesses and limits** an operator does the following:

- **Create a business** with a plan and limits, and send its first admin a link. The admin becomes the owner. The operator does not become a member.
- Set limits for seats, channels and WhatsApp numbers. The seat limit is the most a business can have, whatever it pays for. The channel limit replaces the one of its plan.
- See what is in use against each limit. Seats taken and people at work now are two figures.
- **Suspend** with a reason and **Restore**. Staff read the reason and nothing else, API keys are refused, and the live screens close. Messages from customers are still stored, and nothing is sent, automatic or not. Replies that were waiting are marked as not sent and do not go out later unless someone sends them again. A broadcast whose time passed meanwhile needs approval again. Work that waits because of a suspension raises no alert. Approved support access still works.

## Public pages

`/privacy`, `/terms` and `/data-deletion` are for visitors and for Meta. Fill them in under **Service console → Public pages**. Until every fact is there in both languages, **Save and show the pages** is refused and visitors read that the pages are not published. The same page holds the addresses to copy into the Meta app and the requests that came from Meta. [What a review by Meta needs](PROVIDERS.md#what-a-review-by-meta-needs).

## Mail that can be stopped

The morning email carries `List-Unsubscribe` and `List-Unsubscribe-Post`. Gmail shows its button only if the DKIM signature covers both headers, so check that with your mail provider. Send yourself one, open **Show original** and look for both names in `h=` of the signature. The proxy must pass `POST /api/unsubscribe/` without a login or a challenge page.

## Client connections

Owners manage keys under **Settings → Connections**. A new shop key leaves the previous one working for one day unless the owner stops it. Webhook addresses carry the workspace: `/api/webhooks/merchant/<workspace>` and `/api/webhooks/chatwoot/<workspace>`. Each delivery is checked against that workspace's own secret, account and inboxes. Each business gets its Chatwoot account from the worker when the platform settings are present. Without them, the owner connects an existing account through the API.

## Plans and billing

The money clients pay for this product and the money their customers pay them never meet. Billing uses its own Stripe account, secret, webhook address and tables.

1. In Stripe, make a product and a recurring price for each plan. For extra use, make a metered price on a meter that adds up its values.
2. Use a restricted key with write access to Customers, Checkout Sessions, Subscriptions, Customer portal and Meter events, and read access to Prices, Meters, Invoices, Charges and PaymentIntents.
3. Send the events `customer.updated`, `customer.subscription.*`, `invoice.*`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `checkout.session.completed` and `checkout.session.async_payment_succeeded` to `/api/webhooks/billing`. An event only makes the app read the account again, so a missing or repeated one does no harm.
4. Turn on the customer portal for payment methods and invoices. Leave plan changes and cancellation off there, because the app shows their effect first.
5. Put each price on offer under **Service console → Plans and income**. The amounts come from Stripe. The limits are set there.

Refunds are made in Stripe. The console links to each client's Stripe page.

### Plans agreed by hand

Stripe is not needed for this. Under **Service console → Plans and income** add a plan under **Plans agreed by hand**, then put a business on it: seats, start, months, the price for the whole period and how it was paid. Clients cannot buy such a plan themselves.

- The owners and the operators get an email seven days before the end, or 30 for a period of more than three months, again three days before it, and once it has passed. After the end everything works for seven more days. Then automatic work stops, and people can still read, reply and download.
- **Renew** starts the new period where the last one ends, also when it is late. It can change the number of seats, which counts at once. **Periods and payments** keeps every period with its price and payment.
- A business has one plan at a time. While a card plan runs, no plan can be agreed by hand, and the other way round.
- Payments recorded here count as income in their own currency. **Record refund** notes what you gave back of a payment, in total. It lowers the income of the month of that payment, the owner sees it, and no money moves.

## Client API

Owners make keys and update addresses under **Settings → Developer access**. [API.md](API.md) is the reference for their developers.

## Closing a business and keeping records

An owner can take a copy of everything, set how long files and quiet customers are kept, remove one customer, or close the business under **Settings → Your data**. Closing stops all sending and disconnects every service at once. After 30 days the worker erases the business, its files and its message account. The service console lists what is closing. What stays is the date, the anonymous number of the closed business and what it had paid for this product.

**Backups.** A dump still holds what was erased after it was taken. Each erasure also leaves a note in the file store, without names. After a restore of the whole server, `npm run restore -- server` reads those notes and erases again. Copies leave the backup after `CRM_BACKUP_DAYS`. See [Getting back what was lost](OPERATIONS.md#getting-back-what-was-lost).

## Holding one client's work

The service console can hold automatic follow-ups, AI or outgoing updates for one business, with a reason that the business sees. Held work waits and goes on afterwards. The worker gives each business at most four jobs at a time, so a busy one cannot keep the others waiting.

## Request limits

Limits live in `request_limits`, so every app process shares them. The figures are in `src/limits.ts`. In production, sign-in allows three attempts in ten seconds for one account from one address, and 60 a minute from one address for all accounts together, so an office behind one address can start work at the same time. Authenticator and recovery codes have the same 60 a minute for one address, and ten wrong codes lock that account's codes for 15 minutes. A whole IPv6 /64 counts as one address. Registration allows three attempts per address in ten seconds. The worker removes expired counters.

## Refusals

A refused read, export or change is written to the audit log of the workspace it targeted as `access.denied`, with the attempted action. One account adds at most about 100 such rows per workspace each hour.

## Watching

`/api/health` answers when the app and its database work. `/api/health/work` answers 503 and names what stopped: `worker`, `queue` for work that waits more than 15 minutes, or `backup` for a good backup older than 26 hours. It holds no other detail, so any monitor may read it. The keeper reads it every five minutes and writes to the operator.

The service console shows the same trouble, who was told, and when a copy last left the server. [Who hears about trouble](OPERATIONS.md#who-hears-about-trouble) says how to choose that person.

## Encryption on the way

Browsers, Meta, the mail server and the backup place are reached over TLS. In `deploy/compose.yml` the app, the databases, the file store and the message server talk over a private Docker network on one server, and that traffic is not encrypted. If you move one of them to another server, use `sslmode=verify-full` for a database and `https` for the others.

## Rollback

Migrations run forward only. Take a dump before upgrading. An upgrade is one transaction with a short pause: about two minutes for a million messages in [our measurement](POSTGRES.md#how-long-an-upgrade-takes).

| Migration | Going back |
| --- | --- |
| `013-completion-stage`, `014-contacts-and-teams` | Restore the dump. `014` moves names and phones into contacts and drops the old columns, so the earlier app cannot read the new schema |
| `015-integrations`, `016-request-limits` | Additive. The earlier app runs on this schema. Clients then need the previous signing arrangement, so prefer fixing forward |
| `017-contact-profile`, `018-jobs`, `020-chatwoot-provisioning`, `021-branding-and-addresses` | Additive. The earlier app ignores the new columns and tables. Client addresses stop opening, and queued jobs wait until the newer worker returns. Message accounts already created stay on the message server |
| `019-invitations-and-setup` | Changes existing invitation and business rows. Restore the dump, or fix forward |
| `022-operators-and-support` | Additive. End open support grants before going back, because the earlier app cannot show or end them. It does not honour them either |
| `023-messaging` | Restore the dump, or fix forward. It moves the chat's channel, message states and alerts into new columns and triggers that the earlier app does not fill. Stop the worker first, so no reply is half sent. Messages stay on the message server, and the next catch-up reads them again |
| `024-live-access` | Additive. Drop its two triggers to go back |
| `025-sales-and-connectors` | Restore the dump, or fix forward. It moves each offer's item into offer lines and drops the old column, so the earlier app cannot read offers. Ask each connected website to keep its events and send them again after the restore. Repeats change nothing |
| `026-outreach` | Pause everything under **Settings → Automatic follow-ups** and stop the worker first. Then restore the dump, or fix forward. The earlier app cannot show a customer's own stop request or the two new alerts, and it does not run messages planned for later |
| `027-ai` | Additive. Pause everything under **Settings → AI help** and stop the worker first. The earlier app runs on this schema and ignores AI services, approved answers, transcripts, findings and priorities. Queued AI jobs wait until the newer worker returns. Disconnect the services too if the newer app will not return, so no unused keys stay stored |
| `028-reports` | Additive. The earlier app ignores campaigns, spend, rates and prepared files. Delete the objects under `exports/` in the file store, because nothing else will |
| `029-platform-billing` | Additive for the database, but clients keep paying in Stripe while the earlier app shows them no plan. Pause collection in Stripe before going back |
| `030-developer-access` | Additive. Client programs get 404 until the newer app returns. Updates wait in the queue |
| `031-care-and-closure` | Do not go back while a business is closing, because the earlier app shows no way to stop it. Stop the worker first. The database still refuses new connections for a closing business. A removed customer stays removed |
| `032-operations` | Additive. The earlier app shows no backup state |
| `033-broadcasts` | Press **Stop for good** on every unfinished broadcast and stop the worker first, because the earlier worker does not know these messages. Additive after that. The earlier app shows no broadcasts |
| `034-sign-up-links` | Additive. The earlier app needs a mail account and does not read owner links |
| `035-owner-trail` | Additive. The earlier app ignores the new columns and lets a supervisor answer in a colleague's chat again |
| `036-customer-typing` | Additive. The earlier app refuses the reports about typing, which loses nothing |
| `038-sessions-end-with-access` | Additive. Its trigger keeps ending the sessions of people who lose access, also under the earlier app |
| `039-password-link-notices` | Additive. The earlier app tells no owner about a password link, so use `operator.mjs` and the console for one only when you have to |
| `040-every-message-arrives` | Additive. The earlier app ignores the new columns. It sends several files as one message again, so on WhatsApp only the first one arrives. After the newer app returns, each chat is read from the start once more, which adds what was missed and repeats nothing |
| `045-permissions-and-second-admin` | Additive, but the earlier app knows neither admins nor rights per person. Before going back, change every admin to manager under **Team access**. Under the earlier app every manager and finance viewer can confirm payments and download files again. People invited there have no rights when the newer app returns, so give them theirs again |
| `048-customer-fields` | Restore the dump, or fix forward. It moves each customer's profession into a field of the business and drops the old column, so the earlier app cannot open a customer. It also rewrites the people chosen in saved broadcasts |
| `051-labels` | Restore the dump, or fix forward. It moves the labels typed on each customer into labels of the business and drops the old column, so the earlier app cannot open a customer. Labels that differed only in capitals or spaces become one. It also rewrites the people chosen in saved broadcasts. An approved one that would now reach more people waits for an owner again |
| `053-sales-stages` | Additive. The earlier app shows the usual stage names and writes only the kind of a stage. A trigger then picks the stage of the business, so nothing has to be put right after going forward again |
| `054-qualified-deals` | Additive. Its triggers keep noting when a deal qualifies, also under the earlier app. That app divides paid deals by all deals and counts the ones left out, so conversion looks lower there |
| `056-conversation-transfers` | Additive. The earlier app moves chats without writing them down and asks for no reason. After going forward again, time counts for whoever had a chat last in the log, until it moves once more |
| `058-product-attributes` | Additive. The earlier app shows neither what an item is like nor which one suits, and sends no approved links. What was filled in stays. A website that sends these details keeps being answered, but they are not stored until the newer app returns and the website sends its catalogue again |
| `060-deal-source-and-pace` | Additive. The earlier app ignores where a deal came from and for how long it stood. It notes neither the stage nor the product of a deal lost meanwhile, so the newer app counts those losses under neither |
| `061-tasks-for-anyone` | Do not go back while follow-ups exist that are about a chat or a customer, or that nobody has, because the earlier app shows neither kind and never reminds anyone of them. Give each one an owner and finish the ones without a deal first. The rest is additive |
| `065-one-person-one-profile` | Undo every merge first, or stop the worker and turn off the removal of quiet customers in every business. A merged profile holds no chats, so the earlier worker takes it for a quiet customer and erases the whole person. The earlier app shows no suggestions, cannot undo a merge and lists none of the merged profiles. Additive otherwise |
| `070-payment-claims` | Additive. The earlier app does not show what customers say they paid, and its reminders to buy go on meanwhile. Settle every open one under **Payments to review** first |
| `071-order-owner` | Additive. The earlier app counts a sale for whoever owns the deal now |
| `072-customer-cases`, `073-erased-cases` | Open late deliveries moved from **Payments to review** to cases, and the earlier app shows neither them nor any other case. Close every case first, and look at paid orders that are not handed over by hand |
| `075-reminder-rules` | Stop the worker first. Then set every row of `outreach` that is still scheduled with workflow `rule` or `agreed` to stopped with the reason `turnedOff`, because the earlier worker does not know either kind. Turn the reminders on again after the newer app returns. Additive otherwise |
| `076-undelivered-promises` | Additive. The earlier worker leaves its jobs alone, and the newer one takes them up when it returns |
| `077-erased-cases` | Changes no table. It ended the cases of erased customers, which nothing can or should open again |
| `080-attendance` | Additive. The earlier app records no shifts and gives new chats to everyone who is available. Ask people to end their shift first: one that stays open is marked as forgotten when the newer app returns, and needs a correction |
| `085-reply-times` | Additive. Stop the worker first, then delete the rows of kind `reply-due` and `reply-overdue` from `notifications`, because the earlier app has no words for them. It lists late chats on Today only and gives none of them to somebody else. A chat that already moved for that reason shows its move there without words, and saving the working hours switches that choice off |
| `090-sales-targets`, `092-commission`, `093-larger-targets` | Additive. The earlier app shows neither targets nor commission. What was set and closed stays |
| `091-order-owner-changes` | Additive. Decide every open request first, because the earlier app does not show them. Its trigger keeps the owner of a paid sale fixed there too. Delete the rows of kind `owner-asked` and `owner-decided` from `notifications`, because the earlier app has no words for them |
| `094-export-formats`, `095-more-files-and-searches-go` | Additive. The earlier app offers Excel files and pages to print as CSV. Discard the prepared files, then delete the rows of `exports` whose `kind` is not `sales`, `customers`, `staff` or `business`, because the page of downloads has no words for them there |
| `096-daily-totals`, `097-missed-days` | Additive. The earlier app saves no totals and offers none of the three new files. The newer app fills in the missing days when it returns, at most a month back |
| `100-phone-notices` | Additive. Stop the worker first, then empty `push_devices` and delete the rows of kind `message` and `task` from `notifications`. The earlier app has no words for those two kinds, and its worker cannot tell a phone. Afterwards each person turns notifications on again |
| `105-urgent-chats` | Nothing to do. It adds one index that the earlier app does not use |
| `108-sharing-out-chats` | Additive. The earlier app gives chats to whoever has the fewest waiting, ignores limits and subjects, and leaves a waiting chat with somebody who is away. A chat that already moved for that reason shows its move there without words |
| `110-channel-proof`, `111-meta-events`, `112-channel-news` | Additive. The earlier app shows no live checks and asks nothing about a number on a phone. It passes no message from Meta on, so Pages connected through this app get no new messages under it. Before going back, point the Page and Instagram webhooks of the Meta app at the message server's `/bot` and `/webhooks/instagram`. If TikTok was ever connected, remove that channel first |
| `114-service-pages-and-meta-access` | Additive. The earlier app has no public pages and answers 404 to Meta's requests and to the unsubscribe links in emails already sent. Who unsubscribed stays unsubscribed. Take the addresses out of the Meta app if the newer app will not return |
| `115-comments` | Additive. The earlier app shows no comments, sends no answers to them and drops what Meta reports about them, so comments from that time are missing later. Answer them on Meta's own pages meanwhile. Answers that were waiting go out when the newer app returns, so stop the topics first |
| `116-comment-answers` | Changes one function. The earlier app works with it as before |
| `120-email` | Additive. The earlier app shows an email with its quoted history and without subject or copies. Its replies go to the customer alone, in the message server's own layout. An email that came back shows there as not sent, and sending it again would only bring it back again |
| `122-attribution` | Additive, and it replaces `touch_kind`. The earlier app shows neither evidence nor sources chosen by hand, credits the last paid click in 30 days whatever the owner set, and stores no ad set or ad. What is stored stays |
| `123-forget-renewal-visits` | Replaces one trigger function. The earlier app runs unchanged |
| `130-agent-profile` | Additive. Choose **Suggest replies** or **Turn the agent off** under **Settings → Agent profile** first. The earlier app ignores profiles, topics and versions, writes suggestions without a greeting and uses the kind of Arabic last chosen under **AI help** |
| `131-topic-meaning` | Replaces one trigger. The earlier app keeps working, and a topic given another name loses its test and approval there too |
| `134-knowledge-versions`, `135-approved-links`, `137-what-a-reply-used` | Additive. The earlier app shows neither sources, dates and versions nor approved links, and uses an approved answer before its first day or after a newer version was planned. Remove planned answers under **Settings → AI help** first. Versions keep being numbered |
| `136-image-library` | Additive. The earlier app does not show the library. Pictures already sent stay in their chats |
| `138-topics-outside-sales` | Additive. The earlier app starts sales reminders again in chats that were handed over for something other than buying. Pause **Settings → Automatic follow-ups** if that matters |
| `139-message-charges`, `140-message-spending`, `141-message-invoices` | Additive. Their triggers keep counting under the earlier app, and prices, limits and invoices stay stored. The earlier app shows none of them, holds no follow-up back at the limit and ignores the switch for paid follow-ups. Pause broadcasts and automatic follow-ups first in a business that relies on either |
| `142-conversions` | Additive, and it lets consent hold a third purpose. Switch off **Settings → Sales reported to Meta** first, or choose there that the website reports its own sales, because the earlier app reports nothing. It leaves the new jobs waiting, and shows no answer about advertising platforms. After going forward again, sales that became too old are listed as not sent |
| `145-agent-answers` | Additive. Choose **Suggest replies** or **Turn the agent off** under **Settings → Agent profile** first, then hand the chats over that the agent still has. The earlier app knows no handover notes and no job `agent.reply`, so stop the worker and delete the jobs whose kind starts with `agent.`, the notifications of kind `handover` and the rows of `ai_drafts` without `asked_by` |
| `146-erased-chats-wait-for-nobody` | Changes two functions only. The earlier app works with both |
| `148-agent-notes` | Hand the chats over that the agent still has first, as for `145`. The earlier app cannot open **Payments to review** while a claim without `claimed_by` waits, so settle those that the agent opened. The notes stay and are read again after going forward |
| `149-fresh-statistics` | Nothing to undo. It only makes PostgreSQL refresh its statistics sooner, and the earlier app works with that |
| `150-quality-guide-and-sample`, `151-checked-replies-arrive` | Under **Settings → Quality guide** set both shares of replies for a person to 0 first, and settle what waits under **Replies to review**. The earlier app does not know drawn replies, errors about a link or a rule, or an answer of the writer: it shows them without a name or not at all. The guide, the shares and the decisions stay and are read again after going forward |
| `153-ad-costs` | `ad_spend` gets a new key and can hold ad sets and ads. The earlier app can read costs, but its import of a cost file fails, and it adds the costs of an account to those of a file for the same day. Before going back, stop reading each account under **Settings → Ad accounts** and remove it with its costs, and import no files until the newer app is back |
| `156-agent-tests` | Choose **Suggest replies** or **Turn the agent off** under **Settings → Agent profile** first, and stop a test that is running. The earlier app knows no job `agent.test`, so stop the worker and delete those jobs. It also cannot approve topics by a test. The conversations, runs and results stay and are read again after going forward |
| `158-suspension`, `162-suspension-covers-the-rest` | Restore every suspended business first. The earlier app knows no suspension: it would show the business to its staff and fail with an error when it sends. The table can stay |
| `159-business-limits` | Additive. The earlier app enforces the seats and channels of a plan, but not the limits an operator set, and it knows no limit for numbers. A first admin who has not joined yet cannot use the link, so make a new one after going forward again |
| `160-plans-by-hand` | Additive for the database, which keeps deciding what each plan allows. The earlier app shows an agreed plan as one paid by card, with buttons that Stripe refuses, and sends no reminders. Tell the owners concerned before going back |
| `161-agreements-to-the-letter` | Not additive. The earlier app cannot open **Businesses and limits**, because the list takes a search now. Everything else works, but an owner no longer sees refunds that were recorded by hand |
| `163-platform-look` | Additive. The earlier app shows its own built-in name again, on every page and in mail. The name, logo and colour stay stored |
| `164-record-views` | Additive. The earlier app notes nobody who looks at a record, so those days are missing from the list. It also deletes no old lines, which end on the first day after the newer app returns |
| `168-who-hears-about-trouble` | Additive. The earlier app writes to all owners again and does not know the alerts about late follow-ups and late messages. It would send a letter for them without an explanation, so switch off **Alert when follow-ups pile up** under **Settings → Alerts** first |
| `169-service-alerts` | Additive. The earlier app keeps to the chosen operator, but its console cannot show or change who that is. Set it to **Everyone who runs the service** first |
| `170-hand-payments-and-erasure` | Additive. Erasing a customer that had given up starts again by itself after the upgrade. The earlier app no longer points out that a payment made another way has the same reference. A refund that it records has no `reference_key`, so the same one can be entered twice. Refunds that were stored twice before keep their amounts, because nobody can tell which is right. Look through them: `select ref,refund_id,amount from refunds where refund_id like 'manual:%' and refund_id not like 'manual:[erased]%' and reference_key is null` |
| `170-linked-ai-accounts` | Additive. The earlier app ignores linked accounts, their cached models, usage, the per-feature settings and the fallback switch, and its own AI help works as before because the trigger keeps the legacy `ai_settings` flags in step. Disconnect any linked account first so no unused credential stays stored. Features routed to OpenCode pause without notice until the newer app returns |
| `171-erased-reasons` | No table changes. For customers who were erased, it also takes out why money went back, a payment was refused or a difference was closed, and those words cannot come back |
| `173-who-lost-the-deal` | Additive. The earlier app works out again who lost a deal, so its report changes when a chat gets a new owner. Deals that are lost while it runs keep no owner and stand under **Nobody credited** after going forward again |
| `176-stronger-test-conversations` | No table changes. Automatic answers are switched off in every business and every topic has to pass the test and be approved again. Going back does not bring the earlier approvals back |
| `177-who-approved-the-website` | Additive. The earlier app saves a website without saying who confirmed it, so the approver of its items stays the person before |
| `178-who-made-the-key` | No table changes. The earlier app does not say which key wrote an item, so versions written while it runs have no approver |
| `179-a-task-for-every-miss` | No going back to an earlier app while messages are being planned: it can mark a message as left as a task without making one, which the database now refuses, so that job fails until the newer app returns |
| `180-linked-accounts-watched` | Additive. The earlier app writes suggestions without saying which model wrote them, and those count as examples of the agent. Its pause for all AI leaves linked accounts running, so pause those by themselves first |
| `181-returned-copies-announced` | Additive. The earlier app works as before |
| `182-lessons` | Additive. The earlier app has no lessons, and what people finished stays stored. Whoever joins while it runs gets the welcome after going forward again |
| `183-catalogue-changes` | Additive. The earlier app does not take the website’s notice that its price list changed, and it sends an offer without asking the website for the price again. Look over unsent offers before anybody sends one |
| `184-platform-management` | Additive. The earlier app runs on this schema and ignores the new tables. Assistants lose their access and waiting operations stay as they are until the newer app returns. Operators are no longer made to use an authenticator |
| `185-microsoft-mail` | Additive. The earlier app does not read or send Microsoft 365 mailboxes: letters stay at Microsoft, and replies written on such a chat are stored and not delivered. Disconnect those mailboxes first, or answer from Outlook meanwhile |
| `186-whatsapp-calls` | Additive. The earlier app does not answer calls and cannot pass deliveries on: switch calls off on every number before going back, or Meta keeps delivering to an address that refuses |
| `187-live-conversation-notify` | No table changes. The notice about a chat that changed hands says more, and the earlier app ignores the extra part |
| `188-ai-providers` | Adds tables and takes away the rule of one linked account for each provider. The earlier app ignores the accounts of the service, so a business that they served is without AI help unless it has a service of its own. It cannot link an OpenCode account until the newer app returns. It sends features that use Claude Code, Codex, Cline or Kilo Code to OpenCode, so switch those to another source and disconnect these accounts first |

Going back one release and forward again was rehearsed on the private copy, with made-up data. It has not been done with real clients on it.
