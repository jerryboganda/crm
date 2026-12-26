# Delivery Gate, inbox, conversation and tasks, 2026-12-26

Scoped report. Covers the list of conversations with its reasons and waiting times, the top of a conversation with **Summary**, **Follow-up** and **Take this conversation**, the page **Tasks**, the bar at the bottom of a phone, and every table of figures on a phone. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `phone-screens.spec.ts`. It works through the screens in English with the light theme and in Arabic with the dark theme. The screenshots at 390, 1100, 1366 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | One test opens every page of the app at 360px in both languages, unfolds what is folded, and finds nothing that scrolls sideways. The new screens have no overflow at 360, 390, 720, 768, 1100, 1280, 1366 and 1440px |
| R-24, R-26, R-35 | PASS | The spec takes a conversation, opens the summary and the profile, plans a follow-up, writes a note, completes a task, stores and opens a view, and searches by order number. Each does what it says |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Tasks and the list say when they load, when they could not load and when nothing is there. The summary says when there is no offer or note |
| R-32 | PASS | Native links, buttons, selects and details. The sheet keeps the focus and closes with Escape |
| R-34 | PASS | Both themes and both directions |
| R-38 | PASS | Each count comes from the same query as the list it opens |
| R-39 | PASS | Targets measure at least 44px. A stacked table keeps its roles, so a screen reader still hears rows and columns |
| R-01, R-04, R-07, R-10 | PASS | One new icon, a list, for Tasks. It is drawn like the others. No gradient, shadow or decoration |
| R-11, R-14 | PASS | The reasons use the look of the tags the app has. The sheet and the follow-up form are the existing ones |
| One accent | PASS | No new colour |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- With the keyboard open, the reply box was pushed out of its own frame by what stands above it. Send now stays at the lower edge and the box is in view.
- At 1100px Send was cut off under the thread, because the actions took two lines.
- Six tables of figures were up to three times as wide as a phone.
- On a phone, sorting a stacked table was a pile of headings with space between them. They stand in one line now.
- In Arabic the name of an opportunity in the summary stood at the wrong side.
- A long reply ran on behind Send, on a phone and on a low laptop. The box now gives way, and its last line stays above Send.
- The summary showed the first offer after a second one was sent, and a payment link that had ended. It shows the newest offer and only a link that still works.
- **Tasks** did not say whose follow-up a manager was looking at. It names the person.
- Somebody who works alone and uses shifts now sees in the inbox that no shift is running.

Decided while building:

- **Private note** stays the switch beside the reply box, one tap away. A second button for it in the row of actions would do the same thing.
- The place for the assistant's state shows nothing, because no assistant answers by itself yet.
- **Overdue replies** holds only replies that are really late. A first warning is not late.

Untouched blocks (outside this edit): N/A
