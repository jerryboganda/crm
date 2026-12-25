# Delivery Gate, reminders by date and agreed follow-ups, 2026-12-26

Scoped report. Covers the settings page **Reminders by date**, the form **Record an agreed follow-up** and the planned messages in a chat, and the last day of access on an order. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `reminder-screens.spec.ts`. It works through all three as the owner, in English with the light theme and in Arabic with the dark theme. Screenshots at 360, 390, 1280 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px, and none in the customer sheet at 360px |
| R-24, R-26, R-35 | PASS | No reminders, no date to count from and nobody to reach each say so in words. A list that does not load says so and can be asked for again |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A reminder cannot be turned on before its preview was seen. An agreed follow-up shows weekday, date, time, zone and message before it is saved |
| R-32 | PASS | Native inputs, selects, checkboxes and details with visible labels. The spec asks for the preview with the keyboard. Removing a reminder asks first |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px, also in the sheet |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The sections, lines and preview panel of the app, and one new style rule for the space under the name of a group |
| One accent | PASS | No new colour, and one filled button in each form |
| R-19 | PASS | The preview arrives with the motion that the follow-up preview has |

Found by this gate and fixed:

- An English message quoted inside an Arabic sentence put its question mark on the wrong side. Quoted words now keep their own direction.
- The Arabic words for a step joined "two days" to a preposition in the wrong case. The length now stands after a colon.
- The preview said twice that a step leaves a task. It now says it once.
- The steps ran into each other. A line now separates them.
- The name of the first step sat right on its fields. It now has space below it, from one new style rule.
- In Arabic a reminder was called by the words for a follow-up. It now has its own.
- A customer who agreed in a voice note could not be recorded. Voice notes are now among the messages to choose from.

Untouched blocks (outside this edit): N/A
