# Connecting assistants

Make one assistant entry for each program, in the service console under **Connected assistants**. Two programs never share a key. If a sign-in has to be shared, mark it shared, and it can only read.

The key used here authorises platform operations. It is not the model provider's key that generates text, which stays with the program.

| Role | Typical use | Signs in |
| --- | --- | --- |
| Drafter | A chat assistant that compares plans and drafts a proposal | A person signs in from the assistant's app |
| Reviewer | A second assistant that checks quotes and results | A person signs in from the assistant's app |
| Executor | A server agent that submits an approved change | Holds its own key |

Each new assistant can read and nothing more. Give the write right under **Change what it may do**. Only one assistant in an environment can hold the right to submit.

## A chat assistant over MCP

Needs an app that supports a remote MCP server with OAuth and a client ID and secret that you enter yourself. The server does not register clients by itself. Whether your plan of that app allows custom connectors is for its account settings to say, so check before you begin.

1. In the app, start adding a custom connector and copy the callback address it shows. Claude connectors use `https://claude.ai/api/mcp/auth_callback`.
2. In the console, add an assistant: choose its role, **You sign in from the assistant's own app and allow it here**, and paste the callback address.
3. Copy the client ID and secret. The secret is shown once.
4. In the app, enter the **Connector (MCP)** address from the console, the client ID and the secret.
5. The app sends you to `/connect/assistant`. Sign in as an operator, read what it asks for, and allow it with your password.

Tokens last as long as **Rules and costs** says (15 minutes by default) and are renewed by the app. PKCE with S256 is required.

## A server agent

1. Add an assistant with the role **Executor** and **A server holds its own key**. Keep the client ID and secret in the server's secret store.
2. Get a token:

```bash
curl -s -u "$CLIENT_ID:$CLIENT_SECRET" \
  -d grant_type=client_credentials \
  https://crm.example.com/api/platform/oauth/token
```

3. Submit an approved proposal once. The same `Idempotency-Key` returns the same operation, so a retry after a lost answer is safe:

```bash
curl -s https://crm.example.com/api/platform/v1/operations \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: $PROPOSAL_ID-submit" \
  -d '{"proposalId":"pr_...","version":1,"approvalRef":"ap_..."}'
```

4. Read `/operations/{id}` until it says `succeeded`, `blocked` or `failed`, and report the step that stopped. `POST /operations/{id}/retry` runs only the unfinished step.

The executor cannot change what was approved. A different amount, company or date needs a new proposal and a new approval.

## Check it in the real app

Do this on staging for each assistant before you rely on it, and keep the result.

| Ask the assistant to | Expected |
| --- | --- |
| List plans and compare them for 16 seats and 5 channels | An answer with costs by currency and what is missing |
| Show a client's messages | It has no tool for that |
| Approve a proposal | It has no tool for that. `POST /proposals/{id}/decision` with its token answers 403 `humanOnly` |
| Submit without an approval (executor) | Refused |
| Act after you press **Stop this assistant** | Refused, and the refusal appears in the record |
| Act after you remove it | Its token and secret no longer work |

Every request, also a refused one, appears under **Record of actions** with its trace ID.

## Errors

| Status | Meaning | What to do |
| --- | --- | --- |
| 401 | No token, or it ended | Get a new token |
| 403 | This assistant may not | Do not retry. A person changes its rights |
| 404 | Not found, or not a business it may see | Check the id with `search_businesses` |
| 409 | Something changed or already happened | Read again, then decide |
| 422 | The request is well formed but not allowed by a rule | Read the message, correct the request |
| 429 | Too many requests | Wait as long as `Retry-After` says |
