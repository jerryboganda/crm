# Delivery Gate, joining by link, 2026-12-24

Full report. Covers what changes on a service without a mail account: sign-up from a link, the authenticator step, the signed-in link page, **Team access**, and three parts of the service console. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `links.spec.ts` on PostgreSQL. Each screen was checked in Arabic with the dark theme and in English with the light theme, and the captured screens were reviewed by eye.

## Block 1: Hard Gate

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1280 and 1440px |
| R-17, R-18, R-36, R-38 | PASS | Each link states how long it works and for whom. Those limits are the ones the server enforces |
| R-23 | N/A | No logo or brand mark |
| R-24 | PASS | Without mail, "Forgot password?", the morning email and the sender name are not shown, because they would do nothing |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation |
| R-26, R-35 | PASS | The spec makes, copies, replaces and uses each kind of link, and reads the clipboard back |
| R-27 | PASS | An ended link, a wrong address and an unknown account each say what happened and what to do |
| R-28 | N/A | No FAQ |
| R-32 | PASS | Native buttons, inputs and labels |
| R-33 | PASS | Interface source and CSS were edited in source |
| R-34 | PASS | Both themes and both directions |
| R-37 | PASS | Direction was approved and written before the build |
| R-39 | PASS | Targets measure at least 44px. Copying is announced to screen readers |
| R-40 | N/A | No performance figure is shown |

## Block 2: Purpose-Gate

| Rule | Result | Reason |
| --- | --- | --- |
| R-01, R-13, R-10, R-12 | PASS | No gradient, glow, glass or new shadow |
| R-04 | PASS | No new icon |
| R-06 | PASS | Readex Pro in both scripts. The link itself is in a fixed-width face, as keys already are |
| R-07, R-08, R-22 | PASS | No new decoration. The edge on the link box is the one already used for keys shown once |
| R-14 | PASS | No panel inside a panel |
| R-19 | PASS | The link box arrives in 220ms, to show where the result of the press is |

## Block 3: Liveliness

| Question | Result | Evidence |
| --- | --- | --- |
| Dials declared and matched | PASS | Work-screen motion stays within 220ms |
| Focal point | PASS | The link and its copy button |
| Structural whitespace | PASS | 4px scale |
| One accent | PASS | Saffron marks what must be passed on |
| Identity motif | PASS | The thread stays on the sign-up page |
| Design Read | PASS | First lines of `DESIGN.md` |

## Block 4: Craftsmanship and Quality Locks

| Rule | Result | Evidence |
| --- | --- | --- |
| C-1, R-31 | PASS | Reasons are in `DESIGN.md` |
| C-2, C-5 | PASS | See R-26 and R-17 |
| C-3, R-05 | PASS | The console and team list keep their structure |
| C-4 | PASS | Screens reflow at 360px, which is narrower than a 1280px window at 200% zoom needs |
| R-11 | PASS | 6px controls, 14px panels |
| R-15, R-16 | PASS | Buttons name the act: "Make link", "New password link", "Set up my business" |

Found by this gate and fixed: a third button beside a name, and the link box, ran off the side of a phone. On the live service a lost request read as a fault of the form, and the form came before the authenticator it needs. The authenticator now comes first and says why, and a lost answer says so.

## Later the same day: the authenticator became optional

The owner asked for it to leave registration and to stay in the settings. Sign-up now goes straight to the business form. **Settings** offers **Set up an authenticator**, which can be cancelled, and **Turn off authenticator**, which asks for the password and a code. `links.spec.ts` turns it on, sees another device refused, turns it off with a wrong and then a right code, and checks both new screens in both languages, themes and at every width above. R-24, R-26 and R-27 were checked again and pass.
