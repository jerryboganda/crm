# Delivery Gate, email in the shared inbox, 2026-12-25

Scoped report. Covers what an email adds to the inbox: the subject in the list and above the thread, copies, quoted letters, links, a letter that came back, the copies and signature line above a reply, and the signature under **Settings → Channels**. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-email.spec.ts`. It connects a mailbox, reads a customer's letter, answers it at 360px with a file and changed copies, and receives a bounce, once in English with the light theme and once in Arabic with the dark theme. The pictures it takes were then looked at.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The message box scrolls by itself, so its own width is measured too |
| R-24, R-26, R-35 | PASS | Copies and signature show only on a chat by email, and not in a private note. **Send again** is not offered for a letter that came back, because it could not work |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px on the four screens |
| R-27 | PASS | An address that is not complete is refused in words and stays in its field. One that was typed and not yet added still gets its copy. A letter that came back says why and what helps |
| R-32 | PASS | Native summary, input, textarea and buttons. Enter in the address field adds the address and does not send the reply |
| R-34 | PASS | Both themes and both directions. Addresses keep their own direction inside Arabic lines |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient, shadow or decoration |
| R-11, R-14 | PASS | Existing radii and tokens. A copy looks like an attached file, because both can be taken off a reply |
| One accent | PASS | Saffron marks what is attached to the reply, as before. A copy that did not arrive uses the text colour of things that need somebody |
| R-19 | PASS | No new motion |

Found by this gate and fixed:

- Two copies made the message box wider than a phone, and the page did not notice because the box scrolls by itself. The line now shortens, and the spec measures the box.
- The list of copies stayed open after sending and covered the thread. It now closes when the reply leaves.
- An Arabic signature under a Latin name was set from the left. Each line now follows the direction of the page.
- The help under the signature was as heavy as its label. It is now quiet text.
- A letter that came back did not say that its copies had arrived. It now names them, and a second look at 360px in both languages found no overflow.
- A customer's letter to more than ten other people lost some of them without a word. A notice above the reply now says so.
- The subject stood closer to the edge of a phone than the line above it. Both now start at the same place.
