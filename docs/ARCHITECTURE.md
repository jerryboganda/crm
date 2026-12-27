# How it is built

[SCHEMA.md](SCHEMA.md) lists every table. [API.md](API.md) and `/api/v1/openapi.json` describe what clients' programs can call. [CONNECTOR.md](CONNECTOR.md) describes what a client's website sends and answers.

```mermaid
flowchart LR
  Person[Staff browser] --> Identity[Better Auth server session]
  Identity --> App[Workspace routes]
  App --> Scope[Transaction-local workspace and runtime role]
  Scope --> DB[(PostgreSQL or embedded PGlite)]
  Worker[Background worker] --> Jobs[Due job IDs]
  Jobs --> Scope
  App --> Local[Demo inbox]
  App --> Files[(Private file store)]
  CW -- signed webhook --> App
  Worker -- outbox --> CW[Chatwoot Community]
  DB -- names of changed records --> Live[Open screens]
  Shop[Client's website or payment page] -- signed event --> Verify[Verify timestamp and signature]
  Verify --> Scope
  Worker -- signed calls --> Shop
  Worker --> AI[The client's AI provider or linked account]
  Stripe[Service billing in Stripe] -- signed event --> App
  CW <--> Meta[WhatsApp, Telegram, email and web chat]
```

The browser sends a requested workspace ID. The server checks and locks active membership using the authenticated user before reading protected data. PostgreSQL row-level security and composite foreign keys constrain tenant tables. The embedded fixture uses one migration and authentication connection and `SET LOCAL ROLE crm_runtime` for product transactions. The [standard PostgreSQL mode](POSTGRES.md) uses two separately authenticated non-owner pools and verifies their privileges at startup. A separate process applies schema migrations with an administrative connection. Both modes set and clear tenant context at transaction boundaries.

| Role | Current scope |
| --- | --- |
| Owner | Workspace membership, assignment, catalogue, messages, opportunities, follow-ups and sandbox checkout |
| Admin | Stored as `role='owner'` with `deputy`. Does what the owner does, except closing the business and handing it over |
| Manager | Workspace conversations, assignment, offers, tasks and sandbox checkout. A manager can be limited to their own teams |
| Agent | Assigned conversations, attached opportunities, messages and tasks |
| Finance | Read-only sales and catalogue. Conversation text, customer details and mutations are restricted. Confirms payments and downloads the sales file, unless the owner takes that away |
| Support | An operator during approved access. Reads conversations and customers, and cannot change, download or export |
| Platform operator | Health, stopped jobs and totals for each business. No messages or customer details |

### Permissions and scope

`memberships.permissions` holds what one person may do beside their role: `verify_payments`, `change_targets` and `export_data`. `can(member, permission)` is the only code that decides, on the server and on screen, and the owner always can. A role brings its usual permissions on the day somebody joins or changes role (`usualPermissions`), and the owner changes them for each person. None of them affects who may write to customers. An agent who may change targets sees the results of everyone, because a target means nothing without them. An agent who may verify payments sees every waiting payment, and opens only their own chats. A downloaded file is made with the reach of that day, so `closeFiles` deletes the files of somebody who sees less from now on.

`membership()` puts the reach of a person in `crm.scope`: `own`, `teams` or `all`. Queries ask `inScope` for chats, `inMoneyScope` for payments, `isColleague` for staff and `isOwnTeam` for teams. A supervisor limited to teams reads the chats of those teams, those that a member of them holds outside every team, and the shared queue. What concerns every customer at once needs `leadsAll`: approved answers, stock counts, advertising spend, the AI bill, automatic messages and views shared with everyone. An archived team counts as no team until it is restored, and its chats and members keep the link.

`src/staff.ts` holds every change of a role, permission, team or owner. These changes run one after the other in each business, so two admins who act at once cannot leave it without an owner.

## Business state

Chatwoot owns message transport. Each workspace also has a demo inbox that sends nothing. A reply compares the last known message ID with the current conversation before saving. The request ID prevents duplicate inserts for replayed requests. A checked quote snapshots the catalogue price and currency. An opaque checkout reference points to the quote. Recording the first sent checkout freezes the opportunity’s sales owner. Editing a catalogue row leaves existing quotes intact.

The client's website or payment provider owns the commerce events. Every client uses one signed contract, described in [CONNECTOR.md](CONNECTOR.md) with [sample events](connector-events.json). Each business has its own signing key, stored encrypted, which its owner can replace. No client has code of its own in this app, and a test fails if product code names one.

The receiver persists a scoped event and updates the order in the same transaction. It serializes settlement decisions within each workspace and takes order locks in the same order as replies. It matches the sent quote amount, currency and expiry. An event with the wrong amount or unmapped reference is retained for review. A mismatched signature fails before writes. Payment credits a settled order once and cancels scheduled tasks on its opportunity. Fulfilment is a separate event. Refunds are append-only by merchant refund reference and cannot exceed receipts. Pending refund or fulfilment can apply after a preceding settlement arrives. Checkout events leave settled state intact. What clients pay for this service is kept in tables of its own and never meets these orders.

```mermaid
sequenceDiagram
  participant S as Staff
  participant A as App
  participant W as Client's website
  participant C as Customer
  S->>A: Prepare an offer
  A->>W: Price for this account, signed
  W-->>A: Lines, amount, expiry, checkout address
  S->>C: Reply with the checkout link
  Note over A: The seller is fixed when this first offer leaves
  C->>W: Pays
  W->>A: payment, signed
  A->>A: Check amount, currency and expiry. Store the event once
  A->>A: Mark paid, credit the seller, cancel this deal's reminders
  W->>A: activation, signed
  A->>S: Paid and active
  opt Money goes back
    W->>A: refund, signed
    A->>A: Lower net receipts. The sale stays credited
  end
  opt An event never arrived
    A->>W: What changed since yesterday?
    W-->>A: The missing event, applied once
  end
```

| Data | Who decides it | When two sources differ |
| --- | --- | --- |
| Message text and delivery | Message server | The app follows it. States only move forward |
| Customers, deals, tasks, consent, reviews | This app | The last checked change wins. A stale form is refused and shows the newer record |
| Price, eligibility, stock from a website | Client's website | Read again for each offer. No answer means no offer |
| Payment, access, refund | Client's website or payment provider | A signed event counts. A mismatch waits in **Payments to review** |
| Payment made offline | Two people in the business | Counts after the second confirms |
| Payment a customer reports | Nobody, until someone finds it | Reminders pause. It counts once a person finds the payment and enters its reference, or a signed event arrives |
| What a client pays for this service | Stripe | Read again from Stripe after each event |

Calls to a client's website run outside database transactions. An offer reads the price at that moment and stores its lines. When the website does not answer, no offer is made. A phone number alone never links an account: the customer signs in on the website and agrees, or a confirmed email matches exactly one account.

Paid and active are separate states. An order still without access after the owner's limit opens a case for the seller and alerts them, or the supervisors when nobody sells it any more. Giving the order or paying it back closes that case. Renewals and top-ups are orders of their own under the first one and keep its seller. An offline payment counts after a second person confirms it, unless nobody else can. Once a day the worker reads the website's changes. What it cannot match waits in a review queue with a repair action.

A sale belongs to whoever owned the opportunity when the money was confirmed. `settleOrder` writes that to `orders.owner_id`, and the order card, the sales list, the reports and the export read it from there. A chat or an opportunity that changes hands later leaves the sale where it was. Only an approved row in `owner_changes` moves it: a trigger refuses any other change. An owner or a manager who can open the chat decides, and the one who asked decides only where nobody else can (`src/order-owner.ts`).

### Where a sale came from

Every arrival is a row in `touches`: the chat, the time, the platform, the campaign, ad set and ad, the link tags and the click id. A message with an advert, a visit of the website chat, and the `visit` of a signed event from the client's website all go through `recordTouch` in `src/touches.ts`. Rows are never overwritten, so the first and the last source can both be read at any time. `touch_kind()` says whether a visit was a paid click, an unpaid one, or cannot be told. A Facebook click id alone does not prove a paid click, because Facebook adds it to unpaid links too.

`src/reports/facts.ts` gives each paid order one verdict from the visits of its customer before the payment: `ad`, `late`, `organic`, `other` or `unknown`. The last paid click within `workspaces.attribution_days` gets the credit, in whichever chat of the customer it was, and a qualified deal follows the same rule. A page opened without any tag proves no source, so it is `unknown`. The counts, the lists behind them and the evidence of one order read the same query, so they cannot disagree.

A qualified deal that began in the report counts as converted when it was paid by the last day of the report, however long that took. A lost deal belongs to `opportunity_losses.owner_id`, which is set when it is lost, and to the visit in `opportunities.source_touch_id`, or to the first visit of the chat when it has none. It lists every item of its last offer and still counts once. A report for one product holds the lost deals that stand under that product. `facts.ts` finds deals, offers, orders and losses chat by chat, by index. Row security hides the size of a business from the planner, and plain joins took longer than the 12 seconds that a statement may take in a business with 10,000 qualified deals in the period. First replies in the overview come from `src/reports/replies.ts`, which asks `waitsOf` in `src/waits.ts`, so the overview, the team report and the conversation time a reply in the same way.

An owner or manager may choose the source of an order by hand, with a reason (`src/reports/evidence.ts`). Each choice is a new row in `order_sources`. The newest one counts, and `automatic` gives the order back to the rules. Results that an ad platform claims for itself come in with the ad account or the cost file, stand beside the counts here and never change them.

### What the ads cost

Costs have two sources, and one day of a platform counts from one of them. An owner connects an ad account at Meta (`src/ad-accounts.ts`), or somebody imports a file (`src/reports/spend.ts`). Both write to `ad_spend`, and `ad_spend_days` holds the days each account was read for and each file speaks for. `src/reports/costs.ts` chooses for each platform and day: the accounts, if every one of them has told about the whole day; else the file, if it covers the day; else whatever is there, and the day counts as missing. So a file that overlaps an account never adds to it, and it counts again when the account is removed.

A cost per customer and a return on spend need every day before today. One missing day, no cost at all, a cost of zero or a currency without a rate each give a reason in place of the number. The reasons are `incomplete`, `noSpend`, `zeroSpend` and `noRate`.

The `ads` round of the worker queues `ads.sync` every six hours for each account. Each run reads yesterday and today again, and any day that was last read less than 28 days after it ended, because Meta still corrects those. A read replaces the rows of its days in one transaction. Long periods are asked for in windows of up to seven days, and in single days when Meta says the answer is too large or gives none in time. An answer that breaks off is not kept. When the days of the account begin at another hour than those of the business, costs are read by the hour and put on the day of the business. If the business changes its time zone, the days are read again.

Campaigns are matched by their number or name. An ad set or an ad is matched by its number only (`ad_units`), because names repeat. What cannot be put on an ad stands below the table as a sum, so the levels can be compared.

### Sales reported to Meta

An owner may let the app tell Meta's Conversions API about paid orders. `settleOrder` is the one place where an order becomes paid, and it writes a row in `conversion_events` in the same transaction (`src/conversion-events.ts`). The row is unique for the order and the event name, so a payment notice that comes again adds nothing. `src/conversion-sending.ts` decides when the job runs, with the settings, consent, refunds and visits of that moment, and either sends or writes down one reason. `src/meta-conversions.ts` lists every field that can leave.

Meta drops a repeated website event by its name and ID for 48 hours. It does not do so for events from a chat. So a website sale without an answer is sent again under the same ID, for 47 hours at most, and a chat sale without an answer is never sent again by the app. It waits as **Not certain** until an owner has looked in Events Manager. A row is marked `sending` before Meta is asked, so a worker that stops in the middle leads to the same two answers.

### Targets and commission

`src/targets.ts` counts paid orders by the day their money was confirmed, in the time zone of the business, for the order's owner and for the chat's team. A refund lowers that day. Targets are rows that are only added: the newest one that has begun by a period stands for it, and a row without figures ends one. Each keeps its own currency, and other money joins only at a rate on record.

`src/commission.ts` works on the same orders, one by one, in integer minor units: `(net × hundredths of a percent + 5000) / 10000`, rounded down. The rule of the person comes before that of the team, and that before the one for everyone. Money is never converted here. Closing a month writes its lines to `commission_lines`, where the app's own login can change nothing.

### Files and pages to print

`src/exports.ts` takes the request, the job `export.build` writes the file to the private store, and `src/reports/files.ts` decides what is in it. Every kind there calls the reader of its screen as the person who asked, so scope and totals cannot differ from what they see. The permission is asked for at the request, again when the file is built, and again when it is opened.

A builder returns sheets of typed cells (`Value` in `src/sheets.ts`): money in minor units with its currency, moments, days, lengths, shares, and codes with their word. Three writers read them:

- CSV: a part that says what the file holds, with the totals, then an empty line and the table. Column names and codes stay in English for programs, and times are on the clock of the business. `tableIn` in `src/csv.ts` skips the first part, and the importers use it, so a corrected file comes back as it is.
- Excel: `src/xlsx.ts` on `src/zip.ts`. The first sheet says what the file holds. Numbers, money and dates are numbers with a format, text is marked as text, and Arabic sheets run from the right.
- Page: the cells as JSON, drawn by `/downloads/{id}` in the language the file was made in. The browser prints it or saves it as a PDF. Columns marked `aside` are left off.

No text can run as a formula. In CSV, `cell` puts a quote before what a spreadsheet would run, at the start and after a semicolon, a tab or a new line, and `unquoted` takes it away again. A workbook holds no formulas at all. A file has at most 100,000 rows and a page 5,000. Beyond that nothing is cut off: the file fails and says why.

### What a customer reports

"I have paid" is a row in `payment_claims`, never a payment. While it is open, no purchase reminder to that customer leaves, in any of their chats and with or without a deal (`holdPurchases` in `src/claims.ts`, and `in_review` when a message is due). A payment that staff recorded and nobody has checked yet holds them too. Reminders about something already bought go on. When nothing of the customer is under review any more, `releasePurchases` lets them go, and the people with the right to verify payments see it in **Payments to review**. It ends as verified, with a reference, or as not found, with a reason. Whoever passed it on cannot confirm it, unless nobody else can. A customer who writes it to the agent opens the claim with their own message: `claimed_by` is empty and `message_id` names it, so any one person who may check payments can settle it. The agent does that only when one sent order waits for payment, because with several nobody knows which one was meant. A signed event or a payment recorded by hand for the same order ends it too. The screenshot is a file beside it that no rule reads.

A case in `customer_cases` is anything else that is wrong: a category the business names, a person, a due time and a history in `case_entries` that is only added to. `src/case-hold.ts` holds every follow-up, offer reminder and broadcast to that customer while one of their cases is open, in any of their chats, with the reason `caseOpen`. The last case to close lets them go on. Whoever has a case sees it and can work on it, also without the chat. `sales_issues` stays for money that does not add up, which only those who check payments can settle.

### Reminders by date

A rule in `reminder_rules` counts from a date field of the customer, from `orders.access_until` or from the day a checkout link was sent. Each of its `reminder_steps` is a number of days, a local time and an action: a message, or a task for staff. The day of a date field is a plain day. The time is on the customer's clock, or the business's when nobody recorded one.

1. `planReminders` in `src/reminder-rules.ts` writes what comes up in the next 30 days as rows of `outreach`. The name of a row holds the step, the customer and the date, so the same date never brings it twice, and one that was withdrawn comes back when the date does. What a person cancelled stays cancelled.
2. `reviewReminders` moves or withdraws rows that no longer fit: another date, a renewal, a payment, a merge, a rule that was turned off. The planner calls both each minute. A change of a customer's date, a payment, a new last day and a merge call them at once. When the change puts a step in the past, `leaveMissed` in `src/outreach-hand.ts` leaves one task with `movedPast`, under the name of the row for the new date, so the same date never brings a second one. Whoever writes a value with `writeValues` passes what it returns on to `leaveMissed`, and a change of the last day of access goes through `moveEnd`.
3. When a row is due, `decide` reads the records again. A payment, an opt-out, an open case or another date stops it. Quiet hours and a payment under review make it wait. Every other obstacle, such as no agreement, a missing template or a pause, turns it into a task that says why.
4. When the channel refuses the message, `promise_undelivered` on `messages` queues `outreach.undelivered`, which leaves such a task too. The message stays in the chat, where staff can send it again.

The preview in **Settings → Reminders by date** asks the same query and the same `decide`, for a rule that need not be saved.

### What cannot be sent

`handOver` in `src/outreach-hand.ts` is the only way a planned message becomes a task. It always writes one, in a chat with or without a deal, for the person in charge, with the reason and the words of the message. The database refuses an `outreach` row in state `task` without its `task_id`. A message that somebody cancelled or that the customer answered leaves no task, and neither does an automatic one that a person held or paused for three days. Nobody waits for one broadcast or survey message, so those leave none either. When a colleague leaves or gets a role that no longer writes to customers, what they planned becomes tasks for the others.

### A follow-up agreed with a customer

One row of `outreach` with workflow `agreed`, and a unique index allows one that waits per chat. It holds the purpose, the message in which the customer agreed, and the time zone the time was chosen in. That message is the permission for this one time, so no general opt-in is needed or recorded. While it waits, nothing automatic is planned for that customer.

A second one is refused until it names the first, which the preview shows. Any reply stops it with `replied`, so that somebody looks again. A refusal (`refuses` in `src/stop-words.ts`), a payment and an opt-out stop it with a reason of their own. Closing the chat does not. One that is still held back three days after its time, whose offer has ended or that the channel refuses becomes a task. When the colleague who agreed it leaves, it becomes a task without an owner.

## Messages

Chatwoot is the only sender, with one exception: [comments](#comments) on Facebook and Instagram. No other part of the product can write to a customer.

1. Chatwoot signs each event. The receiver checks the signature, account and channel, and stores the message once, whatever number of times it is delivered.
2. A reply is written with a job in one transaction. The worker sends it with a marker, and looks for that marker before it tries again. A lost answer therefore never sends twice by itself.
3. When the marker cannot be found and the reply may have left, the reply is shown as not confirmed. A person decides to look again, mark it as arrived or send it again.
4. Chatwoot sends each webhook once. Every minute the worker also reads the conversations that changed since its last complete read, which recovers anything missed while this app was down. It reads each chat forwards, page after page, from a mark in `conversations.read_to`. The mark moves only past messages that were read, and the time of the last complete read moves only when every chat was read to its end.
5. States only move forward: sent, delivered, read. A refusal carries the provider's reason as a code. The screen turns the code into words and a next step, and never shows the provider's own text.
6. Each file of a reply is a message of its own, with its own state. The words go beside the first file where the channel shows them, and as a separate message before the files where it does not. Several files in one email stay together. [PROVIDERS.md](PROVIDERS.md#files-and-refusals) explains why.
7. A file that the channel would refuse is refused when staff add it, and again when they press send, before anything waits in the queue.

```mermaid
sequenceDiagram
  participant S as Staff
  participant A as App
  participant W as Worker
  participant M as Message server
  participant C as Customer
  C->>M: Message
  M->>A: Signed webhook
  A->>A: Store once, pick a person, start the clock
  A-->>S: Live update
  S->>A: Reply, with the last message seen
  A->>A: Save the reply and its job together
  W->>M: Send with a marker
  alt Answer arrives
    M-->>W: Accepted
  else Answer is lost
    W->>M: Is a message with this marker there?
  end
  M->>C: Deliver
  M->>A: Delivered, then read
```

`standing` in `src/next-person.ts` decides who gets a new conversation. One query lists everybody in the order in which they would get it and says why the others are passed over: not in the team, busy, off shift, on a break, out of the app or at their limit. The settings show the same list as their preview, so a change to the rules is a change to both. A chat of a team stays in it. Then the subject decides, then the language, and then whose turn it is or who has the most room, as the business chose. Nobody is left out for a subject or a language, they only come later. With nobody free, the conversation stays in the shared queue and supervisors get an alert.

`subjectOf` finds the subject of a chat each time from `subject_pointers`: an item the customer names, one in an open offer, the newest label, the channel. Nothing is stored on the chat. A chat counts as open while the customer waits and for a day after its last message, so room comes back with time alone. `watchSharing` therefore looks every 30 seconds at businesses where a chat waits and asks for `queue.drain` when somebody is there. It asks for `queue.pass-on` when a customer has waited for longer than `away_minutes` of opening time with somebody who is away (`absentSince`). That job hands the chat to the next person, or puts it back in the queue and alerts the supervisors.

Every choice of a person holds one lock for the business (`holdSharing`), so two workers never count the same room. Work that starts from a chat locks the chat first and takes that lock second. Work that starts from a person takes the lock first and skips chats that are in use. The out-of-hours answer goes once in each closed period and does not count as a reply. WhatsApp refuses a free reply 24 hours after the customer last wrote, and so does this app. The conversation shows the hours and minutes that are left.

Messages to Pages and Instagram accounts reach this app first, at `/api/webhooks/meta`. `takeMessages` in `src/meta-messages.ts` holds the advert, link or story in `meta_events` until the message itself comes back from the message server, and passes each delivery on once. [PROVIDERS.md](PROVIDERS.md#connecting-a-page-and-its-instagram-account) says why.

### One owner for each conversation

A conversation has one assignee or waits in the shared queue. `changeHands` in `src/routing.ts` is the only code that changes it, for a take, a reply to an unowned chat, a hand-over, automatic routing, a person who is away for too long and a person who leaves. It marks the old alerts as read, alerts the new person, stops automatic follow-ups with the reason `staffTook` and logs who had the chat before and after. Messages planned by hand, rating requests and broadcasts stay. An open task goes along when its owner can no longer open the chat, and `passOnTasks` does the same when somebody loses a team or a supervisor sees less. When somebody leaves or becomes a finance viewer, the messages they planned by hand are cancelled. A broadcast that an admin approved and that has not started waits for approval again once they are no longer an admin. How long the customer has waited comes from the messages alone, so no change of owner restarts it.

A chat that somebody has moves to another person or to the queue only with a reason. `changeHands` refuses it otherwise with 409 `reasonNeeded`, and so does the database. Taking from the queue, automatic routing and a change of team alone need none. The reason is a private note, so it goes when the customer is removed.

Each change adds one row to `conversation_transfers` in the same transaction: who had it, who has it, both teams, who decided, a cause, the note and the time. A person's id of null is the shared queue. `changeHands` works out the cause. A caller names it only when the change does not show it, as for a reply or a person who leaves. A new cause extends the check on that column in a migration. The runtime may add rows and never change them. Migration 056 wrote one `carried_over` row for each chat that somebody had. Time before that row belongs to nobody.

`src/handling.ts` turns those rows into time. `stretchesOf` takes the waits of `waitsOf` below and splits each by who had the chat, in elapsed seconds and in seconds of opening time, for some chats or for all that the reader may open, and within a period. `sharesOf` adds them up into the queue, each person and the unknown part. The pieces of a wait add up to that wait, because `workingIn` in `src/waits.ts` judges all of them by the hours that held when the whole wait ended.

`src/waits.ts` says how long each customer waited for a reply. `waitsOf` works every wait out from the messages: when it began, which reply ended it and who wrote that, whether it was the first, the elapsed and the working seconds, and the target that held when it ended. A wait begins with the first message that needs an answer and ends with the first reply by a person that has really left (`has_left()` in the database). Automatic messages, AI replies, notes and failed replies end nothing. Setting `messages.needs_answer` on a customer's message is how an agent asks for a person: the wait begins there, and a chat that was closed before the message opens again. A reply that the provider refused and that was sent again counts from `messages.resent_at`. Nothing is stored for a wait, so a delivery report that arrives late can never leave a wrong time behind. Only the settings are kept: a trigger writes the earlier hours and target to `reply_policies` when they change. On PostgreSQL with 200,000 messages in 10,000 conversations, all of them busy in the last month, one conversation took 6 ms, the 20,000 waits of 30 days 1.6 s and all 70,000 waits 2.4 s. Adding a message there, with every trigger, took under 1 ms.

Two rules exist on purpose. `waiting_from()` keeps `conversations.waiting_since`, which leaves a chat out of the queue as soon as somebody has written the answer. `unanswered_from()` keeps `inbox_escalations`, which runs until that answer has left. The worker reads the second one: at the warning it sends `reply-due` to whoever has the chat, or to its supervisors when nobody has it, and at the target `reply-overdue` to the supervisors. If the business chose it, `passOnLate` then gives the chat to the next free person with the cause `overdue`, once for each wait. A reply that is still leaving holds this back for a minute. Triggers mark both kinds as read when the wait ends, and `changeHands` passes them on with the chat.

A change of a message's state can end a wait, so it locks the conversation. Take the conversation before the message (`holdChat` in `src/outbox.ts`), or two transactions can wait for each other.

`requireConversation` locks the chat first, so two people who act at the same moment go one after the other. The second one gets 409 `alreadyTaken` with the name of the first. The attempt is logged once the chat has been the colleague's for 15 minutes, because until then an open screen explains it. A chat of another team stays a 404 and every attempt is logged. Only the assignee writes to the customer, and sending a failed reply again counts as writing. An owner or a manager gets 409 `ownedByOther` until they send `take` with `from`, the colleague their screen showed. `assign` accepts `owner` for the same reason: a decision made on an old screen is refused.

Every message has one sender kind: `person`, `automation`, `ai`, `phone` or `external` (`senderKind` in `src/trail.ts`). `ai` is for an agent that answers by itself and sets `messages.by_ai`. `agent.reply` below is what writes them. The lines between the messages are read from the audit log and are not stored twice.

Staff see who else has a chat open and who is writing. The website chat also reports when its visitor is typing. The message server sends that as `conversation_typing_on` and `conversation_typing_off`. The app keeps only when it ends, 30 seconds later at most. No other channel reports it.

Files from customers are copied into private storage by the worker, by type and size, from the message server's address only. The picture that the agent sends is a copy for that chat. A copy whose message never left is removed after a day by `applyRetention`, also when the business keeps no deletion rules.

### The agent's profile, topics and modes

`agent_profiles` holds one draft and every published version for the business, and for each WhatsApp number that has its own. A number without one uses the profile of the business. A version is never changed: bringing an old one back publishes a copy. Owners write it, and managers read it. Saving and publishing carry the time of the last change that the screen showed, so an old screen gets 409 `agentMoved` and overwrites nothing. The same words sent twice are saved once. A restored backup leaves drafts and versions alone, because a draft that was thrown away would come back.

The model never writes the introduction. `compose` in `src/ai/drafts.ts` puts the greeting in front, and `metIn` in `src/ai/agent.ts` decides whether the customer has met the agent, from `messages.introduces` and from the staff replies in that conversation. A takeover or a restart changes neither. `useDraft` refuses a second suggestion that still carries the greeting. A reply in which the model introduces itself is asked for again. `src/ai/greeting.ts` refuses technical labels and words that deny being automated.

`agent_topics` says what customers ask about and who answers: the agent, a team or a link. The business names them, and none exist at the start. The mode is off, drafts or automatic (`ai_settings.drafts` and `ai_settings.automatic`). Owners and managers of the whole business change it.

Automatic needs a topic that passed its test and that a manager approved after marking five examples as right. The screen offers approval and automatic mode only once `agent_topics.passed_at` is set, and the server checks the same. Only `settle_agent_test` sets it, as below. Changing a topic in any way, its name included, clears the test and the approval.

`answersByItself` is asked again when a queued reply is about to leave, also after an attempt that the line refused, and when somebody presses send again. `holdBack` runs in the transaction that changes the mode or a topic, and it fails what is queued with `agentOff`. Messages from people are not touched.

A topic with `sells` off is about something other than buying. Handing such a chat over, or using such a suggestion, holds its automatic messages through `holdOutreach`, and staff can release them.

### The sentences that the app writes for the agent

Handovers, the time to write again, the total to check and the comparison are not written by the model. `wordsFor` in `src/ai/agent-words.ts` gives them in the language of the chat and in the dialect of the profile, for the live agent and the test alike. Standard Arabic is the default and also stands in for Maghrebi. A new sentence needs all of its dialects.

### The test before the agent answers by itself

`src/ai/test-cases.ts` holds fifty conversations in six groups, in English, Arabic and both. Placeholders such as `{item}` and `{question}` take the items, answers and topics of the business (`fillCases`). A business writes its own words over any of them, and that row in `agent_test_cases` stands in the place of the original.

`agentTests` in `src/ai/agent-tests.ts` starts a run and keeps in `agent_test_runs` the filled conversations and what `versionsNow` says of the profile, the model, the knowledge and the conversations. The job `agent.test` plays four at a time. `play` in `src/ai/test-play.ts` goes through `decide` in `src/ai/decide.ts`, which is also what answers customers. It keeps the chat in memory, sends nothing, stores no order and uses a payment address that does not exist. Hours are taken as open and the customer's time zone as the one of the business. A service that does not answer gets one more try, and then the conversation counts as wrong. One that cannot go on at all, such as a used-up budget or a website that gives no prices, ends the run with the reason.

`src/ai/test-judge.ts` finds what code can be sure of: a price or link that is not the stored one, the price of another item, a missing picture where one is approved, a confirmed payment, a private detail, a picture that ended, the wrong kind of case, a summary without the customer's last words or a link they were sent, or a wrong step. Six mistakes are critical: a price, a link, a payment, a private detail, an answer after a person took over, and `notStopped`, which is going on with somebody who asked for a person, complained, wants money back or said stop. The summary comes from `summaryOf`, which also writes the live one, and `endsAgreed` says for both what a message does to a time that was agreed. Whatever it cannot judge is left to a person, who marks it right or wrong. Nobody can take back a fault that code found.

`settle_agent_test` is the only way to a pass, and `crm_runtime` cannot write the columns itself. At least 48 of 50 have to be right and none critically wrong. A topic passes with the run when it was talked about and no conversation about it went wrong. Otherwise it loses its approval and what is queued stops.

A pass belongs to its versions. Another profile or model ends every pass and approval (`endPasses`), and the agent goes back to drafts. Changed knowledge or conversations leave a running agent on, but `agentTestDue` refuses an approval and automatic mode until there is a new run. `standardSet` is a fingerprint of the conversations that come with the product. When they change, a run of the older ones ends as `setChanged`, and the change needs a migration like 176, which ends every pass and approval. A spec holds the fingerprint, so this cannot be forgotten. Prices are not part of the version, because every reply takes them from the catalogue. The backup model never answers by itself, because it was not tested.

This is apart from `ai_calibrations`, which measure how suggestions about leads compare with what staff say.

### The agent answers by itself

`agentTakes` in `src/ai/arrival.ts` decides, in the transaction that stores a customer's WhatsApp message, whether the agent or a person takes it. It enqueues `agent.reply`, one job for each chat, a few seconds later, so further messages join the same answer. `agent_chats.busy_until` keeps the queue, the clock and automatic assignment from giving the chat to a person meanwhile. `agent.watch` hands the chat over when that time passes without an answer.

`answerCustomer` in `src/ai/turn.ts` does one turn. The model says what the customer wants and writes prose. Code does everything that has a consequence:

- The purpose decides first. Trouble opens a case and holds sales messages, and a topic of another team or a link goes there.
- `agentTask` in `src/ai/agent-task.ts` gives the model the customer's fields, what the notes hold, what `recommend` says of each item and the one field to ask next. It refuses an item that is ruled out, and sends a reply back once when it recommends too early, gives no reason, asks for something known or asks two things. Words without a source never go out: only the question in them does. A reply ends with the last whole sentence that fits in 600 characters. `languageFor` picks the language: the one the customer asked for, or else the one they last wrote a sentence in.
- An offer is made with `prepareOffer`, and its name, price and link come from the stored quote. An offer that can still be paid at the price of today keeps its link (`standingOffer`), so asking twice makes no second order. `claimsTooMuch` in `src/ai/claims.ts` refuses promises, confirmed payments, and discounts and names that are in no source, and `src/ai/drafts.ts` refuses other prices and links. A refused draft gets one more try.
- `agentStops` in `src/ai/last-check.ts` runs as the message leaves. It looks at the mode, the topic, who has the chat, newer messages, consent, open cases, the reply window, the daily cap and whether every source still counts.

Text from customers, files and pages goes to the model as quoted data. It cannot reach a rule, because the rules are not in the prompt alone.

`handOver` in `src/ai/handover.ts` is the only way from the agent to people. It stops what is queued, writes `agent_handovers`, gives the chat to a free person or tells the supervisors, and tells the customer. `stopAgent` marks the chat, and `changeHands` calls it too, so a claim cancels the agent's queued answer in the same transaction. Only `restartAgent` clears the mark. `messages.answers_id` names the question that an answer belongs to. A trigger ends the customer's wait when the answer has really left, and starts it again when it fails. Nobody can send a failed answer of the agent again, because the person who has the chat then writes their own.

In drafts mode the same turn ends in `ai_drafts` without `asked_by`. What the customer said is noted as below, and nothing else happens: no case, no offer, no hold.

### What the agent learns

`src/ai/notes.ts` keeps what a turn learned, in the transaction that ends it. The model only points at words. Code checks them against the customer's own messages and keeps the message each came from.

- `factsFrom` takes a value for a customer field when the customer wrote it, or said yes to a question of ours that named one choice. A choice that they deny, or two at once, counts for nothing. `keepFacts` writes it with `contact_field_values.message_id`. Only a row with a `message_id` may be written again by the agent, so whatever a person, a file or a program entered or emptied stays.
- `agent_chats.notes` holds the purpose, the details, the recommendation with its reason, and an agreed follow-up. Links sent are read from the messages themselves (`linksSent`). A part that staff changed is marked `edited`, and `learn` leaves it alone. `notes_version` refuses a save over newer notes with `notesChanged`.
- `followupFrom` needs a message that asks for contact, or a yes to our question about it. Asking for something now, such as a price, is no agreement. A time counts only when somebody wrote an hour and the words can mean that day. In drafts mode it records consent for sales follow-ups with that message, and `planFollowup` keeps one task at the agreed time, for whoever has the chat.
- When the agent answers by itself, `settleTime` in `src/ai/agreed-time.ts` asks for the day, the hour and the place that are missing, repeats all of it on the customer's clock and waits for a plain yes. An hour that the clock change skips, one in the quiet hours or one that has passed is asked again. The yes makes the one agreed follow-up of the customer (`outreach` with workflow `agreed`), in nobody's name and with that message as its permission. A later message ends it like any other agreed follow-up, and the agent may agree a new one. If a person takes over instead, they get a task.

Known limits: promises, discounts, payments, complaints, requests for a person or a language and a total that differs are found by patterns in English and Arabic, so unusual wording can slip through. A company or product that no source names is recognised in Latin letters only, and in English not as the first word of a sentence, unless a capital stands inside the word. In Arabic letters nothing marks a name.

### Approved facts, links and pictures

`approved_answers`, `approved_links` and `media_assets` keep one row for each version, with its source, language, dates and who approved it. A change writes a new row and ends the old one at the moment the new one starts, which can be in the future. A version that has not begun is replaced by the next change, so there are never more than two. Retiring one that has not begun leaves the present one in use. `inForce` in `src/knowledge.ts` is the one rule for what counts at a moment. `product_versions` gets a row from a trigger whenever the name, price, contents or website link of an item changes. For an item from the website, the row names whoever connected that website or saved its address last (`integrations.confirmed_by`). For an item written through the client API it names whoever made the key, which the request leaves in `crm.key` for the trigger. A picture belongs to one item, or to several that it compares. Its file is stored once under `library-<file id>` and never overwritten, and a chat gets a copy of its own.

`lookUp` in `src/ai/lookup.ts` reads what counts now inside the transaction of the business that asks, so row security decides what it can find. It runs before every suggestion, the trial in the agent profile and any draft that code makes through `compose`. `choose` picks the picture and the links from the customer's words. The model never picks or writes an address. `faultIn` compares the sources and hands over to a person with one of these reasons:

| Reason | When |
| --- | --- |
| `conflict` | Two answers give different figures, or an answer or a caption gives another price than the catalogue |
| `expired` | What covered the question has ended, and nothing current covers it. Also a picture, or the price in its caption |
| `noPicture`, `noLink` | The customer asked for one, and none is approved in that language |
| `pricesUnavailable`, `chooseAccount` | The website does not answer, or the customer has several accounts, and a price was needed. A picture without a price still goes |

A sold-out item or an account that may not buy is something the catalogue states, so the reply says it and nobody has to take over for it.

`ai_drafts` keeps the versions used, the time the lookup took and the time of the whole reply. `message_checks.compared` keeps the facts and versions that a checked or drawn reply was compared with. A reply with an ended picture or link is refused when it is sent, and stopped if it ends while the message waits.

### Quality of replies

`quality_guides` holds every version of the guide that a business writes. A version is never changed, and a rule keeps its id when it is reworded. `guideAt` finds the version that counted when a reply was sent. `quality_settings` holds three shares: replies of people and of the agent that a person reviews, and checked replies that the AI service reads.

The trigger `queue_reply_check` runs in the transaction in which a message really leaves. It draws once and sets `message_checks.drawn_at`. `byPerson` in `src/trail.ts` says whose reply it is: a message that somebody wrote ahead is theirs, and the text of a workflow is nobody's. The job `reply.check` then keeps what was true at `sent_at`. With checks on it compares figures (`src/ai/evidence.ts`) and links (`src/ai/links.ts`) by rule, and asks the service about the share it may read. A business that never approved a link has no wrong ones.

| Step | Row | Counts in the figure |
| --- | --- | --- |
| Drawn, or found by a check | `message_checks`, `reviews.state = 'open'` | No |
| Cleared with a reason | `message_checks.cleared_reason` | Yes, as right |
| Confirmed, with the rule it breaks | `review_decisions.guide_id` and `rule_id` | Yes, as wrong |
| Answered by its writer, then kept | `answered`, `upheld` | Still as wrong |
| Reopened | `reopened` | No |

`qualityBetween` in `src/ai/reviews.ts` gives the figures for everyone, for the agent or for one person. Who may settle a reply is `inScope` for the chat and for its writer, and nobody settles their own while somebody else can.

### Broadcasts

A broadcast is one message to many customers. It goes through the same policy check and the same sender as every follow-up.

1. An owner or manager writes it and chooses people by language, label, interest, stage, purchases, activity or the fields the business defined. The check counts who would get it and who is left out, and why. It sends nothing.
2. An owner approves one exact version. An edit after that needs a new approval.
3. The worker creates one message for each person, in groups, at the chosen pace. Each one is checked again just before it leaves: marketing consent, stop requests, quiet hours, limits, the 24-hour window and an approved marketing template.
4. **Pause all broadcasts** holds everything that has not left. **Stop for good** ends one broadcast.

A person with two chats gets one message. Two contacts who share a phone number share its stop request.

### Customer fields and time zones

A business defines its own customer fields in `custom_fields`: text, number, date or one choice. What staff enter is in `contact_field_values`, one row for each customer and field. A row with a `message_id` was read by the agent in that message. The server reads every value with `readValue` in `src/custom-fields.ts`, whether it comes from a form, a file or a filter. A choice is stored by a value that never changes, and a file names it the way people read it, so renaming a choice changes no customer. When somebody empties a box, its row stays without a value. A restore of one business then does not fill the box again from the backup. A date is a day on a calendar, without a time zone.

- The key of a field and the value of a choice never change. A new name changes only what people read, so files, programs and saved broadcasts keep working.
- An archived field leaves the forms, lists, files and the API. Its values stay and return with it. A saved broadcast that filters on it still does, so its audience never grows by itself.
- A choice that is removed stays for the customers who already have it.

`contacts.time_zone` is empty until a person accepts the suggestion or chooses a zone. `src/zones.ts` suggests one only when every part of the stated country keeps the same time, or when no country is stated and every phone number points to one such country. Quiet hours use the customer's zone, and the zone of the business when it is empty.

### Labels

`labels` holds the name and the colour, `contact_labels` who has one. `src/labels.ts` writes both, and `src/merges.ts` copies labels when two profiles become one. Owners, and managers who see the whole business, decide which labels there are. Whoever may work on a customer can put one on or take it off.

- One name is one label, whatever its capitals and spaces, archived ones included. A lock for each business keeps two people from taking the same name at once. The database has no rule for it, so that an old backup can always be restored.
- A label that was taken off keeps its row with the time. A restore of one business then does not put it back.
- An archived label leaves the customers, lists, files and the API, and returns to everyone who had it. Saved views and saved broadcasts hold the label's id, so a new name or an archive does not change whom they find.
- A tap on a label does not count as an edit of the customer's details, so it never blocks a colleague who has the form open. Client programs hear `contact.changed`.
- A file may add a label only if the person who imports it may add labels. The preview names it first.
- Nothing about money, stages or reports reads a label.
- The colour goes through `accentTokens` in `src/accent.ts`, which finds a readable shade for each theme. The name is always beside it.

### One person, one profile

`src/merges.ts` finds, compares, merges and separates profiles. A suggestion needs a phone or an email that both hold and at least one has verified, or an account the website reported for one that another holds. `same_number` compares digits and knows the country code. A name is never read for it, and nothing merges by itself.

- The older profile stays. The other keeps its row, with `contacts.merged_into` naming the survivor, and every read of its id answers with that one.
- A merge is one transaction. It locks conversations, then `contact_sources`, then contacts, in the order in which an arriving message takes them.
- `contact_merges.moved` holds the ids that moved and every changed row before and after. Undo puts a value back only if nobody changed it since. Merges of one person come apart latest first.
- `conversations.source_person` says who wrote on the channel, so chats that began after a merge go back with the right person.
- `follow_merge` is a trigger. A write that still names the merged profile lands on the survivor.
- Consent stays with its conversation. A refusal in any of them stops automatic messages in all. A yes counts only for the number or address that gave it.
- `contact_pairs` remembers what the website claimed and what a person called two people.
- Erasing the person erases every profile that was merged into it.
- A backup may still hold a merge that was undone later. A restore takes it apart again with the same code as undo, so nobody gets back details of the other person. After the loss of the whole server, the notes about erasures tell which merges had been undone: an erasure notes every profile of one person.
- The client API and the customer export have one word for marketing. A refusal in any chat comes before every yes.

### What items are like, and which suit a customer

A business describes its items with its own attributes in `product_attributes`. They are made, renamed, ordered and archived by the same code as customer fields (`define` in `src/custom-fields.ts`), so keys and choice values never change here either. The values are on the item in `products.attributes`, by the id of the attribute, beside how long the item lasts (`valid_for`) and its approved links. A choice is a list, because one item can suit several.

The product form, the catalogue file, the website and the client API all write through `src/product-attributes.ts`. `site_sets` names what the website filled in, and nobody can change that here. A detail of the website that does not fit keeps the earlier value and opens a report, so it never takes a price away. Each change makes a new product version, which AI evidence cites.

An attribute can be matched with a customer field, and the business says what follows:

| Matched with a field | It matters | What it does |
| --- | --- | --- |
| Yes | Yes | An item that does not match is ruled out. If the customer's value is missing, it is worth asking for |
| Yes | No | A match only puts the item higher |
| No | Yes | It is pointed out when the items that are left differ in it |
| No | No | It describes the item |

One customer date can be the day a purchase has to last until (`custom_fields.must_cover`). An item that would end before it if bought today is ruled out. A date that has passed is asked for again.

`recommend` in `src/recommend.ts` is a pure function that does the comparing. It answers which items suit, which are not certain, which are ruled out, what to ask the customer and the reason for each. It never guesses: a missing value makes an item uncertain, not suitable. The offer form shows its answer, and staff may still choose any item that is on sale.

Before text goes to an AI provider, `src/ai/text.ts` hides phone and card numbers but leaves real calendar dates, so a customer's date can still be matched.

A business can also link its own OpenCode Console account under **Settings → AI** (see [OPENCODE.md](OPENCODE.md)). One row per workspace and provider lives in `linked_accounts`, with its credential sealed under `linked:<workspace>:<id>`. `linked_account_models` caches the models the account can use today, `linked_usage` records one row per call with OpenCode's cost, list cost, Go allowance and billing source, and `ai_feature_settings` gives each of the eight AI features its on/off, pool (`provision` or `opencode`), model and (for reply checks) mode. `src/ai/features.ts` decides whether a feature can run now; `src/ai/gateway.ts` asks the chosen pool, and on an outage or quota refusal may retry once through the provision pool when the workspace's `ai_linked_settings.fallback` is on. Legacy `ai_settings.drafts`, `voice` and `checks` columns remain as mirrors for older screens and are kept in step by a trigger and by `syncMirrors` in `src/ai/feature-settings.ts`. The queue functions for reply checks and voice transcripts read the feature rows directly. `ai_calibrations` can name a linked account and model instead of a provision service.

### What WhatsApp messages cost

1. A database trigger writes one row in `message_charges` when an outgoing WhatsApp message first becomes delivered or read. The message is the key, so a repeated report adds nothing. The row holds the number, the country of the customer's phone, the kind and why it was free. It holds no price.
2. Costs are worked out when they are read, from the dated price list and the free replies of that month (`src/charges/tally.ts`). A price entered late therefore corrects the months behind it. Prices are millionths of one unit of their currency. Amounts in two currencies are never added.
3. `decide` asks `spendingStops` after every other rule has said yes, so the switch and the limit hold for automatic follow-ups, planned messages and broadcasts. A reply never comes there. Follow-ups that have left without a report of delivery count towards the limit for three days. One that is held back looks again every hour and becomes a task three days after its time, like any other late follow-up. A broadcast or a survey is dropped.
4. A replaced price list never changes a settled invoice, because it keeps the figures it was settled with.

A reply that no person wrote goes through `queueReply` in `src/outbox.ts`. It waits four seconds, and another one that follows in that time joins it. The database lets the app change the words of such a waiting reply and of no other message.

## Shifts and attendance

A business switches shifts on in `workspaces.attendance_policy`. While they are off, no screen names them and nothing is written. Signing in and starting a shift are two things. `src/attendance.ts` holds every write, and no action takes a time from the browser except a correction.

`attendance_events` is a log that the app may only add to: sign-in, sign-out, shifts, breaks, busy, available, connection lost and back. An index allows one open shift for each person, so two devices share it. `summarize` in `src/attendance-math.mjs` turns those events into hours. It takes off breaks, lists time without a connection apart, and calculates with instants, so midnight and a clock change need no special case. The browser runs the same function to count on.

During a shift each open screen says about once a minute that it is there and whether it was used. Uses that lie within the idle limit join into one span in `activity_spans`, over all devices of a person. Their sum is the estimate of active time. It never touches the hours.

The worker marks a shift as left open after the number of hours that the business chose. It then ends nothing and guesses nothing. The person asks for a correction, and somebody who leads them decides, with a reason. `attendance_corrections` keeps both sets of times. Ending a shift writes a row to `report_snapshots` with the totals and the settings of that moment. An approved correction adds a row beside it. The app has no right to change or delete either one.

After midnight on the clock of each business the worker saves the day that ended as one more row of `report_snapshots`. `report_days_due()` names each missing day of the last month, the job `day.save` counts one of them and is tried again if it fails, and a unique index lets each day be saved once. A saved report holds the waits, orders and shifts it counted by their ids, the targets of that day and the settings, and no name or word of a customer. `src/reports/saved.ts` counts the same stretch of time again when somebody opens it and sets the two side by side, with the refunds, new owners and corrected hours that made the difference.

`src/reports/work.ts` decides what a wait, a deal and their owner are. The team report, a person's results, the saved reports and every list behind a figure read the same rows, so a figure and its list cannot differ. A wait belongs to whoever replied, or else to whoever had the chat when it ended. Somebody keeps the work they did after a chat moved on. The list then counts it without the customer's name, a link or a word, because that person may not open the chat any more.

## Comments

Chatwoot cannot carry comments, so this app reads and answers them itself through Meta's official API. This is the only place where it writes to a person without Chatwoot.

- Comments arrive through the same signed receiver as Meta's other events (`src/meta-events.ts`). They have their own tables and screen. A comment never makes a chat, never opens a reply window, and counts in no report about chats.
- Every answer, hiding and deletion is a row in `comment_actions` with a job. The worker marks it as being sent before it calls Meta, and saves the result after. When it finds such a mark without a result, it reads the answers under the comment on Meta's side first. An answer that stands there is settled, never sent again. What cannot be cleared up is shown as not clear, and a person decides.
- The database allows one automatic answer and one private answer for each comment, whatever number of events arrive.
- An automatic answer needs exactly one approved topic that fits, a comment under 24 hours old, and a thread that nobody has touched here or on Meta's pages. All of it is checked again just before sending. A price is filled in from the current offer at that moment, and without one nothing is sent.
- The key for a Page is sealed with the vault, bound to its business and channel, and never leaves the server.

## Live updates

Triggers announce the names of changed records with `NOTIFY`. Each open screen holds one stream at `/api/live`, and each change passes through that person's own access rules before its ID is sent. The screen then loads the record as usual. Losing access ends the stream at once, and the database deletes that person's sign-in sessions in the same step.

One change reaches many people, so the server checks all of a business's open screens in one query and holds one database connection for the whole stream. A screen that hears of a message first loads only the counts, the list and the open chat. It loads everything else a few seconds later, at most once in ten seconds, and each screen waits a different short time so they do not all ask together.

The server sends a beat every 20 seconds. A screen that hears nothing for 50 seconds, or loses the stream, says that it is reconnecting and tries again with growing pauses of up to 30 seconds. Once connected again, it loads what it missed. Each message is one row with its own ID, so it can show only once. If the server itself loses its line to the database, it ends every stream and takes no new one until it can hear again, so no screen says that all is well while nothing reaches it.

### Message delay

The clock starts when this server receives a customer's message and stops when an open, visible and online screen shows it. The screen reports the message ID and how long ago it showed it. The first report counts, and only messages that arrived while the screen was open are reported, so an old chat opened today measures nothing. The service console shows the middle value (p50) and the value that 95 in 100 stay under (p95) for one day and seven days. It shows apart from them how long messages took from the message server to here, and how many only the regular check found.

A proxy in front of the app must not buffer `/api/live`. The response says so with `X-Accel-Buffering: no`.

## Notifications on phones

`src/notice-kinds.ts` is the one list of what a person can be told. Each notice is a row in `notifications`. A trigger on that table queues one job for each device of that person and chat, so every kind reaches phones without code of its own. A second notice about the same chat moves the waiting job and does not add one.

The job asks everything again when it runs: the device, the person's place in the business, whether they may open the chat, whether the notice is still unread, their quiet hours, and whether the chat is open in front of them. Then it sends through `web-push`. An answer of 404 or 410 removes the device.

A device belongs to one person and one sign-in. The database removes it when that sign-in ends early, when the password changes or when a membership is revoked. Its address is encrypted with the same keys as clients' connections.

`public/sw.js` shows the notification and opens the chat. It stores no page and no answer of the server, so a new version shows at once. The address names the business, and the app switches to it, after a sign-in if one is needed.

## Background jobs

`jobs` holds work that must happen after a change, such as an invitation email or a message account. A job is written in the same transaction as the change, so a rolled back change leaves no job. It carries identifiers only, and the worker reloads the row under that workspace's own scope. Businesses take turns, so one busy client cannot hold up the others. A failing job waits longer each time and stops after eight tries, where the service console shows it with a retry button.

The approved plan named pg-boss for this. Its tables have no row security for each client, and the embedded test database cannot run it, so the queue is one table of our own under the same forced row security as the rest.

## Clients, operators and addresses

The operator console reads through database functions owned by a role that can see counts, states and names, and no message or customer columns. Support access is a row in `support_grants`. Row security treats it as a membership with the read-only `support` role only while the grant is approved, open and unexpired, so ending it takes effect on the next request.

A client can open the app at its own address. On that address only that client's workspace is reachable, whatever workspace the browser asks for. A custom domain serves the client only after a DNS record proves ownership, and it is checked again regularly.

Platform tokens for the message server stay in the worker and the server settings. Each client record holds only that client's own account token, encrypted.

## Internal reminders

The owner selects an IANA business time zone. Follow-up presets use that zone and the app stores UTC instants. Manually entered ambiguous or skipped times are rejected with a staff-facing error. The PostgreSQL worker reads only due job identifiers across workspaces. It processes each under its own tenant context, locks the scheduled task and records its alert in the same transaction that acknowledges the job. Concurrent workers cannot emit a second alert for the same schedule. Rescheduling replaces the pending job and resets the alert, while cancellation removes the job. The Today drill-down lists each task with its conversation. The same worker sends customer messages and raises escalations, as described under Background jobs.

## Local data

The embedded app applies pending migrations before it starts. `npm run demo:reset` moves the local data to a dated folder. For a backup, stop the app and copy `.data`. Backups, restore and alarms for a real server are in [OPERATIONS.md](OPERATIONS.md).

## What has been tried

[VERIFICATION.md](evidence/VERIFICATION.md) lists what ran and what did not. The automated checks cover six widths, both languages, both themes, the keyboard, 200% zoom, a slow line and a lost connection. They do not replace a person with a screen reader or the [five first-time users](USABILITY.md).
