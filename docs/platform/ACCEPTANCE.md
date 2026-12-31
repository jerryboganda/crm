# Acceptance cases

Run with synthetic businesses and payment test keys:

```bash
npx playwright test tests/management.spec.ts
npm run test:postgres -- management.spec.ts management-screens.spec.ts management-controls.spec.ts
npm run test:verified-auth
```

| Case | What it proves | Test |
| --- | --- | --- |
| T01 | One program drafts, one reviews, only the executor submits. A program cannot decide | `T01` in `tests/management.spec.ts` |
| T02 | A draft, an expired approval and a changed limit, amount or recipient change nothing | `T02` |
| T03 | Two similar businesses never stand in for each other, and a payment reference used for one is refused for the other | `T03` and `T04`. Search, files, reports and AI answers across businesses are in `tests/route-isolation.spec.ts` and `tests/isolation.spec.ts` |
| T04 | Only checked money or the signed provider event marks an order paid | `T04` |
| T05 | One approval gives one company, one period, one payment and one invitation | `T05` |
| T06 | The training centre example is brought in, survives a failed invitation and is charged once | `T06` |
| T07 | Trial, renewal, plan change, blocked downgrade, grace, lapse, limits, cancellation, dispute, suspension and return | `T07`; a failed delayed card payment is in `T04`, and card subscription failure and recovery are in `tests/platform.spec.ts` |
| T08 | Text from a client commands nothing, no operation reads a message or file, and a program holds no support access | `T08`. Client approval, expiry and early end of support access are `S1.08` in `tests/support.spec.ts` |
| T09 | Removing the executor or stopping everything holds waiting work, and the console still works | `T09` |
| T10 | One business is restored alone and the other stays as it is | `T10` on the embedded database; on PostgreSQL the restore drill covers it |

`T01` to `T10` also write one evidence record each to `test-results/platform-evidence/acceptance.json` (or `CRM_EVIDENCE_DIR`): build, environment, actor, time, request and operation IDs, expected and actual result, billing entries and the state of the test companies. Every record is marked simulated, and its reviewer, correction owner and retest date are left for the reviewer.

`tests/management-controls.spec.ts` presses the remaining console controls on PostgreSQL. `tests/management-screens.spec.ts` runs the console, the client's acceptance pages and the handover in English and Arabic, both themes, at eight widths, with keyboard reach and WCAG 2.2 AA checks.

These tests use stand-ins for the mail server, the card provider and the assistant apps. Before production, run the table in [CONNECTORS.md](CONNECTORS.md#check-it-in-the-real-app) with each real assistant on staging, send one real invitation to a test address, and complete one payment in the provider's test mode.

## Test accounts on staging

The automated tests make their own. For checks by hand, on the staging installation only:

1. On the server, run `operator.mjs invite operator@example.test`, open the link, run `operator.mjs add operator@example.test`, then open `/operator` and set up an authenticator from the pop-up ([OPERATIONS.md](../OPERATIONS.md) has the full command).
2. In **Approvals and payments**, add two owner contacts, `owner-one@example.test` and `owner-two@example.test`.
3. Bring in two businesses with names that are easy to confuse, **Example Training Centre** and **Example Training Center**, each with a trial and its own contact.
4. Use these two for T03: ask each assistant for "the training centre" and check that it asks which one.
