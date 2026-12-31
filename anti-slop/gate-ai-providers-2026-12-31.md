# Delivery Gate, AI providers, 2026-12-31

Full report for two new screens and one changed screen: **AI providers** in the service console (`/operator/ai`), the
client's read-only page while the platform pool serves them (Settings → AI), and the client's own-pool Settings → AI
with five provider cards, reasoning effort pickers and several accounts. Mode: during.

Reading this as: an operator console page and a settings page in the existing violet, cream and midnight language of
`DESIGN.md`, dial ENERGY 2 / RHYTHM 2 / MOTION 1, reusing the console and settings parts already in the product.

Evidence: `ai-providers-screens.spec.ts` (client own pool, link Claude Code by CLI, choose model and effort, English
with light theme and Arabic with dark theme), `ai-providers-operator-screens.spec.ts` (operator console: connect Claude
Code, save platform default, assign a client, and the client's locked page; English/light and Arabic/dark, on
PostgreSQL), `opencode-screens.spec.ts` and `ai-screens.spec.ts` unchanged and passing. Both new specs call
`checkScreen`, which checks 360, 390, 720, 768, 1100, 1280, 1366 and 1440 px for overflow, no sideways scroll at
360 px, target size, contrast and axe on a phone and a wide screen.

## Hard Gate

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in the new words, code, comments or documents |
| R-03 | PASS | `checkScreen` passes at all eight widths in both languages and themes; no sideways scroll at 360 px |
| R-17, R-18, R-38 | PASS | Only stored data: account labels, model names, priorities, statuses. No statistics, no testimonials |
| R-23 | PASS | No new logo, avatar or picture. Icons come from the set in use (`dials` in the console navigation) |
| R-24 | PASS | One new console entry, `/operator/ai`, a real page |
| R-25 | PASS | axe reports no violation in the checked runs; contrast checked by `checkScreen` in both themes |
| R-26 | PASS | Every button acts: sign in, paste code, send code, cancel, pause, resume, refresh, move up and down, disconnect with confirm, save key, save default, edit routing, save routing, reset |
| R-27 | PASS | Loading skeleton, empty state text, failed load with retry, refusal notices from the shared toast; the locked page shows states per feature |
| R-28 | PASS | No question block |
| R-32 | PASS | Native buttons, selects, inputs, details, radios and checkboxes; focus rings from the shared styles |
| R-33 | PASS | Source only |
| R-34 | PASS | English with light theme and Arabic with dark theme both run; both directions checked |
| R-35 | PASS | Click-through recorded in the specs; no console errors at the end of each run |
| R-36 | PASS | No claim beyond what the page does |
| R-37 | PASS | `DESIGN.md` |
| R-39 | PASS | Every field has a visible label; icon-only move buttons carry aria-labels with the account name; native elements |
| R-40 | PASS | No picture, video or third-party script. Speed not measured |

## Purpose-Gate

- Colours, spacing, panels, folds, buttons and state chips are the existing product parts (no new visual technique).
- The lock chip and the states use the shared `State` component for functional status, not decoration.
- The provider names are plain brand names so a person recognises the service they signed in to.

## Click-through

- Operator: `/operator/ai` loads with empty state → open "Sign in with Claude Code" → press it → link and paste-code
  field appear → send code → account row appears with 2 models → choose provider, effort High → save default → the
  default reads back → reload shows the new client → edit routing, platform pool pre-checked → save → row reads
  "Platform default".
- Client on platform pool: `/settings/ai` shows the managed heading, note, lock note, table with Claude Code, opus and
  High, and no sign-in or pause buttons.
- Client on own pool: `/settings/ai` shows all five provider cards → sign in with Claude Code → link appears → paste
  code → account appears → choose source claude-code for the agent reply row → model picks opus → effort High stored →
  toggle on → usable. Existing OpenCode flow (sign in, pause, disconnect, key, features, fallback) still passes.

Untouched blocks (outside this edit): none new; imagery and performance mechanisms do not exist on these screens.
