# Platform management

Lets the person who runs the service connect assistants that read plans, draft a change and, after a person approves the exact terms, carry it out once. Assistants never see customer messages and cannot approve anything.

| Document | For |
| --- | --- |
| [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) | Whoever approves changes and hands clients over |
| [CONNECTORS.md](CONNECTORS.md) | Connecting each assistant and checking what it is refused |
| [PERMISSIONS.md](PERMISSIONS.md) | What each role may hold, and what only a person can do |
| [REVOKE_AND_RECOVER.md](REVOKE_AND_RECOVER.md) | Stopping an assistant, rotating a key, restoring a business |
| [RULES_TEMPLATE.md](RULES_TEMPLATE.md) | A starting point for the rules clients accept |
| [ACCEPTANCE.md](ACCEPTANCE.md) | Each acceptance case and the test that runs it |
| [openapi.json](openapi.json) | The contract, OpenAPI 3.1, with examples and scopes |
| [CHANGELOG.md](CHANGELOG.md) | What changed in the interface |

## Addresses

On the shared host of the service:

| Address | Use |
| --- | --- |
| `/api/platform/v1` | The interface for programs |
| `/api/platform/v1/openapi.json` | The contract as the server runs it |
| `/api/platform/v1/mcp` | The connector for assistants that speak MCP |
| `/api/platform/oauth/token`, `/revoke` | Short-lived tokens |
| `/connect/assistant` | Where an operator allows an assistant to sign in |

A business on its own web address has none of these.

## Environments

Each installation is one environment: `production`, `staging` or `development`, set by `CRM_ENVIRONMENT`. An assistant, its key, its tokens and every approval belong to the environment that made them. Run staging on its own database, with synthetic businesses and payment test keys.

A new installation is read only. Approved changes are carried out only after an operator turns on **Allow approved changes**, which is meant for after the acceptance tests pass on staging.

## Versions

Version 1 is served under `/api/platform/v1`. Within version 1 changes only add: new endpoints, optional request fields, response fields and error codes, so a program must ignore what it does not know. Removing or renaming a field, tightening a rule or changing what a value means makes version 2, served beside version 1 for at least 90 days. Every change is listed in [CHANGELOG.md](CHANGELOG.md).

## What it does not do

- No tool runs an arbitrary operator action. Operator access, ownership transfer, recovery links, payout details, cash refunds, deletion, exports across businesses and secret rotation stay with a person in the console.
- It moves no money. A refund made at a bank or card provider is recorded here afterwards.
- It does not connect a client's channels. The client authorises their own channels, website and AI service.
- Without a mail account it sends no invitation or alert. The operator hands the invitation link over, and alerts show in the console.
- It has no dedicated connector for one assistant product. It speaks MCP with OAuth, and plain HTTPS with a server key.
- Recovery point and recovery time are not promised: see [REVOKE_AND_RECOVER.md](REVOKE_AND_RECOVER.md#recovery-targets).
