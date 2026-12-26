# What is supplied, and who holds what

This page lists what one installation of the service gives a business, what is paid for it, and who controls each part. An empty cell has not been decided. Fill it in before the service is handed over.

## Seats and people at work

| Figure | What it means | Where it stands |
| --- | --- | --- |
| Registered seats | Everyone who can sign in to the business, the owner included. An invitation takes a seat when it is accepted | Agreed with each business. The server refuses one person more than the seats of its plan, or than the seat limit the operator set |
| People at work at the same time | Everyone who used the app in the last 15 minutes. It never blocks anyone | Measured, and shown apart from the seats under **Service console → Businesses and limits**, with the most on one day |
| People at work at the same time that the service is proven to carry | The number for which a full load test passed on the server that is used | 50 on 2026-12-26, as a first look on a workstation that other work shared, with programs in place of people. The same test on the server that is used, and real devices, are open. [What it measured](LOAD.md) |

Do not promise a number of people at the same time from the number of seats. Two businesses with the same seats can differ by any amount here.

## Channels and WhatsApp numbers

- A business can connect several WhatsApp numbers. Each one is a channel of its own with its own name and teams.
- The plan sets how many channels a business has. The operator can give one business another figure, and a separate limit for WhatsApp numbers.
- The server refuses a channel or a number over the limit when it is added. Lowering a limit disconnects nothing.
- Meta sets its own limits, for example how many numbers one Meta business may register and how many people each number may write to first in a day. They belong to the account of the business and can change, so read them in its WhatsApp Manager. A higher limit here does not raise Meta's.

## What is paid

No amount stands here, because prices change and none has been agreed on this page. [COSTS.md](COSTS.md) says where to read each one. [PAID_SERVICES.md](PAID_SERVICES.md) lists every outside service by name, with a place for the owner's approval.

| Fee | Kind | Paid by | Paid to | Amount |
| --- | --- | --- | --- | --- |
| Setting up the service | Once | | | |
| Moving earlier records | Once | | | |
| Training | Once | | | |
| The plan: seats and channels | Each month, or for the period agreed | The business | The operator | |
| Server | Each month | The operator | The hosting company | |
| Backup space outside the server | Each month, grows with files | The operator | The storage company | |
| Account and alert emails | Each month or by use | The operator | The mail provider | |
| Domain | Each year | | The registrar | |
| Support and maintenance | Each month or each year | | | |
| WhatsApp messages | By use | The business | Meta, on its own account | |
| AI text and voice notes | By use | The business | Its own AI provider | |
| Extra messages and AI requests over the plan | By use, only if the owner turns it on | The business | The operator | |
| Card fees on the plan | By use, only for plans paid by card | The operator | The card service | |
| Card fees on its own sales | By use | The business | Its own payment provider | |

## Who controls what

The holder can sign in, change it and hand it over. Name a second person for each line, so that one absence does not stop the service. Write names and roles in your own copy, never in a public one, and keep the secrets themselves in a password manager.

| Part | What it controls | Holder | Second person |
| --- | --- | --- | --- |
| Hosting account and server login | The server and everything on it | | |
| Domain and DNS | The addresses of the app and the message server | | |
| Backup storage | The nightly copies | | |
| Backup password | Opening those copies. Without it they are lost | | |
| `CRM_CREDENTIAL_KEYS` | Opening the stored connections of each business | | |
| Other server secrets, in `env/` | Sessions, the databases, the message server | | |
| `CRM_VAPID_PRIVATE_KEY` | Notifications on every phone. A new one turns all of them off | | |
| Operator accounts in the service console | Businesses, plans, suspension, public pages | | |
| Meta app and its developer account | Facebook sign-in for channels, webhooks, review by Meta | | |
| WhatsApp business account and its numbers | The numbers, templates and Meta's bill | The business | |
| Message server console | Accounts and inboxes behind the app | | |
| Mail provider account | Invitations, sign-in help and alerts | | |
| Card service account, if used | Plans paid by card | | |
| AI provider account | The key and the bill | The business | |
| Source code and releases, at the code host | What runs on the server | | |
| Outside watcher, if used | Says when the whole server is gone | | |
| Person who takes the alerts | Hears first when something stops | | |

[HANDOVER.md](HANDOVER.md#accounts-and-keys-to-hand-over) says how each of them changes hands. [RELEASE.md](RELEASE.md) lists what is still open before the first paying client.
