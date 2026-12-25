# Delivery Gate, public pages and leaving, 2026-12-25

Scoped report. Covers the privacy notice, the terms, the page about deleting data with its status page, the unsubscribe page, the operator's form for the public pages, and the notice an owner gets when Meta ends a connection. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `meta-review-screens.spec.ts`, which opens each screen in English with the light theme and in Arabic with the dark theme, and from `meta-review.spec.ts` for the words. The screenshots were then looked at in both at 390 and 1440px.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px. Long addresses and codes break inside their line |
| R-24, R-26, R-35 | PASS | Every link and button leads somewhere real. A page that is not filled in says so and answers 404. **Show the pages** stays off and lists what is missing. The unsubscribe page changes nothing until the button is pressed |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | Written states: not published, unknown code, nothing to delete, being deleted, deleted, link that does not work, too many tries, failed, no request from Meta yet, secret not set |
| R-32 | PASS | Native form, summary, link and button. The spec sends the code and stops the messages with the keyboard. The result is announced |
| R-34 | PASS | Both themes and both directions. Email addresses, codes and web addresses keep their own direction inside Arabic text |
| R-39 | PASS | Targets measure at least 44px, the links under the public pages too |
| R-01, R-04, R-07, R-10 | PASS | No icon, gradient, shadow or decoration on the public pages. They hold text only |
| R-11, R-14 | PASS | Existing radii and spacing. Text stays within 68 characters |
| One accent | PASS | Green for the one thing to press and for links. The warning about the missing secret uses the existing warning colour |
| R-19 | PASS | No new motion |
| Claims | PASS | Every sentence about data was compared with `docs/DATA.md` and the code. A test holds both languages to the same paragraphs, with no gap left open |

Found by this gate and fixed:

- The page for "not published" was the only public page without the name of the service and the language button, so an Arabic visitor could not switch. It now has the same head as the others.
- The Arabic text said "30 يومًا" for any number of days, which is wrong for 1 to 10. The number and its word are now chosen together.
- In the operator's form a field's name and the word "English" under it looked alike and touched. The name is now larger and stands apart.
- The date under a heading touched it on a phone.
- The owner's notice first said only that a channel was gone. It now says who did what at Meta, what stops, and what stays.
