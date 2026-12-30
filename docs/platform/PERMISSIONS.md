# Permissions

## Rights by role

A new assistant gets every reading right of its role. A right marked **On request** is given separately by a person. A shared sign-in can never hold it, and only one assistant in an environment can hold `operations.execute`.

| Right | Lets it | Drafter | Reviewer | Executor |
| --- | --- | --- | --- | --- |
| `businesses.read` | Permitted companies: name, status, limits, usage, renewal | Yes | Yes | Yes |
| `plans.read` | Approved plans and their prices | Yes | Yes | Yes |
| `quotes.preview` | Compare plans for a company without saving anything | Yes | Yes |  |
| `usage.read` | Consumption and forecast of a company | Yes | Yes |  |
| `subscriptions.read` | Term, payment state, grace and renewal of a company | Yes | Yes |  |
| `proposals.draft` | Save a proposed change for a person to decide. Lists masked owner contacts | On request |  |  |
| `proposals.read` | Read proposals and their decisions | Yes | Yes | Yes |
| `operations.execute` | Submit an approved proposal and retry its unfinished step |  |  | On request |
| `operations.read` | Progress and result of operations |  | Yes | Yes |
| `readiness.read` | Setup checks of a company | Yes | Yes | Yes |
| `audit.read` | Summaries of permitted events |  | Yes | Yes |

## Changes an assistant may propose or submit

A drafter proposes them and an executor submits them, each only after a person approves. A person also chooses, for each executor, which of them it may submit.

- `onboard`: Bring in a new client
- `create`: Create a business
- `invite`: Invite the owner
- `trial`: Start a trial
- `activate`: Start a paid plan
- `renew`: Renew
- `changePlan`: Change plan
- `setLimits`: Change limits
- `cancel`: Cancel at period end
- `suspend`: Suspend
- `restore`: Restore

## Only a person in the console

Approving or declining, operator access, ownership transfer, recovery links, payout details, cash refunds, destructive deletion, exports across businesses, secret rotation, adding and removing assistants, stopping and allowing changes. No endpoint or tool exists for any of these.

## What an assistant is never shown

Customer messages, customer contacts, full owner addresses, passwords, keys, sign-in links and payment card data.
