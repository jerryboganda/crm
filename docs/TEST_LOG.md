# Log of defects, fixes and second tests

What went wrong in the work on the supplement scope, who can see that it was put right, and what nobody has tested yet. [EXECUTION_REGISTER.md](EXECUTION_REGISTER.md) has the test behind each requirement, [APPROVALS.md](APPROVALS.md) the answers of Meta and TikTok, and [DEVICE_TESTS.md](DEVICE_TESTS.md) the real phones.

**How to read it.** The date is the day of the fix. All of these were found by the builders, in reviews and in automatic tests, before any client used the release. Each fix names its commit. The second test is an automatic one, which stays in the repository and can be run again at any time. "On stand-ins" means that Meta, the message server or another service was played by a small program.

A fault in a real installation is written here too: without a name of a business or a customer, and without steps that could harm a server that has not been updated.

## Defects

| Date | Part | What was wrong | Fix | Second test |
| --- | --- | --- | --- | --- |
| 2026-12-25 | Templates | A sales message could leave with a WhatsApp template of the wrong category | `f159df4` | `outreach.spec.ts`, `broadcasts.spec.ts` |
| 2026-12-25 | Access | Somebody who was removed stayed signed in until the next check | `d741db5` | `access-ends.spec.ts` |
| 2026-12-25 | Access | Owners did not hear when support made a password link | `097b0e7` | `support.spec.ts`, `links.spec.ts` |
| 2026-12-25 | Notes | A private note and a reply shared one draft | `757405e` | `drafts-and-place.spec.ts` |
| 2026-12-25 | Notes | Pressing save again after a lost answer could keep a note twice, and starting a note could lose a recording | `e963f5c` | `drafts-and-place.spec.ts` |
| 2026-12-25 | Conversations | A failed reply could be sent again in a colleague's conversation without taking it over | `6031ddf` | `ownership.spec.ts` |
| 2026-12-25 | Files | Of several files in one reply only the first reached WhatsApp | `0b04b6a` | `delivery.spec.ts`, on stand-ins |
| 2026-12-25 | Live line | Screens showed that all was well after the server had lost its line to the database | `0f3b302` | `live-line.spec.ts`, `postgres.spec.ts` |
| 2026-12-25 | Businesses | A reload threw people with two businesses into their first one | `82097a7` | `phone-app.spec.ts` |
| 2026-12-25 | Rights | A file made with wider rights stayed open after the person's rights had shrunk | `f8a2d27` | `access-ends.spec.ts`, `roles.spec.ts` |
| 2026-12-25 | Message costs | Reminders about invoices ended after one of several numbers was settled, and prices above 1,000 were refused | `be5563e` | `message-charges.spec.ts`, `message-invoices.spec.ts` |
| 2026-12-25 | Customer files | A corrected file and a saved audience could mean something else than what people read | `0e52e3d` | `custom-fields.spec.ts` |
| 2026-12-25 | Meta | Late news from Meta could end a connection that had been renewed since | `4d46d47` | `meta-review.spec.ts`, on stand-ins |
| 2026-12-25 | Upgrade | The profession field of older businesses got an ID that the app refused | `0fbf1fc` | `custom-fields.spec.ts` |
| 2026-12-25 | Notices | Tasks and notices went to people who could no longer open the conversation | `7214c1b` | `hand-over.spec.ts`, `team-scope.spec.ts` |
| 2026-12-25 | Message costs | A delivery found late counted in the wrong month | `08cc593` | `message-charges.spec.ts` |
| 2026-12-25 | Database | Removals, payments and messages could block each other | `7949b05` | `postgres.spec.ts` |
| 2026-12-25 | Shaky lines | A saved change was called a failure because the look at the result had failed | `8f588c7` | `shaky-line.spec.ts` |
| 2026-12-25 | Email | An automatic letter counted as an answer of a customer | `c196ac6` | `email.spec.ts` |
| 2026-12-25 | Agent profile | An owner on an old screen could publish over a colleague's words | `b224653` | `agent-profile.spec.ts` |
| 2026-12-25 | Conversation | Somebody who scrolled up was moved when the screen was drawn again | `ded1162` | `drafts-and-place.spec.ts` |
| 2026-12-25 | Labels | Some archived labels could never come back | `dddceb5` | `labels.spec.ts` |
| 2026-12-25 | Speed | Waiting time for a whole business took longer than the limit of 12 seconds with 200,000 messages | `b992451` | `transfers.spec.ts`. The speed itself was measured once by hand |
| 2026-12-25 | Shifts | Two managers could approve overlapping hours at the same time | `01f5d60` | `attendance.spec.ts`, `postgres.spec.ts` |
| 2026-12-25 | Deals | Three cases in which two people who changed one deal blocked each other | `9ce0e20` | `postgres.spec.ts`, `deals.spec.ts` |
| 2026-12-25 | Broadcasts | Labels could widen a broadcast that had already been approved | `a03f02e` | `labels.spec.ts`, `upgrade.spec.ts` |
| 2026-12-25 | Approved answers | Retiring a planned version also retired the one in use | `7f9dd0f` | `knowledge.spec.ts` |
| 2026-12-25 | Cases | Closing the last two cases of a customer at once kept their messages held | `9c8576c` | `postgres.spec.ts` |
| 2026-12-25 | Removal | Removing a customer left a payment reference behind | `d2e8d4b` | `payment-claims.spec.ts`, `cases.spec.ts` |
| 2026-12-26 | Channels | A number that paused after a change of phone looked connected | `b94aff6` | `channel-checks.spec.ts`, on stand-ins |
| 2026-12-26 | Reply times | A reply that was refused and sent again counted only to its first try | `2c8b9b1` | `reply-times.spec.ts` |
| 2026-12-26 | Merged profiles | A return from a backup could undo that two profiles had been separated | `293ebff` | `merges.spec.ts`, `restore.spec.ts`, `server-loss.spec.ts` |
| 2026-12-26 | Sharing out | A forgotten open tab kept waiting customers with somebody who was away | `9d798bb` | `routing.spec.ts` |
| 2026-12-26 | Comments | An unclear automatic answer could be tried again after a person had taken over | `d699bb9` | `comments.spec.ts`, on stand-ins |
| 2026-12-26 | Plans | Agreeing to a plan twice made two periods | `eb2152e` | `operator.spec.ts` |
| 2026-12-26 | Agent | Asking twice for one item could make a second order | `652a9e8` | `agent.spec.ts`, on stand-ins |
| 2026-12-26 | Reminders | Nobody heard when a promised message was not delivered | `d93ccfe` | `agreed-followup.spec.ts`, `reminder-rules.spec.ts` |
| 2026-12-26 | Exports | Words that somebody had searched for stayed with the finished file | `e2a4b75` | `exports.spec.ts` |
| 2026-12-26 | Agent | An agreed time could be confirmed that the customer had not named | `d49d7b6` | `agent-selling.spec.ts`, on stand-ins |
| 2026-12-26 | Reports to Meta | A no to reports for adverts also stopped agreed follow-ups | `42e903c` | `conversions.spec.ts`, on stand-ins |
| 2026-12-26 | Ad costs | A slow or broken answer could be taken for a day without costs | `6c3423e` | `ad-spend.spec.ts`, on stand-ins |
| 2026-12-26 | Phone | A long reply ran on behind Send | `6e056a2` | `phone-screens.spec.ts`. A real phone is open |
| 2026-12-26 | Agent test | The price of another item passed as right | `b360763` | `agent-tests.spec.ts` |
| 2026-12-26 | Alerts | One letter that could not leave stopped the others, and silence counted as repaired | `986ae47` | `alerts.spec.ts` |
| 2026-12-26 | Broadcasts | Pressing save again after a lost answer made a second broadcast | `a2d7eb7` | `broadcasts.spec.ts` |
| 2026-12-26 | Giving work | Work could be given to people who could not open the conversation | `a2d7eb7` | `tasks.spec.ts`, `team-scope.spec.ts` |
| 2026-12-26 | Arabic | Marks such as "off shift" stood on the wrong side of a Latin name | `816480b` | `give-screens.spec.ts` |
| 2026-12-26 | Customer page | A long link ran out of the page on a narrow phone | `3cdf0d6` | No test of its own. The sweep of every page at 360 pixels in `phone-screens.spec.ts` came later |
| 2026-12-26 | Notices of licences | They left out two programs that the server runs, the typeface and one library, and the keeper carried no notices | `34be4fc` | `notices.spec.ts` |
| 2026-12-26 | Notices of licences | The parts of `libvips` that the server loads bring no licence text, and the page said that they did | `270378a` | `notices.spec.ts` |
| 2026-12-26 | Guides | The guides for owners and admins told people to press a heading, and the training needed a colleague who had just been removed | `270378a` | `guides.spec.ts` for the heading. The order of the steps was read, not tested |
| 2026-12-26 | Test of a lost server | It failed when another test had left a note of an erasure in the shared file store | `270378a` | `server-loss.spec.ts`, together with the others |

## The last second test

On 26 December 2026 the named tests that need no browser ran again together at `270378a`, on the built-in database and with stand-ins: 594 passed and 2 were left out, one because it needs a running server and one because it needs real PostgreSQL. In the run before it two had failed: the test of a lost server, which is in the table above, and one test of alerts that ran out of time on a busy computer and passed when repeated without a change. The named tests of screens ran in Chromium: 63 passed and 3 were left out, two because they need real PostgreSQL and one because it needs a real push service. On PostgreSQL only `postgres.spec.ts` ran, at `34be4fc`: 21 passed. The whole of `npm test` and of `npm run test:postgres` was not part of it. The checks in `.github/workflows` are set to run both on each change.

## Not tested yet

| What | Who can do it |
| --- | --- |
| A real WhatsApp number, Page, Instagram account, mailbox and Telegram bot | Owner, with the live check of each channel |
| A real advert that opens a conversation, and a real ad account and dataset | Owner, with somebody who runs adverts |
| A real AI service, in both languages, on the fifty test conversations | Owner, and a person who speaks both languages |
| The present version in containers, with its backup programs. An earlier version ran there, see [the record](evidence/VERIFICATION.md) | Operator |
| A backup in a store outside the server | Operator |
| Installation in containers on a new server by somebody other than the builder | Operator |
| Real phones and Safari | [DEVICE_TESTS.md](DEVICE_TESTS.md) |
| Five people who are new to it | [USABILITY.md](USABILITY.md) |
| Many people at the same time | A report of the load test is kept in this folder as LOAD_TEST.md once that work is merged |
| A real card account and a real payment page of a client | Owner |

## New entries

| Date | Found by, on what | What was wrong | Fix and version | Second test, by whom, date | State |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
