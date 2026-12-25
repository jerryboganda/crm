# Showing the product

About ten minutes, on your own computer, with made-up people. Nothing is sent and no money moves.

| A sale in English, on a computer | The same chat in Arabic, on a phone |
| --- | --- |
| ![The inbox after a confirmed payment. The line under the deal has reached Payment](evidence/demo-desktop.png) | ![The same conversation in Arabic on a phone](evidence/demo-mobile-ar.png) |

## Before you start

1. Run `npm run bootstrap` and leave it running.
2. In a second window run `npm run demo:accounts`. It adds two businesses and four accounts:

   | Account | Can |
   | --- | --- |
   | `owner@demo.test` | Everything |
   | `manager@demo.test` | Lead the team, see reports, decide reviews |
   | `agent@demo.test` | Answer the chats given to them |
   | `finance@demo.test` | See sales, never a chat |

   The password of all four is `demo-accounts-only`. It is public, so the script refuses any address outside this computer and any real database.
3. Open <http://127.0.0.1:3100> and sign in as the owner. Choose **Demo Shop** under **Workspace**.

To begin again, stop the app, run `npm run demo:reset`, and repeat from step 1.

## The story

| Do | Say |
| --- | --- |
| On **Today**, open **Needs a reply** | Every number opens the exact list behind it. |
| Open Sam Example. Under **Add opportunity**, add "Tote order" | One customer can have several deals, each with its own reminders. |
| Open **Prepare an offer**, press **Check offer**, then **Use checkout in reply** | The price comes from the catalogue. Nobody types it. |
| Change the wording, open **Today**, come back | The draft waited. |
| Open **Staff reminder**, choose **Tomorrow morning**, write what to do, press **Schedule follow-up** | This reminds staff. It does not write to the customer. |
| Press **Send to demo inbox** | In real use the reply leaves on the channel the customer wrote from. |
| Press **Open checkout**, then **Simulate verified payment** | Only the payment provider's own signed message does this. A screenshot from the customer never does. |
| Point at the reminder | It cancelled itself. Reminders of other deals would stay. |
| Open **Account and display**, press **العربية** | The whole product turns around, prices included. |
| Open **Sales**, then **Overview** | The sale is there, credited to whoever sent the first offer. |
| Change **Workspace** to **Demo College** | Same phone number, same item code, another price. Neither business can see the other. |
| Sign out and enter as `finance@demo.test` | Money without conversations. |

## If someone asks

- **Is it live on WhatsApp?** Not until Meta approves the app. [PROVIDERS.md](PROVIDERS.md) lists what is missing.
- **Does AI answer customers?** Not yet. It suggests, and a person sends. The owner chooses its name, words and topics under **Settings → Agent profile**.
- **What is not proven yet?** [STATUS.md](STATUS.md) says so for every item.
