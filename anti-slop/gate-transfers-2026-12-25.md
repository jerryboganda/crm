# Delivery Gate, transfers and saved replies, 2026-12-25

Scoped report. Covers the reason on **Hand over** and **Take over**, the section **Waiting time and transfers** beside a conversation, and editing a saved reply in its place. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `transfer-screens.spec.ts` and `saved-reply-screens.spec.ts`. Both work through the screens in English with the light theme and in Arabic with the dark theme. The screenshots at 360, 390, 1280 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The table with two columns, hours and an unknown part fits the sheet at 360px |
| R-24, R-26, R-35 | PASS | A chat nobody has moved and a customer who never waited each say so in words. An empty reason, a chat that moved meanwhile and a reply changed by somebody else each answer in words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px. The opened list is checked at 1280 and 360px |
| R-27 | PASS | The hint under the reason says when it is needed and who sees it. Editing a saved reply says that sent messages do not change |
| R-32 | PASS | Native select, input, textarea and details. The spec takes a chat over with Enter and opens the list by keyboard. Focus goes to the reason when it is missing |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The number table, lists and disclosure of the app. One rule was added so that an edit form fills the width of its line |
| One accent | PASS | No new colour. The reason stays a private note in saffron |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- After taking a chat over, a reply that was already started was held back until "I reviewed the latest messages" was pressed. The new message was the person's own reason. It no longer counts as something they have yet to read.
- Enter in the reason would have sent the form of the reply. It now takes the chat over.
- The section began with two bold lines, one right after the other. The one above the table is now a hint.
- A business that never closes would have read every number twice. The part in opening hours is shown only when it differs.
- The edit form of a saved reply was half as wide as its line on a large screen.
