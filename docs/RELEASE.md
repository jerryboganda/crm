# Before the first paying client

What checks S2.10 and 5.10 ask for, what there is, and who has to act. An open line stays open here until someone other than the builder has seen the proof.

## The list

| Needed | State | Who acts |
| --- | --- | --- |
| Licence evidence | Ready to review: [notices](../THIRD_PARTY_NOTICES.md), checked against what is installed, [licence texts](../THIRD_PARTY_LICENCES.txt), [decisions](REUSE.md), [software list](sbom.cdx.json), [Chatwoot licence](CHATWOOT-LICENSE.txt). Open: the choice for Redis, and the system packages inside the images | Reviewer and owner |
| Transfer of rights | [A form](RIGHTS_TRANSFER.md) is ready. The decisions and the signed document are open | Owner and lawyer |
| Handover to another team | [The page](HANDOVER.md) is ready and part one was tried. An installation on a server by somebody else is open | Owner |
| Privacy and processing terms | The public pages are built and stay closed until the owner fills them in. A lawyer's reading and the processing terms are open. The facts are in [DATA.md](DATA.md) | Owner and lawyer |
| Provider approvals | Open. [What each one must grant](PROVIDERS.md#channels-and-what-each-provider-must-grant) and [what a review by Meta needs](PROVIDERS.md#what-a-review-by-meta-needs). [APPROVALS.md](APPROVALS.md) keeps their dates and answers | Owner, at Meta |
| Cost report | [Measured without real clients](COSTS.md). Real use is open | Owner, after the pilots |
| Seats, fees and who holds each account | [The page is ready](SUPPLY.md), with empty cells for amounts and names. [What can cost money](PAID_SERVICES.md) waits for approval line by line | Owner |
| Support route | Built: approved, read-only, logged. The support address and hours are open | Owner |
| Monitoring | Built and rehearsed: [what the keeper tells you](OPERATIONS.md#what-the-keeper-tells-you) | Operator |
| Backup outside the server | Open. Needs a storage account | Owner |
| Room on the server | Open. Memory and swap are nearly used up by what already runs there | Owner |
| Education pilot sign-off | Open | First client |
| Retail pilot sign-off | Open. Needs a real shop | Retail client |
| Five usability sessions | Open. [Script](USABILITY.md) | Owner |
| Arabic and English answers checked by a bilingual person | Open. 77 examples under **Settings → AI accuracy** | Owner |
| Training | [Staff](guides/staff.en.md) and [owner](guides/owner.en.md) guides and a [training for admins](guides/admin.en.md), also in [Arabic](guides/admin.ar.md). The training itself is open | Owner |
| Real phones | Open. [The table](DEVICE_TESTS.md) is empty | Owner |
| Every check accepted | Open. `npm run release:check` lists what is missing | Independent reviewer |

## Launch day

The service opened on 2026-12-24 without a mail account and without a backup outside the server, both by the owner's decision. These steps are for installing it again somewhere else.

1. Confirm there is room: at least 6 GB of memory free after everything else, and 40 GB of disk.
2. Install by [the handbook](OPERATIONS.md#first-installation). Without mail, follow [this part](OPERATIONS.md#without-a-mail-account): people join only by a link that the operator or an owner hands them.
3. Point the domain at it. Check `/api/health` and `/api/health/work`.
4. Run `deployed.spec.ts` against the public address. Every isolation test must pass before a real business joins.
5. Close the test businesses under **Settings → Your data**. They are erased after 30 days.
6. Wait for one backup outside the server, and restore it once.
7. Hand the first owner a link, and watch the first day.

## Handing over the keys

[HANDOVER.md](HANDOVER.md#accounts-and-keys-to-hand-over) has every account and how it changes hands. This table says what to do when a key leaks.

The person who runs the service holds these in a password manager. None of them is in this repository.

| Key | Where it is used | If it leaks |
| --- | --- | --- |
| `CRM_CREDENTIAL_KEYS` | Opens clients' stored keys | Add a new version, then have clients replace theirs |
| `CRM_BACKUP_PASSWORD`, `CRM_BACKUP_SALT` | Open the backups | Set new ones and take a new backup. Delete the old copies |
| Server login, domain account, mail account, storage account | Operating the service | Change at the provider |
| Stripe key and webhook secret | Charging clients | Roll both in Stripe |
| Meta app secret | Connecting WhatsApp, Pages and Instagram, and checking every message from Meta | Reset it in Meta's app settings |
| `CRM_VAPID_PRIVATE_KEY` | Signs notifications to staff phones | Make a new pair. Everyone turns their device on again |

Lose the first two rows and neither the stored keys nor the backups can be opened again.

## Who answers for what

The brief names a lead for each part. The owner fills in people. Until then those lines stay open.

| Part | Lead the brief asks for | Name |
| --- | --- | --- |
| Isolation and access | Platform lead and an independent QA reviewer | |
| Plans, billing and recovery | Product owner, billing engineer and operations lead | |
| Outside connections | Technical lead with the first client's owner | |
| Inbox | Inbox engineer and sales supervisor | |
| Sales and payments | The client's platform engineer and a finance reviewer | |
| Follow-ups | Automation engineer and sales supervisor | |
| AI and reviews | AI engineer and a bilingual reviewer | |
| Reports and release | Analytics engineer, QA lead and owner | |

## Sign-off

| Part | Name | Date | Build | Decision |
| --- | --- | --- | --- | --- |
| Education pilot | | | | |
| Retail pilot | | | | |
| Security and isolation | | | | |
| Privacy terms | | | | |
| Final acceptance | | | | |
