# Delivery Gate, the agent test, 2026-12-26

Scoped report. Covers the Agent test page in the settings, its link under the topics, and the question before a new profile is published. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `agent-test-screens.spec.ts`. The spec walks an owner through a business with nothing set up, a whole run, the verdicts, a second run that is stopped, and a conversation of their own, in English and in Arabic, and saves each screen in both themes. The screens were then looked at in both languages and both themes at 360 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at any width of the walk, with long answers and Arabic in an English page |
| R-24, R-26, R-35 | PASS | The walk opens what is missing, starts, reads, marks, stops, edits and restores. Each step checks what changed |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation |
| R-27 | PASS | Never tested, not ready, playing, stopped, broken, left to read, passed and failed each have their own words. A page that does not load says so and tries again |
| R-32 | PASS | Native fields, buttons and details. A verdict is given with the keyboard alone |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Buttons, links and summaries measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration, and no ring for the score |
| R-11, R-14 | PASS | The bubbles of the inbox and the lines of the settings, as they were |
| One accent | PASS | Only a pass has the green surface. A wrong answer says so in words as well as in red |
| R-19 | PASS | Nothing new moves. The count of played conversations changes in place |

Found by this gate and fixed:

- The result named the address of the AI service beside the model. It names the model only.
- "Test again" was the loudest button while conversations were still to be read, and it would have thrown the reading away. It is a quiet button until the result stands.
- The Arabic page mixed Arabic-Indic digits in two sentences with the digits used everywhere else.
- A manager of one team had buttons that the server refuses. The page says who may change it, and the buttons are gone.

- An unread result could not be read any more once a later test was stopped. It can be judged under the earlier tests.
- The page named 80 replies as the price of a test. A run asks about 50 times.

Added later the same day, with its own step in the walk and looked at in both languages and both themes: the kind of case, the summary for the next person, what is left of an agreed time, and the expectations that belong to them.

Decided while building:

- What a person has to read comes first and all other conversations are folded, because reading is the only work on this page.
- The summary for the next person is folded under each handover, because most of it stands in the conversation above. The kind of case and what is left of an agreed time stand open in one line each.
- The original of a conversation stays available after an edit, so nobody has to fear trying their own words.
