# Approvals from Meta and TikTok

Some channels work only after Meta or TikTok has looked at the operator or at the app. Those decisions are theirs, and nobody can promise the answer or the day. This page keeps them apart from the tests of the code: a channel can be finished here and still wait there.

**State on 26 December 2026: this repository holds no record of anything sent to Meta or TikTok,** and the product never sends a request for review by itself. If somebody has asked from another account, it is not known here. Write it into the empty cells of your own copy.

Use these words for the state: **Not sent**, **Sent**, **Questions asked**, **Approved**, **Refused**, **Withdrawn**. Add a line for each new try and never overwrite an old one.

## The operator, at Meta

| What | Why it is needed | State | Sent on | Answer on | Reference | Who looks after it |
| --- | --- | --- | --- | --- | --- | --- |
| Business verification | Meta checks that the company exists. Most of the lines below wait for it | Not sent | | | | |
| Tech Provider and access verification | To connect numbers and Pages that belong to other businesses | Not sent | | | | |
| Public pages: privacy, terms, data deletion | Meta reads them during the review | Built, closed until the owner fills in the facts | | | | |
| Data handling questions | Asked with the review, and again later | Not sent | | | | |
| App switched to Live | Before that only people with a role in the app can use it | Not done | | | | |

## Permissions, at Meta

Each one needs a reason in words and a screen recording. [PROVIDERS.md](PROVIDERS.md#what-a-review-by-meta-needs) lists what else belongs to a review, and [which channel uses which permission](PROVIDERS.md#channels-and-what-each-provider-must-grant).

| Permission | Used for | State | Sent on | Answer on | Notes |
| --- | --- | --- | --- | --- | --- |
| `whatsapp_business_messaging` | Read and send WhatsApp messages | Not sent | | | |
| `whatsapp_business_management` | Numbers and templates of a business | Not sent | | | |
| `business_management` | See which accounts the person may connect | Not sent | | | |
| `pages_messaging` | Messenger | Not sent | | | |
| `pages_show_list` | Choose a Page | Not sent | | | |
| `pages_manage_metadata` | Have Meta report new messages of a Page | Not sent | | | |
| `pages_read_engagement` | Read the Page and its posts | Not sent | | | |
| `pages_read_user_content` | Read comments on a Page | Not sent | | | |
| `pages_manage_engagement` | Answer, hide and delete comments on a Page | Not sent | | | |
| `instagram_basic` | See the linked Instagram account | Not sent | | | |
| `instagram_manage_messages` | Instagram messages | Not sent | | | |
| `instagram_manage_comments` | Instagram comments | Not sent | | | |

These belong to a token that each business makes in its own Meta account. The operator's app does not ask for them:

| Permission | Used for | State |
| --- | --- | --- |
| `ads_read` | Reads what adverts cost | Not tried on a real account |
| `whatsapp_business_manage_events`, `page_events`, `instagram_manage_events` | Report verified sales to Meta | Not tried on a real account |

## Settings at Meta that go with it

| What | State | Done on | By |
| --- | --- | --- | --- |
| Login configuration for WhatsApp Embedded Signup | Not made | | |
| Login configuration for Pages and Instagram | Not made | | |
| Webhook address and fields for WhatsApp, Page and Instagram | Not entered | | |
| Addresses for removal of the app and for data deletion | Not entered | | |

## Each business, at Meta

One line for each number or account. Keep it in your own copy, because it names a client.

| Account | What | State | Date | Notes |
| --- | --- | --- | --- | --- |
| | Business verification of the client | | | |
| | Display name of the number | | | |
| | Templates in the category Marketing | | | |
| | Go or No-go of [the number test](WHATSAPP_NUMBER.md#record-of-the-test) | | | |

## TikTok

| What | State | Sent on | Answer on | Notes |
| --- | --- | --- | --- | --- |
| Developer app with access to the Business Messaging API | Not sent | | | TikTok decides. Checked on 25 December 2026: accounts from some regions are left out. [What was read](PROVIDERS.md#tiktok) |
| A TikTok business account for a test | Not named | | | |

Until TikTok approves, the card of TikTok under **Settings → Channels** says why it cannot be connected.

## After an approval

An approval does not show that a channel works. Do the live check on that channel with a real phone. It says **Pending** until every step has been seen, and keeps the day, the person and the message behind each step.
