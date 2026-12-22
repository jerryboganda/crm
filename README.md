# Conversation Sales

[GitHub project](https://github.com/jerryboganda/crm)

The local build supports two synthetic businesses and a blank workspace. Staff can sign in, handle a demo enquiry, prepare a catalogue-backed quote, edit and send a reply to the local message sink, schedule an internal follow-up and simulate a verified payment. Only the paid opportunity’s reminders are cancelled. The sales record keeps the original offer owner across a transfer.

## Run locally

Run the bootstrap command from this directory with Node 26.12.1 and npm 11.20.0.

```powershell
npm.cmd run bootstrap
```

Bootstrap installs the locked packages and starts the loopback server. Open [the demo](http://127.0.0.1:3100). Create an account with a synthetic `.test` email and a password of at least 12 characters. Use the **Education example** for the OET rehearsal, **Retail example** for the second business, and **Blank workspace** to start empty. All example items and prices are synthetic. The first two templates share a synthetic phone and catalogue code by design.

`GET /api/health` checks the database and reports the runtime mode. Data persists under `.data`; restart with `npm.cmd run dev`. To reset only the demo, stop its server and run `npm.cmd run demo:reset`. This moves `.data` to a dated archive in the same repository. To restore, stop the server, archive the current `.data` first, and rename the desired archive to `.data`.

Use the language button to switch between Arabic and English. From **Today**, open **Needs a reply**, select the synthetic conversation and add an opportunity. Choose a catalogue item, check the offer and add the checkout link to the reply. Edit it, send to the demo inbox, create a staff reminder and open the checkout to simulate payment. Verify the cancelled reminder and the recorded sale on **Today**. The test checkout moves no money.

Owners can create a local staff invitation under **Today → Team access**. Open the link in a separate browser session, sign in with the invited `.test` email and accept. Use **Assigned to** in the conversation context to give an agent access. Owners can revoke access from **Team access**. Demo invites are copied manually and have a 48-hour expiry.

## Verify

```powershell
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd test
npm.cmd run types
npm.cmd run build
npm.cmd run release:check
```

The release check is expected to fail while mandatory work is open. See [current status](docs/STATUS.md), the [generated checklist](docs/ACCEPTANCE.md), the [provider gates](docs/PROVIDERS.md), [upstream decisions](docs/REUSE.md) and the [local operating notes](docs/ARCHITECTURE.md).

The [PostgreSQL integration guide](docs/POSTGRES.md) covers the standard database runtime and the separate `npm.cmd run test:postgres` acceptance suite.

The [production guide](docs/PRODUCTION.md) lists the required settings, request limits and rollback steps. `npm.cmd run test:production` builds the app and checks it in production mode.

Use [private files](docs/ATTACHMENTS.md) for the workspace storage setup and [the execution register](docs/EXECUTION_REGISTER.md) for the remaining case-level work. Owners can preview catalogue CSV changes, manage locally approved reply snippets and start an explicitly no-charge demo trial. Confirmed consent and loss history are separate from actual delivery.

## بدء الاستخدام بالعربية

افتح [العرض المحلي](http://127.0.0.1:3100) واختر **العربية**. أنشئ حساباً ببريد ينتهي بـ `.test` وكلمة مرور من ١٢ حرفاً على الأقل. اختر المثال التعليمي أو مثال المتجر لاستخدام بيانات وأسعار تجريبية، أو اختر مساحة فارغة.

من **اليوم** افتح **بانتظار الرد**. اختر المحادثة وأضف فرصة، ثم اختر عنصراً وتحقق من عرضه. أضف رابط الدفع إلى مسودة الرد وعدّلها وأرسلها إلى صندوق الوارد التجريبي. أضف تذكيراً للموظف، ثم افتح الدفع التجريبي وحاكِ عملية الدفع. راجع إلغاء التذكير وعد إلى **اليوم** لعرض البيع المؤكد. لن يتم تحصيل أموال.

يمكن لمالك المساحة إنشاء دعوة من **صلاحيات الفريق**. افتح الرابط في جلسة متصفح أخرى وسجّل الدخول بالبريد المدعو ثم اقبل الدعوة. يستطيع المالك تعيين المحادثة أو إلغاء الصلاحية من مساحة العمل نفسها.
