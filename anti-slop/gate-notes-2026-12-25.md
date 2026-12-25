# Delivery Gate, private notes and keeping one's place, 2026-12-25

Scoped report. Covers the private note side of the message box, and the way a conversation and the inbox list return to where a person stopped. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `drafts-and-place.spec.ts`. The spec measures the note box in Arabic with the dark theme and in English with the light theme. The note, the refused file, the recording and the kept draft were then looked at in both languages and both themes at 360 and 1280px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-24, R-26, R-35 | PASS | In a note, the controls that belong to a reply are not shown. A pasted or dropped file is refused in words and the note stays |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | The refusal says what a note holds and how to add the file to the reply. A draft that is out of sight is mentioned where it can be opened |
| R-32 | PASS | Native checkbox, textarea and buttons. The spec saves a note and returns to the reply by keyboard |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Existing radii. The box keeps its place and size, and only its colour and top edge change |
| One accent | PASS | Saffron already marks a note in the thread. Its box now matches, and green is left to what a customer receives |
| R-19 | PASS | No new motion. A conversation and a list open at the kept place without a visible scroll |

Found by this gate and fixed:

- A line beside the save button broke the button over two lines in a narrow column. The line now stands above, with the reminder about the other draft.
- The Arabic save button still broke over two lines at 1440px. A button that stands alone may now use the whole row.
- Turning on Private note during a recording threw the recording away without a word. The person is now asked to attach or discard it first.
- The refusal of a file stayed on screen after Private note was turned off. It now goes with that step.
