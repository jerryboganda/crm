# Delivery Gate, sharing out conversations, 2026-12-26

Scoped report. Covers the settings page **Sharing out conversations**: the rules, their result in words, who would get the next one, people and subjects. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `routing-screens.spec.ts`. It works through the page as the owner and as a manager, in English with the light theme and in Arabic with the dark theme. Screenshots at 390 and 1440px were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26, R-35 | PASS | No subjects, nothing that points to a subject and nobody free each say so in words. A list that does not load says so and can be asked for again |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | The result in words follows the form before it is saved. The preview says that it uses the saved rules |
| R-32 | PASS | Native radio, checkbox, select and details. The spec changes the way of sharing with the arrow keys. Removing a subject asks first |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The lines, choices and disclosure of the app, and no new style rule |
| One accent | PASS | No new colour |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- The order of people in the preview was 5px too wide at 720px, because a name and its reason stood in one line. The reason now stands under the name.
- On a wide screen **Limit and subjects** stood at the end of each line, and its form would have opened in a narrow column. It now opens under the person, over the full width.

Found by the review and fixed:

- A channel without a name of its own was an empty choice, and saving its subject lost it. It now goes by its kind, as on the other screens.
- **Set me as busy** was only on Today. It now stands in the inbox too, looked at in both languages and themes at 390 and 1440px.
