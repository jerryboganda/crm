# Conversation Sales

One inbox where a team answers customers, makes offers and follows up, and where a sale counts only when the payment is confirmed. In English and Arabic, for many separate businesses.

![The inbox after a confirmed payment](docs/evidence/demo-desktop.png)

It is not ready for paying clients. [STATUS.md](docs/STATUS.md) says what works, what ran only against stand-ins, and what waits for an outside approval.

## Try it on your computer

You need Node 26.12.1 and npm 11.20.0.

```powershell
npm.cmd run bootstrap
```

Then, in a second window:

```powershell
npm.cmd run demo:accounts
```

Open <http://127.0.0.1:3100>. [DEMO.md](docs/DEMO.md) has the accounts and a ten-minute walk through a sale. Your data stays in `.data`. `npm.cmd run demo:reset` moves it aside and starts clean.

## Check a change

```powershell
npm.cmd test
npm.cmd run types
npm.cmd run format
npm.cmd run build
```

[POSTGRES.md](docs/POSTGRES.md) sets up the same tests on real PostgreSQL. `npm.cmd run release:check` fails until an independent reviewer has accepted every requirement, and that is on purpose.

## Find your way

| You want to | Read |
| --- | --- |
| Use it | Staff guide in [English](docs/guides/staff.en.md) and [Arabic](docs/guides/staff.ar.md), owner guide in [English](docs/guides/owner.en.md) and [Arabic](docs/guides/owner.ar.md) |
| Train the admins | Training guide in [English](docs/guides/admin.en.md) and [Arabic](docs/guides/admin.ar.md) |
| Run it on a server | [OPERATIONS.md](docs/OPERATIONS.md), [PRODUCTION.md](docs/PRODUCTION.md), [COSTS.md](docs/COSTS.md) |
| Connect a website or program | [CONNECTOR.md](docs/CONNECTOR.md), [API.md](docs/API.md) |
| Connect WhatsApp, email, AI or Stripe | [PROVIDERS.md](docs/PROVIDERS.md) |
| Change the code | [ARCHITECTURE.md](docs/ARCHITECTURE.md), [SCHEMA.md](docs/SCHEMA.md), [DESIGN.md](DESIGN.md), [AGENTS.md](AGENTS.md) |
| Take it over from the builder | [HANDOVER.md](docs/HANDOVER.md), [SUPPLY.md](docs/SUPPLY.md), [PAID_SERVICES.md](docs/PAID_SERVICES.md), [RIGHTS_TRANSFER.md](docs/RIGHTS_TRANSFER.md) |
| Follow tests and approvals | [TEST_LOG.md](docs/TEST_LOG.md), [DEVICE_TESTS.md](docs/DEVICE_TESTS.md), [APPROVALS.md](docs/APPROVALS.md) |
| See what is only planned | [CALL_CENTRE.md](docs/CALL_CENTRE.md) |
| Check what is done | [STATUS.md](docs/STATUS.md), [ACCEPTANCE.md](docs/ACCEPTANCE.md), [VERIFICATION.md](docs/evidence/VERIFICATION.md) |
| Launch it | [RELEASE.md](docs/RELEASE.md), [USABILITY.md](docs/USABILITY.md), [DATA.md](docs/DATA.md) |

The [reuse decisions](docs/REUSE.md) and [third-party notices](THIRD_PARTY_NOTICES.md) name what comes from others.

## بالعربية

صندوق واحد يرد منه الفريق على العملاء ويرسل العروض ويتابعها، ولا تُحسب عملية البيع إلا بعد تأكيد الدفع.

للتجربة على جهازك شغّل الأمرين أعلاه، ثم افتح <http://127.0.0.1:3100> واضغط **العربية**. بعدها اقرأ [دليل الموظف](docs/guides/staff.ar.md) أو [دليل المالك](docs/guides/owner.ar.md). كل الأسماء والأسعار في التجربة وهمية، ولا تُرسل أي رسالة ولا يُحصّل أي مبلغ.
