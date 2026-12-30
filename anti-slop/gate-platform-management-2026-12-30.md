# Delivery Gate, platform management, 2026-12-30

Full report for seven new screens: **Approvals and payments**, **Client delivery**, **Connected assistants** and **Rules and costs** in the service console, the assistant sign-in page (`/connect/assistant`), the client's acceptance page (`/accept`) and **Starter content** in an owner's settings. It also covers the console as an operator without an authenticator sees it, which shows only the setup. Mode: during.

Reading this as: work screens for the one person who runs the service, and two short pages for a client, in the violet language of `DESIGN.md`, dial ENERGY 3 / RHYTHM 2 / MOTION 3 with work screens sharing one grid.

Evidence comes from `management-screens.spec.ts` (English with the light theme and Arabic with the dark theme, eight widths, WCAG 2.2 AA with axe, keyboard approval and acceptance) and `management-controls.spec.ts` (every other control, pressed). The authenticator screen is checked by `auth-verified.spec.ts` at the same widths and with axe, and by `links.spec.ts` in both languages. Screenshots at 390 and 1440px were looked at.

## Hard Gate

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the words, screens, documents, server code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1100, 1280, 1366 and 1440px, nothing scrolls sideways at 360px |
| R-17, R-18, R-38 | PASS | Every figure is a stored record or worked out from stored plans and costs. A cost that is a guess says **Estimate** |
| R-23 | PASS | No new logo, avatar or picture. Icons are from the set in use |
| R-24 | PASS | Four new console entries and one settings entry, each a real page |
| R-25 | PASS | axe reports no violation at 390 and 1440px in both themes |
| R-26 | PASS | Listed under click-through. The card payment page button shows only where card payments are set up, and its action is covered by `T04` with a stand-in provider |
| R-27 | PASS | Each list has a loading, an empty and a failed state. A refusal is said in words, and a test keeps every code worded in both languages |
| R-28 | PASS | No question block |
| R-32 | PASS | Native fields, buttons and details. The spec approves a change and accepts terms with Tab, Enter and Space, and checks that focus can be seen |
| R-33 | PASS | Source only. `docs/platform/openapi.json` is generated output and a test compares it with the server |
| R-34 | PASS | Both themes and both directions |
| R-35 | PASS | Click-through below, no console errors |
| R-36 | PASS | The record says it checks out only after its chain was checked. The receipt says it is a test record outside production |
| R-37 | PASS | `DESIGN.md` |
| R-39 | PASS | Targets at least 44px, every field has a visible label, native elements throughout |
| R-40 | PASS | No picture, video or outside script. Speed was not measured |

## Purpose-Gate

| Rule | Result | Evidence |
| --- | --- | --- |
| R-01 | PASS | No gradient, glow or new colour |
| R-04 | PASS | Shield for changes by programs, plug for connections, coins for money, clock for waiting work, route for steps |
| R-06 | PASS | The app's typeface. Identifiers are set apart so that they can be compared character by character |
| R-07, R-10, R-12, R-13 | PASS | No pattern, blur, shadow or glow added |
| R-08, R-09 | PASS | No arrow and no badge added. A state line marks a real state |
| R-14 | PASS | Records are lines in one list, not cards |
| R-19 | PASS | No new motion |
| R-22 | PASS | No illustration added |

## Liveliness

| Item | Result | Evidence |
| --- | --- | --- |
| Dials declared and followed | PASS | See the reading above. Work screens share the console grid |
| One focal point | PASS | The one decision in view carries the filled button: approve, accept, allow |
| Whitespace as structure | PASS | One panel for each job, with the console's spacing |
| One accent | PASS | Violet for the action. Saffron only on the secret that is shown once and on waiting work |
| Identity motif | PASS | The strand in empty states and the icon tile on panel heads |

## Craftsmanship and quality locks

| Item | Result | Evidence |
| --- | --- | --- |
| C-1 | PASS | Each panel answers one question of the person who decides |
| C-2 | PASS | See R-26 |
| C-3 | PASS | No section without records or an action |
| C-4 | PASS | States, themes, widths and keyboard above |
| C-5 | PASS | See R-17 and R-36 |
| R-05 | PASS | Console frame and panels. No template sections |
| R-11 | PASS | The radii of the app |
| R-15 | PASS | Buttons name the act: **Approve**, **Save for a second check**, **Stop everything** |
| R-16 | PASS | No buzzword |
| R-20 to R-21, R-29 to R-31 | PASS | The product's own palette and theme switch. The order of each page follows the work: what waits, then the record |

## Click-through

| Screen | Pressed, and what happened |
| --- | --- |
| Connected assistants | Add, change rights, new secret, stop one, start it, remove, stop everything, lift the stop, read only, allow changes, filter the record, older entries |
| Approvals and payments | Add and remove a contact, prepare a change, approve, decline, withdraw, make a terms link, record a written yes, cancel an order, record a payment, refuse it, confirm it, refund, try again, close, confirm a hand-over, mark a card event reviewed |
| Client delivery | Choose a business, record a check, set a step aside and ask for it again, save details, make a handover link, record a written yes, print the receipt, save, offer and remove a template |
| Rules and costs | Save and confirm the rules, save the settings, add a currency ceiling, save and remove a cost, read the cost and margin of a client |
| Console without an authenticator | Only the setup is offered; after it, the console opens |
| Assistant sign-in | Allow, refuse |
| Acceptance page | Accept the terms, accept the handover |
| Starter content | Add the chosen parts, refuse an offer |

## Found by this gate and fixed

- The console asked for a payment source that the server never stores, so **Confirm received** and **Refuse** did not appear and an unchecked receipt read **Checked**.
- About twenty refusals and states had no words and would have shown a general failure or a key. The record showed action codes in English. A test now keeps every one of them worded in both languages.
- The starter content action had no words in the owner's activity log.
- An answer that arrived late could replace a newer one and leave the delivery page loading.
- The record squeezed its dates into a narrow column and cut off the outcome.
- A closed operation still offered to close it, a checked payment showed a date without saying what it was, and the list of cost bases was cut off.
- A delivered order that was later refunded was listed as **Unpaid**.
- A plan change did not say what the new plan includes or what further use would cost, and said **Channels: no limit** where a limit still applied.
- There was no cost and margin report for each client.
- The console could be opened without an authenticator.
- A trial's receipt did not say when the trial ends.
