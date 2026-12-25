# Delivery Gate, files, time to reply and the state of the line, 2026-12-25

Full report. Covers what changes in the conversation and around it: the time left to reply, the reason under a message that did not go out, files refused when they are added, the line that says the connection is lost, and **Message delay** in the service console. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-line.spec.ts`, which uses the real app with a stand-in for the message server. Each screen was checked in Arabic with the dark theme and in English with the light theme, and the captured screens were reviewed by eye.

## Block 1: Hard Gate

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-17, R-18, R-36, R-38 | PASS | The time left comes from the customer's last message, and the server enforces the same limit. The delay figures are measured. With nothing measured, the console says so and shows no number |
| R-23 | N/A | No logo or brand mark |
| R-24 | PASS | A chat without a time limit shows no time. The file button takes several files, and each one goes out |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation |
| R-26, R-35 | PASS | The spec adds, refuses and sends files, goes offline and online, and watches a minute run out |
| R-27 | PASS | A refused file, a refused message, a lost line and an empty day each say what happened and what to do |
| R-28 | N/A | No FAQ |
| R-32 | PASS | Native `time`, `table`, headings and buttons. The line is announced through one `role="status"` that is always there |
| R-33 | PASS | Interface source and CSS were edited in source |
| R-34 | PASS | Both themes and both directions |
| R-37 | PASS | Direction was approved and written before the build |
| R-39 | PASS | Targets measure at least 44px. The table scrolls by keyboard when it is wider than the screen |
| R-40 | PASS | The console names the goal, what is measured, and what cannot be measured here |

## Block 2: Purpose-Gate

| Rule | Result | Reason |
| --- | --- | --- |
| R-01, R-13, R-10, R-12 | PASS | No gradient, glow, glass or new shadow |
| R-04 | PASS | No new icon |
| R-06 | PASS | Readex Pro in both scripts |
| R-07, R-08, R-22 | PASS | No decoration. The line is a plain sentence without a spinner or a dot |
| R-14 | PASS | No panel inside a panel. The delay tables sit on the page |
| R-19 | PASS | Nothing new moves. The line appears at once, because it reports a fault |

## Block 3: Liveliness

| Question | Result | Evidence |
| --- | --- | --- |
| Dials declared and matched | PASS | No new motion |
| Focal point | PASS | The thread keeps it. The time left is small text beside the button it concerns |
| Structural whitespace | PASS | 4px scale |
| One accent | PASS | The last hour uses the colour that already marks a chat nobody has taken. Saffron stays with the customer who waits |
| Identity motif | PASS | The delivery thread shows the state of each file |
| Design Read | PASS | First lines of `DESIGN.md` |

## Block 4: Craftsmanship and Quality Locks

| Rule | Result | Evidence |
| --- | --- | --- |
| C-1, R-31 | PASS | The rule for the line is in `DESIGN.md` under Layout |
| C-2, C-5 | PASS | See R-26 and R-17 |
| C-3, R-05 | PASS | The conversation, the reply box and the console keep their structure |
| C-4 | PASS | Screens reflow at 360px, which is narrower than a 1280px window at 200% zoom needs |
| R-11 | PASS | 6px controls, 14px panels |
| R-15, R-16 | PASS | No new button. Existing ones keep their names |

Found by this gate and fixed:

- On a phone, a notice covered the line about the lost connection. It now sits below it.
- The send button wrapped its words when the time left stood beside it.
- When the line appeared, the last message slid under the reply box. The thread now stays at its end.
- A delay of 75 seconds was shown as one minute.

A second review looked at the other two pairs as well, English in the dark theme and Arabic in the light one, at 360 and 1280px. It found and fixed:

- The reason under a message that did not go out appeared below the edge of the thread. The thread now stays at its end when a message grows.
- With several files added, the notice did not say which one was refused. The reply box now names it.
- A computer with a wrong clock showed the wrong time left and could block the reply box. The time now follows the server.
- Two Arabic headings of the delay table read like a word-for-word translation.
