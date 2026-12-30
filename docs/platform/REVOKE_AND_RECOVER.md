# Revoke and recover

## Stop first

| Where | Effect |
| --- | --- |
| **Stop this assistant** | It is refused at once and its waiting work is held. **Let it work again** reverses it |
| **Stop everything** | No assistant change is carried out. The console keeps working |
| **Make read only** | Approved work waits until changes are allowed again |

## A key may have leaked

1. **New secret** for that assistant. The old secret and every token from it stop at once.
2. Put the new secret in the program.
3. Read **Record of actions** for that assistant since the day you suspect.
4. Withdraw any approval you no longer trust under **Approvals and payments**.

To end an assistant for good, **Remove** it. Its tokens, unused approvals and waiting work end with it.

## A supplier or a person leaves

1. Remove every assistant they set up or could read the secret of.
2. Take away their operator access (`CRM_OPERATOR_EMAIL` and the operators list) and their server access.
3. Rotate the keys listed in [OPERATIONS.md](../OPERATIONS.md#keys), the payment provider's webhook secret and the mail password.
4. Check that the repository, the server, the domain and the backup storage are in accounts you control.

## One business is wrong

Restore that business alone with `restore.mjs look`, then `bring`, as in [OPERATIONS.md](../OPERATIONS.md#one-business). Other businesses are not touched. Orders, approvals, payments and the record of actions belong to the platform and are not rolled back by it.

## A release is wrong

Follow [OPERATIONS.md](../OPERATIONS.md#upgrading-and-going-back) and the row for `184-platform-management.sql` in [PRODUCTION.md](../PRODUCTION.md#rollback). Rehearse it on staging before the first production use.

## Recovery targets

With the nightly backup, up to 24 hours of work can be lost when the whole server is lost. A copy outside the server exists only after `CRM_BACKUP_REMOTE` is set. The time to bring a server back has not been measured for this release: rehearse it on staging, write down how long it took, and set the target from that.

## Who to call

Set **Incident lead** and **Escalation** under **Rules and costs**. They show on the assistants page. The lead stops the assistants, keeps the record, tells the affected clients and decides when to allow changes again.
