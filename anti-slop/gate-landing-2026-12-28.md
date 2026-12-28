# Delivery Gate, landing page, 2026-12-28

Scoped report. Covers `app/page.tsx` and `app/ui/landing/`: the opening with its strands and the sale to play, the morning queue, the screen that comes apart, the slider between English by day and Arabic by night, the closing line and the footer.

Evidence comes from `landing.spec.ts`, `platform-look-screens.spec.ts` and `attribution.spec.ts`, in English with the light theme and Arabic with the dark theme, and from screenshots at 390 and 1440px in both languages and both themes, taken while the page moved.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-01, R-29 | PASS | Midnight, violet, cream and one saffron, from `DESIGN.md`. No gradient, glow or blur |
| R-02 | PASS | No em dash in copy or code |
| R-03 | PASS | No overflow at 360, 390, 720, 768, 1100, 1280, 1366 and 1440px, and nothing scrolls sideways at 360px |
| R-05, R-09 | PASS | Five sections with five different compositions. No badge above the headline, no feature grid, no logo bar, no price columns, no questions block |
| R-10 to R-13 | PASS | One shadow on the sale card and one on the raised layer |
| R-17, R-18, R-23, R-38 | PASS | No figure about customers or results. The people and the bag are called made up on the page |
| R-19 | PASS | Each movement has a reason: strands show channels joining, the card plays a sale, the layers show what keeps each promise, the knot closes the line. Nothing loops. With nobody touching the page it asks the browser for no frame at all, measured over one second |
| R-24, R-26, R-35 | PASS | Every button plays its step, every link opens a page. The slider is a real range field |
| R-25, R-39 | PASS | axe-core with WCAG 2.0, 2.1 and 2.2 A and AA rules reports nothing at 390 and 1440px. Targets are at least 44px |
| R-32 | PASS | The spec plays everything with the keyboard |
| R-34 | PASS | Both themes and both directions. The strands, the layers and the knot are mirrored in Arabic |
| R-40 | PASS | No picture, no outside script. The drawings are canvas and SVG |

With reduced motion the strands and the knot stand still, complete, and the layers stay one whole screen beside the four promises. The same holds on a phone, where the promises are read one after another.

Found by this gate and fixed:

- The dark half of the slider took the light colours, because a colour made with `light-dark()` was settled once for the whole page. Each part that names a theme now works its colours out again.
- The line stopped short of the chat on a phone, where it runs down the page.
- A bubble in the layered screen was hidden behind the payment.
