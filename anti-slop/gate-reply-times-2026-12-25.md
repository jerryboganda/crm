# Delivery Gate, reply times and warnings, 2026-12-25

Scoped report. Covers the reply target in **Working hours and escalations**, the time left at the top of a conversation, the waiting time under each reply, and the notices for a reply that is due or overdue. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `reply-screens.spec.ts`. It works through the screens in English with the light theme and in Arabic with the dark theme. Screenshots at 390 and 1440px were then looked at. No worker runs behind that spec, so it changes the server's answer to show an overdue and a late reply. `reply-alerts.spec.ts` shows that the server produces both.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26 | PASS | A chat that waits for nobody shows no timer. A reply that nobody waited for has no line. A wait outside opening hours says so in words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | The hint under the target says who is told and when |
| R-32 | PASS | Native checkbox, inputs and links. The spec ticks the choice with the space bar |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow, pill or decoration |
| R-11, R-14 | PASS | The meta line, hint, toggle and lists of the app. One rule was added, so that the waiting time starts on a line of its own |
| One accent | PASS | No new colour. Late is the signal colour that chats without an owner already use, and always comes with a word |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- A late chat would have stood in Today twice, under **For you** and under **Unanswered conversations**. It stays in the second list only, which lasts until the reply has left.
- A reply after an agent asked for a person would have called the time before that request closed hours. It now says how much opening time passed since a person was needed.
- The Arabic countdown read like an appointment. It now says that the reply has to come within that time.
- A business that never closes would have read the same time twice under each reply. The part in opening hours is shown only when it differs.
