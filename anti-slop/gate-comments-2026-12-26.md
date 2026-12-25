# Delivery Gate, comments, 2026-12-26

Scoped report. Covers the Comments page with its list and filters, one comment with its answers, the box to answer in public or in private, the Comments page in the settings with the automatic answers and the two tables, and the ways there on a phone. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `live-comments.spec.ts`, which goes through every step in English with the light theme and in Arabic with the dark theme. The empty list, the settings, an open comment and a refused answer were looked at in both at 390 and 1440px. A second run had the themes swapped.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. The two wide tables scroll inside their own region |
| R-24, R-26, R-35 | PASS | Every control works. Loading, nothing to answer, no comments yet, nothing found, failed and no Page connected each have their own words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A refusal names its reason and the missing permission, keeps the text, and links to Meta's own page. Deleting and erasing ask first and say what cannot be undone |
| R-32 | PASS | Native buttons, radios, selects and details. Ctrl and Enter sends, as in a chat. Using a suggestion or an old text puts the focus in the box |
| R-34 | PASS | Both themes and both directions |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | One line icon in the set that exists. No gradient or shadow |
| R-11, R-14 | PASS | The page uses the inbox's own rows, bubbles and box. No new cards or radii |
| One accent | PASS | Saffron marks what waits, as in the inbox. A stuck answer has words beside its red line |
| R-19 | PASS | No new motion |
| R-17, R-36 | PASS | Counts come from the records. The tables show the list that the code uses, and a test compares it with the document |

Found by this gate and fixed:

- The buttons under a comment touched the line with its time. They now stand apart.
- On a phone the two ways to answer stood under each other and left little room for the comment. They now stand side by side.
- On a phone the names of permissions broke in the middle of a word. Each now has its own line.
- Hiding a comment took it off the list of those that wait, although nobody had answered it. It now waits until somebody answers it or marks it as answered.
- A comment that came in while somebody wrote took over the answer box: the words would have gone to another person, and a private answer turned public. The words now keep their comment and their audience, also through a reload.
- A failed private answer came back as a public one with "Use this text again". It now stays private.
- A comment with only a picture was an empty bubble. It now says so.
- A topic did not show which words and places it answers, so a manager approved it without seeing them.

The second pass looked at each screen in both languages, in both themes, at 360, 390 and 1440px.
