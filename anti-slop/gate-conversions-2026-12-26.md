# Delivery Gate, sales reported to Meta, 2026-12-26

Scoped report. Covers the settings page **Sales reported to Meta** with its form, its statement of who reports which sale and its log, the new step in the evidence of an order, and the third purpose under consent. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-conversions.spec.ts`. The spec walks an owner from an empty page to a sent, a skipped, an unanswered and a refused sale, in Arabic with the dark theme and in English with the light theme. Screens were then looked at at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | `checkScreen` finds no overflow from 360 to 1440px |
| R-24, R-26, R-35 | PASS | The walk saves, switches on, sends a test event, filters, settles, replaces the token and removes the connection. Each step checks what changed |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation |
| R-27 | PASS | Not connected, switched off, no sale yet, nothing under this filter and a failed load each have their own sentence |
| R-32 | PASS | Native fields, buttons and details. An unanswered sale is settled with the Enter key |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | `checkScreen` measures the targets |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | The lists, choices and facts of the other settings pages, no new component |
| One accent | PASS | Only a refusal, an open question and the test code stand in the warning colour |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- The help of each checkbox ran straight on after its label. They are choices now, as under AI help.

Decided while building:

- The page says in words who reports website and chat sales, above the choices that decide it.
- A sale that was not sent is no warning. Its reason stands beside it in plain words.
- The token field stays empty after saving and says that the stored one is kept.

Found by the second look and fixed:

- A replaced token stayed in its field after saving. The form is drawn anew after each save.
- The log promised every sale since the switch, also when reporting had been off in between. Its sentence now says what it holds.
- The choice about contact details did not say for which sales it matters.
- Both languages were looked at in both themes, and the step in the evidence of an order at 390 and 1440px.
