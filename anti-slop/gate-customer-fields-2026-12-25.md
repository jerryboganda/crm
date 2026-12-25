# Delivery Gate, customer fields and the customer's time zone, 2026-12-25

Scoped report. Covers the Customer fields page with its form and its file import, the new boxes and facts in the customer card, the filters on the customer list and in the audience of a broadcast, and the customer's local time. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `field-screens.spec.ts`, which goes through every step in English with the light theme and in Arabic with the dark theme. The screens were then looked at in both at 390 and 1440px, and the phone sheet at 360px. A second look had the themes swapped, so each language was seen in both.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The form in the phone sheet fits 360px |
| R-24, R-26, R-35 | PASS | Every control works. Loading, empty, failed, nothing found and nothing to change each have their own words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A refused file lists the row, the column and what is wrong. A required or unfit box takes the focus |
| R-32 | PASS | Native inputs, selects, checkboxes, details and buttons. Moving a field keeps the focus on its button |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Fields are rows in a list, as on the other settings pages. No cards |
| One accent | PASS | Saffron is not used. The local time is muted text beside the channel |
| R-19 | PASS | No new motion |
| R-17, R-36 | PASS | Counts come from the records. A time zone is offered as a likely one, never stated as a fact until a person accepts it |

Found by this gate and fixed:

- Choices in the field form reached past a 360px screen. Each pair now stacks on a phone.
- In Arabic, a number or an English word in the customer card stood at the far edge, away from its label. It now stands beside it.
- Two dates in one filter were cut off at 1440px. A filter with a range now gets a wider column.
- Number and date ranges stood open among the folded choices in the audience form. They fold like the others and show what is set.

Found by a second look and fixed:

- The suggested time zone could be accepted while the details form stood open. Saving the form then took the zone away again. The suggestion now waits until the form is closed.
- When a field became required while a form stood open, the save was refused and the new box never showed. It now appears, and what was typed stays.
- A filter that was still on could not be seen or taken off after every field had been archived. The panel now stays while a filter is on.
- The empty choice for the time zone was cut off beside a conversation at 1280px. It is shorter.
