# Tests on real phones and computers

**No real iPhone, Android phone or Mac has been used yet.** The automatic tests run in Chromium on a computer, with the size of a phone. They cannot show how a real keyboard, a real notification or a real home screen behaves. Every result below is therefore empty.

Someone who did not build the product does these steps, on devices staff really use. Never use a real customer for them: write from a second phone of your own.

## Devices

| Device | System | Browser | Why this one | Tester, date, version |
| --- | --- | --- | --- | --- |
| iPhone | The newest iOS | Safari, app on the Home Screen | Notifications work only from the Home Screen | |
| iPhone, older | iOS 16.4 or the oldest in the team | Safari, app on the Home Screen | 16.4 is the first version with notifications for web apps | |
| Android phone | The newest Android | Chrome, app installed | The most common case | |
| Android phone of another maker | One with strong battery saving | Chrome, app installed | Some stop apps that are closed | |
| Windows computer | Windows 11 | Chrome or Edge | The desk | |
| Mac | The newest macOS | Safari | Its own way to install | |
| Tablet, if the team uses one | Any | Its own browser | Between phone and desk | |

## Steps

Do all of them in English and again in Arabic. Write **Passed**, **Failed** or **Not possible** for each device, and what you saw. One table for each device is easiest: copy this one.

| No. | Do this | It is right when | English | Arabic |
| --- | --- | --- | --- | --- |
| 1 | Open the address and sign in | The page fits the screen and nothing moves sideways | | |
| 2 | Put the app on the home screen by the steps in **This device** | The steps match what the phone shows. The app opens without the browser bar | | |
| 3 | Turn notifications on | The phone asks only after your press | | |
| 4 | Close the app. Have a customer phone write | The phone rings within a minute, with the name of the business | | |
| 5 | Tap the notification | The right conversation of the right business opens | | |
| 6 | Sign out, then tap an older notification | You sign in, then land in that conversation | | |
| 7 | Write a long reply | The keyboard never covers the reply box or Send | | |
| 8 | Send a picture from the camera, and a document | Both reach the customer's phone | | |
| 9 | Record a voice note and send it | The customer hears it. A refusal of the microphone is explained | | |
| 10 | Play a voice note from a customer | It plays with sound | | |
| 11 | Turn on flight mode, write, turn it off | The app says that the line is lost. The words stay and go out once | | |
| 12 | Leave the app for an hour, open it again | The place in the conversation is kept, and new messages are there | | |
| 13 | Turn the phone sideways, and make the text of the phone larger | Everything stays readable and can be pressed | | |
| 14 | Switch to dark mode | Everything stays readable | | |
| 15 | Set quiet hours, have a customer write in them | The phone stays silent | | |
| 16 | Remove the person from the team | The phone shows the sign-in page and rings no more | | |
| 17 | Use the screen reader of the phone for steps 1, 5 and 7 | Each button says what it does | | |

## Three quick tasks

[USABILITY.md](USABILITY.md) has the sessions with five new people. On each phone also take the time for: answer a customer, put a label on, plan a follow-up. The goal is one minute for all three.

## What to do with a failure

Write it into [TEST_LOG.md](TEST_LOG.md) with the date, the device and the version of its system. After the fix, repeat the step on the same device and enter the second result beside the first.
