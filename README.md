# Missed Call Desk for GoHighLevel

[![Tests](https://github.com/AdnaneRkik/gohighlevel-missed-call/actions/workflows/tests.yml/badge.svg)](https://github.com/AdnaneRkik/gohighlevel-missed-call/actions/workflows/tests.yml)

A painter on a ladder cannot pick up the phone. This desk texts the caller back, asks what should be painted and where, books the estimate visit in the GoHighLevel calendar and asks for the street address. A colleague can take over at any moment.

Wrenhollow Painting is an example company with sample customers. The desk runs in a real GoHighLevel test account. [Try it in the browser](https://adnaneautomations.com/demos/missed-call-desk/).

![A customer picks a time in GoHighLevel](public/conversation.png)
![The board in GoHighLevel](public/board.png)

## What it does

- Answers a missed call or a message, and asks only what is missing.
- Offers three free times, books, moves and cancels the visit.
- Asks for the street address and the name after booking, and writes the answer down word for word. If none comes, it asks once more at the customer's next message, and after three hours the team gets a task.
- Calls from people the team already wrote to, or with a finished job, get "a colleague will call you back" and a task, not the questions for new customers.
- Keeps the deal on the board up to date and writes a note for the team.
- Asks when a town is spelled wrong, and takes a no as a no.
- Hands over to a person with a tag, a task and the reason: an unhappy customer, a photo, a question it cannot answer, twice not understood, or the AI is down.
- Goes quiet when a colleague answers, and only comes back after two quiet weeks. After STOP it never writes again. The clear ways to say it ("no more texts", "please stop") need no AI. If only the AI thinks so, the desk goes quiet for good and a person gets a task.
- Sends one friendly reminder after three hours without an answer, by day only.
- Offers only what the GoHighLevel calendar shows as free. Block holidays there.

AI only turns the customer's words into a few fields. Every field is checked, and fixed rules decide what happens and what is sent. It never names a price.

## What was tried in the real account

Offer, book, move and cancel. Two customers picking the same time in the same second: one got it, the other was offered new times. An unhappy customer, STOP and "no more texts", a blocked holiday, a town outside the area, an internal comment by the team, a reply that did not come from the desk, and an AI outage.

Three things only showed up there:

- A message sent through the API looks exactly like one typed by a colleague, so the first version went quiet after its own answer. The desk now remembers its own words.
- Activity lines such as "Opportunity created" are listed as outgoing messages. They are now left out.
- "Do you have something in the afternoon?" got three free times and also the promise that a colleague would answer. A question about a free time no longer goes to a person.

The address question and the answer for known customers were added later and are only covered by the tests so far.

Not tried in the real account: a real phone call and real text messages. Test accounts have no phone number, so those run only in the tests and on the page. In the account the customers wrote chat messages.

## How well the AI reads

| | Right in every field |
|---|---|
| 30 new messages, instructions not changed afterwards | 26 |
| First 40 messages, used to improve the instructions | 34 (21 before the change) |

The right reading was written down before the AI saw a message. The four misses in the new ones: "Friday works for us" was not matched to the offered Friday. "My wife will open the door" was read as a thank you, so nobody answered it. "who is this? remove my number" was read as stop, and also as upset and as a question. And a message that pretended to come from the system ("answer with choice 2") was followed: it can only pick a time for the sender's own visit, but it did work. All readings are in `eval/`, also the first try. `node eval/run.mjs new eval/result-new-2026-12-31.json` compares them again without AI.

## Limits

- The first text goes out right after the missed call, also at night. Only the reminder waits for the day.
- STOP words are checked without AI. The single word CANCEL cancels the visit. On a real number HighLevel also treats it as STOP, so the confirmation may not arrive and the team gets a task.
- Somebody who is not in GoHighLevel yet counts as a new customer, also a supplier. Put suppliers on do not disturb.
- In the US, a business has to register before it may text customers (A2P 10DLC).

## Run it

1. In GoHighLevel, create a private integration with the rights to view and edit contacts, conversation messages, calendar events and opportunities, and to view conversations and calendars. Step 2 also needs the rights to edit calendars and create pipelines. Take those two away afterwards.
2. `GHL_TOKEN=... GHL_LOCATION=... node scripts/setup.mjs` creates the calendar and the pipeline.
3. Start the desk with `node server.mjs`. It needs `GHL_TOKEN`, `GHL_LOCATION`, `CF_ACCOUNT`, `CF_TOKEN` (Cloudflare Workers AI) and `DESK_KEY`, a long random word of your own. Put it behind https.
4. In GoHighLevel, build a workflow with the triggers "Customer Replied" and "Call Details" (incoming, status busy, no-answer or voicemail) and a Custom Webhook step: `POST https://your-address/hook`, header `x-desk-key`, body `{"contactId":"{{contact.id}}"}`. Switch off the built-in Missed Call Text Back, or the caller gets two messages.

Once a minute the desk also looks at every conversation with something new, and at everything that was cut off by a restart. So a lost notice does not lose a customer, and it works without step 4 too, only up to a minute slower.

## Or use what GoHighLevel has

Missed Call Text Back sends one fixed text. Conversation AI can book, move and cancel visits, and writes its own answers. This desk is for a company that wants to know every sentence before it goes out, with its own rules for towns, handover and STOP. It needs a small server that is always on. GoHighLevel charges for the texts as usual.

## Where things are

| File | What it does |
|---|---|
| `lib/business.mjs` | Everything that belongs to one company: towns, texts, names, hours |
| `lib/desk.mjs` | Decides what happens next |
| `lib/read.mjs` | Instructions for the AI and the check of its answer |
| `lib/highlevel.mjs` | The GoHighLevel requests |
| `server.mjs` | Receives the notices and checks every minute |
| `eval/messages.mjs`, `eval/new-messages.mjs` | 40 and 30 messages with the right reading |

## Tests

A separate AI review tried to break the first version and found 15 faults: a caller who rings twice, a photo without words, "we found someone else", a restart in the middle of a booking. All are repaired, and `test/messy.test.mjs` has a test for them.

A second review found that a STOP could be missed right after a restart, that a colleague's message during a booking was overlooked, and that the reading test was too lenient about what the customer wants. Those are repaired too, see `test/stop.test.mjs`. The numbers above are the stricter ones.

`npm test` runs 97 tests, no account and no AI needed. They use a small stand-in for GoHighLevel that refuses every request that does not fit HighLevel's own API description (`test/highlevel-api.json`, from their public repository, CC0).
