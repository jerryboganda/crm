# Running the service

For the person who runs the server. Settings are explained in [PRODUCTION.md](PRODUCTION.md).

## What runs

`deploy/compose.yml` describes one installation. Every container has a fixed ceiling and gives way to its neighbours when the processor is busy.

| Container | Work | Memory limit |
| --- | --- | --- |
| `app` | Screens, API and incoming webhooks | 768 MB |
| `worker` | Everything that happens later: replies, reminders, comparisons, mail | 512 MB |
| `db` | PostgreSQL for this product | 1 GB |
| `files` | Private file store | 512 MB |
| `keeper` | Nightly backup, weekly test restore, watching, email to the operator | 384 MB |
| `ai-cli` | The official Claude Code, Codex, Cline and Kilo CLIs for CLI-linked AI accounts, one home folder per account. No app secrets, no database | 1 GB |
| `chat`, `chat-jobs`, `chat-db`, `chat-redis` | Chatwoot Community, the only sender of messages | 2.7 GB together |
| `prepare`, `chat-prepare` | Create logins, bucket and tables, then end | |

Only `app` and `chat` join the network of the reverse proxy. No container opens a port to the internet, and the databases and file stores have no route out. `ai-cli` reaches only the internal data network and the outbound network, holds the four CLIs and `/homes` on its own volume, and is called by `app` and `worker` with the shared secret `CRM_AI_CLI_TOKEN` from `env/compose.env`. Without that secret set, the console and Settings → AI hide CLI sign-in and API keys still work. See [AI providers](AI_PROVIDERS.md).

[What to have ready before the first paying client](RELEASE.md) · [What it costs](COSTS.md) · [What is stored](DATA.md)

## First installation

1. Copy the `deploy` folder to the server.
2. Create the settings. The last word is the Docker network of the reverse proxy. The script writes random secrets into `env`, shows none of them and never replaces existing ones.

   ```bash
   ./make-env.sh production https://crm.example.com https://chat.example.com operator@example.com proxy_network
   ```

3. Copy `CRM_CREDENTIAL_KEYS`, `CRM_BACKUP_PASSWORD` and `CRM_BACKUP_SALT` into a password manager. A backup is useless without them.
4. Fill in the place for backups in `env/keeper.env`. The mail account in `env/app.env` is optional. [Without mail](#without-a-mail-account) people join by link.
5. Build and start one commit. The build is held to four processor cores and 5 GB of memory where systemd runs the containers. The first one downloads everything and takes the longest. Later ones reuse the packages and the compiler's cache: a change of one screen was built in two and a half minutes on 2026-12-30.

   ```bash
   ./up.sh production <commit>
   ```

6. Point the proxy at `crm-app:3000` for the app and `crm-chat:3000` for the message server. Turn off response buffering for `/api/live`.
7. Open `/api/health` and `/api/health/work`. Both must answer 200. The first also names the commit that is running, as `revision`. The second one reports `backup` until the first backup outside the server succeeds.
8. Make a link for yourself, open it, create your account. Then make it an operator. Set up an authenticator when the pop-up offers it: this account reaches every client. Keep the recovery codes in a password manager.

   ```bash
   ./do.sh production exec keeper node scripts/operator.mjs invite operator@example.com
   ./do.sh production exec keeper node scripts/operator.mjs add operator@example.com
   ```

`./do.sh production` takes any `docker compose` command, such as `ps`, `logs worker` or `restart app`.

`./up.sh staging <commit>` starts a private rehearsal instead. It has its own volumes, certificate and mailbox, and one port on the server's own loopback. `deployed.spec.ts` checks it end to end, and stops parts of it to see that nothing is lost. The first lines of that file name its settings.

## Message delay

The service console shows under **Message delay** how long customers' messages take from this server to an open screen. The goal is 2 seconds for 95 in 100. A message that shows late because a screen lost its live stream counts too. One that a screen could not show at all does not: the page was hidden, or the computer was offline or asleep. The time outside this service is a separate row: it runs from the message server to here. If the inside row grows, look at the processor and the database. If the outside row grows, look at `chat-jobs`. A rising number of messages found late means that notices from the message server do not reach the app, so check the address of its webhook and the proxy.

## Without a mail account

Leave `CRM_SMTP_URL` and `CRM_MAIL_FROM` empty. Registration then stays closed, and every account starts from a link that someone passes on by hand:

| Who needs in | Who makes the link | Works for |
| --- | --- | --- |
| A new business owner | You, under **New business owners** in the service console | 14 days, one business |
| Staff | The owner, under **Settings → Team access** | 48 hours, one business |
| Staff who forgot a password | Their owner, with **New password link** | 24 hours, once |
| An owner who forgot a password | You, under **Forgotten passwords** | 24 hours, once |
| Someone who lost an authenticator | Their owner at once, or you after a 24-hour wait | |

You can make a password link only for someone who owns a business, for another operator, and for the staff of a business you own yourself. Every such link is written to the activity log of each business the person works in, and the owners of those businesses get a notice on Today with the reason you gave. An account in no business gets no link: the person joins or registers with another email address. Someone who works in two businesses and owns neither has one more step: one business removes them, the other owner makes the link, and the first invites them back. Their past work stays under their name.

If you are locked out yourself, `operator.mjs password <email>` in the keeper makes a password link. The same rule and the same notices apply.

A link works only for the address typed when it was made, and nobody checks that address. Send it to the right person. What you lose without mail: the morning email, warnings to people who have no phone with notifications on, every warning about the plan and about updates that stopped, and the keeper's letters to you. Today shows the last two to owners all the same. The keeper still rings your phone, shows its warnings in the service console and writes them to `./do.sh production logs keeper`. A phone cannot ring while the database is down, so let an outside monitor watch `/api/health/work`.

## Notifications on phones

The app rings a staff member's phone for a new message, a chat handed over, a due follow-up and trouble. It needs `CRM_VAPID_PUBLIC_KEY` and `CRM_VAPID_PRIVATE_KEY`. `make-env.sh` writes them for a new installation. For an older one, make a pair once:

```bash
./do.sh production exec -T keeper node scripts/phone-keys.mjs >> env/app.env
./do.sh production up -d app worker
```

- Each person turns their own device on, under **Settings → This device**. An iPhone needs the app on its Home Screen first, with iOS 16.4 or newer.
- Turn on your own phone in the service console, under **Notifications**. It rings for trouble in any business, and you need no business of your own for it.
- The worker calls the push service of the browser's maker, such as Google, Apple or Mozilla, so it must be allowed out to them over HTTPS. What it sends is encrypted for that one device.
- By default a notification names the business and what happened. An owner can allow the customer's name and first words under **Business details**.
- A new pair turns every phone off, and people have to turn theirs on again. So does a restore of the whole server.
- To check it, turn a device on, close the app and hand a chat to that person.

## Upgrading and going back

Take a backup first, then start the new commit:

```bash
./do.sh production exec keeper node scripts/keeper.mjs backup
./up.sh production <new commit>
```

The server keeps its own copy of the `deploy` folder, and `up.sh` does not replace it. When the new commit changed `compose.yml`, `up.sh`, `do.sh` or `pitr.sh`, copy those files from that commit first.

Migrations run before the new app starts, all in one transaction. The app pauses for that time. If one fails, the database is as it was. [POSTGRES.md](POSTGRES.md#how-long-an-upgrade-takes) has measured times. If the new version misbehaves, read the row of each new migration in [the rollback table](PRODUCTION.md#rollback). Where the row says additive, start the earlier commit with `up.sh`. Where it says restore, follow **The whole server** below with the dump you just took, then start the earlier commit.

## Deploying by itself

GitHub can bring each push to `main` to this server, once the checks in `.github/workflows/deploy.yml` pass. They are a choice out of the full run, which goes on beside them and stops nothing: one business kept apart from another, permissions, money, messages, sign-in, the production build, and an upgrade that keeps every row. A push that changes only documents deploys nothing.

Switch it on once:

1. Connect to the server as the account that runs `up.sh`, and go to the folder of the installation.
2. Copy the two scripts from `main` and run the second. It makes a key that can start `from-github.sh` and nothing else, and shows what to paste on GitHub.

   ```bash
   for file in from-github.sh allow-github.sh; do
     curl -fsSLO "https://raw.githubusercontent.com/jerryboganda/crm/main/deploy/$file"
   done
   sh allow-github.sh
   ```

3. On GitHub, under **Settings → Secrets and variables → Actions**, add the secrets `CRM_DEPLOY_HOST`, `CRM_DEPLOY_USER`, `CRM_DEPLOY_HOST_KEY` and `CRM_DEPLOY_KEY`. Add `CRM_DEPLOY_PORT` only if SSH does not use port 22.
4. Under **Actions → Deploy → Run workflow**, leave **check** chosen and run it. It changes nothing. It names the version that runs, the newest one on `main`, the database migrations between them, and any file of the server that has to be copied first.
5. On the **Variables** tab beside the secrets, add `CRM_DEPLOY` with the value `on`. From now on a push to `main` that passes changes the live service. Any other value, or none, switches this off.

What to know:

- The app pauses while it changes over, as with `up.sh` by hand, and nobody is asked first.
- **When a version changes `compose.yml`, `up.sh`, `do.sh`, `pitr.sh` or `from-github.sh`, the deployment stops, names them and changes nothing.** Those files decide what may run on the server, so a push never replaces them. Copy them, add any setting the version asks for, then press **Re-run failed jobs** on GitHub:

   ```bash
   for file in compose.yml up.sh do.sh pitr.sh from-github.sh; do
     cp -p "$file" "$file.before"
     curl -fsSL "https://raw.githubusercontent.com/jerryboganda/crm/<commit>/deploy/$file" -o "$file"
   done
   ```

- It never goes back to an earlier version and takes only commits that are on `main`. Going back is done by hand, as under [Upgrading and going back](#upgrading-and-going-back). Switch `CRM_DEPLOY` off first, or the next push brings the newer version again.
- When a version does not come up, it stays as it is and the run on GitHub turns red. The log on GitHub is public and says little. The whole story is in `from-github.log` on the server.
- After a success it removes old images of this product, and keeps the running version, the one before and one more.
- To take GitHub's access away, delete the line that ends in `github-deploys-crm` from `~/.ssh/authorized_keys`. To replace the key, run `allow-github.sh` again.

## Clients who stop paying, or must stop

Reminders and the seven days after the end run by themselves. Automatic work then stops, and the team can go on replying. To stop everything, open **Service console → Businesses and limits**, press **Suspend** and write a reason that every member of staff may read. **Restore** opens the business again. Automatic follow-ups go on by their usual rules, and replies that waited are marked as not sent, so staff can send again what still fits. A broadcast whose time passed goes back to the owner for approval. Tell customers of the business yourselves if they need an answer in the meantime, because nothing tells them.

## Backups

**This installation keeps no nightly backups** (decision DEC-017, 30 December 2026). The deployment sets `CRM_BACKUPS=off`: nothing is copied by the keeper, nothing can be restored from it, and the keeper only watches the service. `CRM_BACKUPS=on` in `env/compose.env` brings back what this section describes. With backups off, `docker compose exec keeper node scripts/keeper.mjs erase --every-copy` removes the copies made before.

The keeper works every night at `CRM_BACKUP_HOUR`, in UTC. It writes both databases and both file stores to `CRM_BACKUP_REMOTE`, encrypted before they leave, and reads each dump back to compare it.

Each backup carries a list of what it holds: the messages, conversations, customers, orders, payments and refunds, counted at the very moment that the dump shows, and the size of each dump. Once a week the keeper puts both dumps into spare databases and counts again. One number that differs makes the test fail, and the service console names the difference. `replace` makes the same comparison before it touches a live database. A backup from before these lists has none, so it cannot be compared. Copies older than `CRM_BACKUP_DAYS` go, and the newest always stays.

`CRM_BACKUP_REMOTE` is an [rclone](https://rclone.org/overview/) path. Its account settings are `RCLONE_CONFIG_…` variables in `env/keeper.env`. Copies outside the server are off until you set it: a new installation has `/backups`, a folder on the same server. The keeper then says so every day, and the backup does not count as good. Encryption is always on.

Every six hours the keeper looks for the newest copy where it was put and compares names and sizes with the list. The service console shows when a copy last arrived outside, when it was last found whole and when a test restore last succeeded.

## Who hears about trouble

Choose one person in the service console under **Who takes the alerts**. Until then everyone who runs the service hears. That person needs an email account on this server or a phone with [notifications on](#notifications-on-phones), and hears about every business and the server itself. `CRM_OPERATOR_EMAIL` is used only while the database does not answer.

Each business has its own person, whom its owner chooses under **Settings → Alerts**. Without a choice, or once that person leaves, the owners hear. The alerts of a business are: a channel without a connection, a website or an address for updates that stopped, replies that do not send, an AI service that fails, follow-ups that pile up, messages that arrive only because the app looks for them, and background work that is late.

An alert is told once when it starts and once when it ends. One that comes back within a day is told again only if it lasts an hour. Trouble with the service itself is also repeated once a day while it lasts. Failed replies, a failing AI service and late messages end when one goes well again, or after a day without another failure. When a letter cannot leave, only that letter is tried again. One fault in more than three businesses makes one message to you that names them all. [RUNBOOK_DISCONNECTED_INBOX.md](RUNBOOK_DISCONNECTED_INBOX.md) has the steps for a lost channel, and a rehearsal.

## What the keeper tells you

It looks every five minutes and writes when two looks in a row find the same problem, once a day while it lasts, and when it ends.

| Message | First thing to do |
| --- | --- |
| The app does not answer | `./do.sh production ps`, then the log of `app`. A failed start names the settings to fix |
| The worker stopped | The log of `worker`. Nothing is lost, because waiting work stays in the database |
| Work has waited more than 15 minutes | Service console, stopped and waiting jobs. One client's trouble can be held there |
| The last backup failed, or is older than 26 hours | The log of `keeper`. It tries again every hour |
| The newest copy is not whole where it was put | The storage account: is it full, was it emptied, did its key change? Then `keeper.mjs backup` |
| The weekly test restore failed, or other numbers came back | The log of `keeper`, or the line in the service console. Take a new backup and run the test again before trusting the old one |
| The message server does not answer | The logs of `chat` and `chat-jobs`. Replies wait and go out later |
| The disk is almost full | Remove old images first: `docker image ls conversation-sales` |
| The public address does not open | The proxy, the certificate and DNS, in that order |

The same list stands in the service console with who was told. Businesses do not hear about the server.

## Going back to a chosen minute

Both databases write their change log to their own volume at least every minute, and `pitr` and `chat-pitr` keep a base copy from each of the last three days. So a mistake or a bad release can be undone to any minute of those days. **This lives on the same server.** If the server is lost, only the nightly backup in an outside place brings anything back, and this installation keeps none (DEC-017). Uploaded files are not covered: they come back from the nightly backup.

Look first, beside the live database (the time is in UTC):

```sh
./do.sh production exec -u postgres pitr sh /pitr.sh list
./do.sh production exec -u postgres pitr sh /pitr.sh restore '2026-01-31 14:05:00' /wal/look
./do.sh production exec -u postgres pitr pg_ctl -D /wal/look -o '-p 5433 -k /tmp' start
./do.sh production exec -u postgres pitr psql -h /tmp -p 5433 -U crm_owner crm
./do.sh production exec -u postgres pitr sh -c 'pg_ctl -D /wal/look stop && rm -rf /wal/look'
```

To put the whole database back, stop everything that writes, replace, and start again. The files that were live are moved aside, not deleted.

```sh
./do.sh production stop app worker chat chat-jobs keeper pitr db
./do.sh production run --rm --no-deps --volume conversation-sales_db:/var/lib/postgresql pitr replace '2026-01-31 14:05:00' /var/lib/postgresql/18/docker
./do.sh production up -d --wait db
./do.sh production run --rm keeper node scripts/restore.mjs server
./do.sh production up -d --wait
```

The message server's database is restored the same way with `chat-pitr`, the volume `conversation-sales_chat-db:/var/lib/postgresql/data` and the folder `/var/lib/postgresql/data`.

## Getting back what was lost

### One business

The keeper opens a backup beside the live database. Then look, and bring the records back. Other businesses are not touched, and what the business did after the backup stays.

```bash
./do.sh production exec keeper node scripts/keeper.mjs list
./do.sh production exec keeper node scripts/keeper.mjs open latest
./do.sh production exec keeper node scripts/restore.mjs look <business>
./do.sh production exec keeper node scripts/restore.mjs bring <business>
./do.sh production exec keeper node scripts/keeper.mjs close
```

`look` changes nothing. It lists each table where the backup and the business differ, and what `bring` would do. Records that both have but that differ stay as they are, unless `--replace=<table>` names the table. Files missing from the store are named, so they can be copied from the backup.

If messages had gone missing, the worker then reads the message server again from the moment of the backup. That brings back what customers and staff wrote in between, if the message server still has it.

### The whole server

On a new server, copy the saved `env` folder or its keys into place and run `up.sh` first, so the databases and logins exist.

1. Stop everything that writes, then put back both databases and both file stores.

   ```bash
   ./do.sh production stop app worker chat chat-jobs keeper
   ./do.sh production run --rm --user root --volume conversation-sales_chat-files:/chat-files keeper node scripts/keeper.mjs replace latest --everything
   ./do.sh production run --rm keeper node scripts/restore.mjs server
   ```

   `replace` brings both databases back beside the live ones first. If either copy is damaged, it stops there and replaces nothing.

   The last command signs everyone out, turns off notifications on every phone, repeats every erasure made since the backup, stops messages that were planned, looks up replies that were on their way out, and holds automatic follow-ups for every business.
2. Start again with `./up.sh production <commit>`. Use the commit that made the backup, or a newer one.
3. Check a few businesses, then release the follow-ups in the service console.
4. Ask connected shops to send again what they sent since the backup. Repeats change nothing.

## Keys

- **A client's key leaked.** The owner replaces it under **Settings → Connections** or **Developer access**. Stopping the old key takes effect at once.
- **The server's encryption key leaked.** Add a new highest version to `CRM_CREDENTIAL_KEYS`, keep the old one, restart, and have each client replace what was stored under the old one.
- **The key that signs notifications leaked.** Make a new pair as under [Notifications on phones](#notifications-on-phones). It shows nobody what was sent.
- **The message server's platform token leaked.** Replace it in Chatwoot's console, then in `env/app.env`.
- **`AUTH_SECRET` leaked.** Turn off your own authenticator first, because the stored ones cannot be read with a new secret. Then replace the value in `env/app.env` and restart. Everyone signs in again, and people with an authenticator need a reset. Unsubscribe links in emails already sent stop working too, because the same secret signs them.
- **The secret of the Meta app leaked.** Reset it in Meta's app settings and replace `CRM_META_APP_SECRET` and the message server's `WHATSAPP_APP_SECRET` and `FB_APP_SECRET` together, or no message from Meta is accepted. The verify token under **Public pages** changes with it. Meta asks for it only when you save the webhook address again.

## Requests from Meta

**Service console → Public pages** lists the last 20. Nothing there needs an answer from you.

| Shown | Meaning |
| --- | --- |
| **removed** | That many connections ended because of the request |
| **still being removed** | The message server has not let go of them yet. This normally takes minutes. If it stays, look at the stopped jobs in the console |
| **nothing stored under this person** | No connected account is known under that person's number at Meta. Every connected key is then checked, and one that was removed at Meta is disconnected. The status page says so too |

A person who writes to you with a code can read its state at `/data-deletion`. Whoever wrote to a business as a customer has to ask that business, which removes them under **Settings → Your data**.

## Microsoft 365 mailboxes

A business connects its own or a shared mailbox under **Settings, Channels, Connect Microsoft 365**. Its Microsoft administrator first registers an app in Entra ID:

1. New registration, web platform, with the redirect address that the form shows (`https://<this service>/api/microsoft/callback`).
2. Delegated Graph permissions `Mail.ReadWrite`, `Mail.Send`, `Mail.ReadWrite.Shared`, `Mail.Send.Shared`, `User.Read` and `offline_access`, with admin consent if the directory requires it.
3. A client secret. Note when it expires: the line then asks for a new one.

For a shared mailbox the person who signs in needs **Full Access** and **Send As** on it. The worker reads new mail about every minute and sends replies through Graph; only mail that arrives after connecting is read. When Microsoft refuses the key, or the rights go, the line shows that it needs a person, and nothing is read or sent until somebody signs in again. The server must reach `login.microsoftonline.com` and `graph.microsoft.com` over HTTPS.

## WhatsApp calls

Staff answer and place WhatsApp calls in the browser. An owner switches it on for one number under **Settings, Channels, Calls**. Before that:

1. The number is on the WhatsApp Cloud API and does not stay in the WhatsApp Business app. Meta asks for a daily messaging limit of at least 2,000.
2. The Meta app is subscribed to the `calls` webhook field, and its secret is stored with the channel or in `CRM_META_APP_SECRET`.
3. The service is reachable over HTTPS at its public address, because Meta delivers there.

While calls are on, Meta delivers the number's events to this service first. Calls end here. Everything else is passed to the message server unchanged, and a delivery that the message server does not accept is sent again by Meta. Switching calls off, or removing the channel, points Meta back at the message server.

Sound goes directly between the browser and Meta and is encrypted. Nothing is recorded. Meta does not let numbers of the United States, Canada, Egypt, Vietnam and Nigeria start calls, so no call button is offered for those lines. A browser must be allowed to use the microphone. A phone does not ring while the app is closed.

## Ad accounts

Each client connects its own ad account under **Settings → Ad accounts**. Nothing has to be set on the server. Before the first client relies on it, try it with a real account:

1. Connect the account with a token that has only `ads_read`. Compare one finished day of **Overview → Campaigns** with Ads Manager, for the same account and currency: by campaign, by ad set and by ad.
2. Do the same with an account in another time zone. Add up the hours in Ads Manager that belong to the day of the business.
3. Look for an ad that was deleted or archived in that period. Its cost has to be there.
4. Look at the same day a week later. A correction by Meta has to arrive by itself.

A refused token or a missing permission opens a case under **Sales → To review**, and the account is then tried once a day. The costs that were read stay, and the days that are missing are listed in the report.

## Sales reported to Meta

Each client connects its own dataset under **Settings → Sales reported to Meta**. Nothing has to be set on the server. Before the first client relies on it, try it with a real dataset:

1. Copy a code from **Test events** in Events Manager, save it with the dataset ID and the token, and press **Send a test event**. `TestEvent` has to appear there within a minute.
2. Write to the number from a real advert, confirm a small payment in the chat, and compare the event in Events Manager with **Event details**: one `Purchase`, the same event ID, the right amount.
3. If the app reports website sales, pay once on the website with the Pixel open. Events Manager has to show the server's and the browser's event as deduplicated.
4. Clear the code. Events sent with it still count at Meta.

An event stands as **Not certain** when Meta gave no answer. Only the client can settle it, by looking for the event ID in Events Manager. A refused token opens a case under **Sales → To review**, and a new token sends what was refused if it is still recent enough.
