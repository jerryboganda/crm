# Delivery Gate, name and look of the service, 2026-12-26

Scoped report. Covers the page Name and look of the service in the service console, and the name, logo and colour on the front page, at sign-in, in the title and in the frame of the console. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `platform-look-screens.spec.ts`, in English with the light theme and in Arabic with the dark theme. The steps that need an operator run on PostgreSQL.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new copy, code or tests |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1100, 1280, 1366 and 1440px |
| R-24, R-26, R-35 | PASS | Every control works. Loading, failed to load and failed to save each have their own words |
| R-25 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports no violation at 390 and 1440px |
| R-27 | PASS | A refused picture says what is accepted. What was typed stays after a failure |
| R-32 | PASS | Native fields and buttons with labels |
| R-34 | PASS | Both themes and both directions. A colour that fails 4.5:1 against its text is adjusted, as for a business |
| R-39 | PASS | Targets measure at least 44px |
| R-01, R-04, R-07, R-10 | PASS | No new icon, gradient or shadow |
| R-11, R-14 | PASS | The page uses the console's own sections and fields |
| One accent | PASS | The operator's colour takes the place of leaf and nothing else |
| R-19 | PASS | No new motion |
| R-38 | PASS | The neutral name claims nothing. No made-up brand, number or quote |

Decided while building:

- A business that has its own logo or colour keeps them inside its workspace. The look of the service shows everywhere else.
- The two names are saved together or not at all, so no language falls back to the neutral name alone.

Untouched blocks (outside this edit): N/A
