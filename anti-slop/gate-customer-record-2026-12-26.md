# Delivery Gate, one person and one profile, 2026-12-26

Scoped report. Covers **Possibly the same person** on the list of customers, on a profile and beside a conversation, the page **Are these the same person?**, undoing a merge, and **Outreach consent** on a profile. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-merge-screens.spec.ts`. It works through the screens in English with the light theme and in Arabic with the dark theme. The screenshots at 390 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The two people stay side by side on a phone, with the name of each fact above its two values |
| R-24, R-26, R-35 | PASS | The spec follows Compare and Back, presses Merge with and without the choices, Not the same person, Suggest again, Undo merge and Escape in its dialog, Record consent and Try again. Each does what it says |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Loading, a failed load with a button, and a pair that is no longer suggested each say so. A profile that nobody resembles shows nothing, because that is the usual case |
| R-32 | PASS | Native links, radios, table and details. The spec opens the list, follows Compare and makes a choice by keyboard |
| R-34 | PASS | Both themes and both directions |
| R-38 | PASS | Every number on the page is counted from the record |
| R-39 | PASS | Targets measure at least 44px. Each choice is read out with the name of its fact |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The table, choice boxes and lists of the app |
| One accent | PASS | No new colour. Merge is the one filled button |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- The page took the layout of the landing page's comparison, because both used one class name. It has its own now.
- Merge looked like plain text beside the outlined button. It is the main button now.
- For a moment after a decision the page said that there was nothing to compare. It now shows that the customer is loading.
- Two chats on one channel could not be told apart in the list of consent. Each shows its subject or last words.
- In Arabic the plus sign of a phone number moved to its other end.
- The list of consent did not say which number a chat is with, although a yes holds for that number. It does now.
- A cut list of suggestions looked complete. It now says that there are more.
- After the refusal of an account that another customer has, the new suggestion stayed hidden until the next load.

Untouched blocks (outside this edit): N/A
