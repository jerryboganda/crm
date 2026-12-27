# Delivery Gate, linked AI accounts and feature routing, 2026-12-26

Scoped report. Covers the Settings → AI changes: the **Your AI providers**, **Linked AI accounts**, **Monthly
limits**, and **Which AI does each feature use** sections of `app/ui/ai-settings.tsx`, and their copy in both
languages. Mode: during. Direction: `DESIGN.md`, ENERGY 3 / RHYTHM 2 / MOTION 3.

Evidence comes from `tests/opencode-screens.spec.ts` (English light and Arabic dark, 1440px and 390px screenshots
of the linked and key-linked states), the updated `tests/ai-screens.spec.ts` walk, and the backend tests in
`tests/opencode.spec.ts`. Screens were inspected at 1440px and 390px in English light. Every walk runs
`checkScreen`, which checks axe-core WCAG A/AA rules, horizontal overflow, tap targets and both themes.

| Rule | Result | Evidence |
| --- | --- | --- |
| R-02 | PASS | No em dash in any new string, comment or test |
| R-03 | PASS | No horizontal overflow at 390px, long model names wrap in selects; feature rows stack in one column |
| R-24, R-26, R-35 | PASS | Sign in opens OpenCode in a new tab and the page finishes polling; cancel stops; replace opens the same controls; pause, resume, refresh, disconnect with confirmation, key link, every feature on/off, source, model, check mode, fallback switch. Each step checks the API state it changed |
| R-25 | PASS | Axe reports no colour-contrast violation on either screen and theme; warnings use the existing `notice warning` style |
| R-27 | PASS | Loading uses the thread loader; a failed load shows the retry block; no account, pending sign-in, disconnected, needs-reconnect, paused and active each have their own words; feature rows show usability reasons (hidden for an unconnected provision pool) |
| R-32 | PASS | Native checkbox, select, button, link, details/summary and progress. Keyboard alone can reach every control; the pending sign-in leaves by its Cancel button |
| R-34 | PASS | English light and Arabic dark walks both pass, including RTL layout |
| R-39 | PASS | Controls are real buttons, links and labels; every select has an accessible name including the feature name; meters are labelled progress bars; 44px targets from the base styles |
| R-01, R-04, R-07, R-10, R-12, R-13 | PASS | No new gradient, icon, shadow, glow or blur; the feature rows reuse the existing `.lines` input pattern |
| R-11, R-14 | PASS | Existing panel, choice and line shapes; the eight feature rows share one structure because the eight features are peers |
| One accent | PASS | The only accent is the existing selected-row leaf tint and warning notice colour, each with words |
| R-19 | PASS | No new looping animation; the pending status polls and state changes appear at once |

Found by this gate and fixed:

- With no provider of our own connected, the default-enabled trial rows (accuracy tests, test conversations and
  profile trial) showed "Connect a service for replies first." three times. The reason is now shown only when
  that row's pool is connected and cannot serve it, or when the row points at a linked account.
- Linking an OpenCode key while the account was already signed in left the old sign-in row pending; completing a
  link now deletes pending sign-in rows for the provider.

Decided while building:

- The owner chose no privacy note, training badge or model gating for OpenCode; the page says nothing about
  training for it and the facts live in `docs/PROVIDERS.md`.
- Feature rows save as soon as a control changes and show the server's plain refusal when a choice cannot run.
- The check-mode select only appears for an enabled Reply checks row, and moving it to On without a passed
  accuracy test shows the existing `aiNotMeasured` notice.
- Voice model options are filtered to catalogue entries that accept audio and carry the "takes voice" label.
- Pause, refresh and disconnect use existing button styles; disconnect keeps the confirmation dialog.

Untouched blocks (outside this edit): the provider connect form and provider training notes, the spending table,
the agent profile and inbox screens.
