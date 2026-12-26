# Delivery Gate, the agent's answers and handover, 2026-12-26

Scoped report. Covers what a conversation shows about the agent: the line that says it answers, the summary above the reply box when it passes a chat on, its section beside the conversation with the way to start it again, and the suggestion that is ready when staff open a chat. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `handover-screens.spec.ts` and `live-agent.spec.ts`. Both run in English with the light theme and in Arabic with the dark theme. The screens were looked at in both languages and both themes at 360 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px with the summary open |
| R-24, R-26, R-35 | PASS | The specs fold the summary, start the agent again, and send a suggestion that was ready. Each step checks what changed. The button is absent for anybody who may not press it |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Every reason for a handover has its own words and a next step. A message of the agent that did not leave says why. A refused restart says what to do first |
| R-32 | PASS | A native details element and a native button. The summary folds and the agent starts again from the keyboard |
| R-34 | PASS | Both themes and both directions. What the customer wrote keeps its own direction |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | The summary uses the tint of the other notices, and the section looks like its neighbours |
| One accent | PASS | Saffron marks nothing new |
| R-19 | PASS | Nothing new moves |

Found by this gate and fixed:

- An English detail stood at the far side of the summary on the Arabic screen, away from its label. It now starts under the label.
- A long last message could push the reply box off a phone. The summary now takes two fifths of the height at most and scrolls.
- The next step stood last in the summary and was cut off on every width. It now comes first.
