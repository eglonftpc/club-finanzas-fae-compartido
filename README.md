# Ledgerlands

A point-and-click market-town RPG about money. You walk around a small town, talk to its people and level six skills by actually doing the money thing: earning, budgeting, saving, investing, borrowing and learning.

The town runs in the browser. With the account server, email login keeps one save per player in Postgres. Without that server, or without a hosted database, the same town still runs and saves on this browser.

## Play

Accounts, when you want one save per email:

```bash
npm install
npm run account
```

Then visit <http://127.0.0.1:5173>. Create an account, start a new game, and Continue reads that save back. Sign out and sign in again on another visit and it is the same save.

Opening `index.html` directly, or `python3 -m http.server 5173`, still plays the town. Those paths have no account server, so New game and Continue use this browser's storage.

## Accounts

The account server reads these environment variables. None of them belong in the browser, and none of them are committed.

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | Postgres connection string from Neon or Supabase. One row in `saves` per signed-in email. |
| `DATABASE_URL_UNPOOLED` | Direct connection for `npm run migrate` when `DATABASE_URL` goes through a pooler. |
| `PORT` | Account server port. Defaults to `5173`. |
| `MARKET_SYMBOL` | Ticker for the one market desk. Defaults to `T` (AT&T). No API key. |

Leave `DATABASE_URL` unset and the server uses a local Postgres-compatible database in the process, so login, New game, and Continue still work on this machine. See `.env.example`. Do not commit a `.env` file.

The market desk, on the east-west path, asks the account server for one delayed public quote (Yahoo Finance, no key). It shows the last price, trailing earnings and the price-to-earnings multiple, and a 20-day average of daily closes. On that buy-or-skip choice it teaches two short ideas: a price is the last trade a buyer and a seller accepted, and an earnings multiple is that price divided by trailing earnings per share. Buy writes that share into the same save. Skip leaves the purse alone. If the feed is down, the desk says so and the rest of the town still runs. `MARKET_SYMBOL` changes the ticker; leave it unset for AT&T.

The Guildhall desk is on the path in front of the Exchange. Its function bar reads the delayed print: LAST is the last price, MULT is that price divided by trailing earnings per share, and MOAT is the buy or pass already stored. A research note sits on that same choice. It uses the last price, the earnings multiple, the moat already stored, whether the purse can pay one share rounded up, and where the print sits against the 20-day average already on the quote. Open the guide at that choice for four short lessons: last price, the earnings multiple, a moat, and why the print is delayed. If the feed is down, buy stays shut. No extra key.

The investor desk is just east of the market desk, on the east-west path. Each buy-or-pass names the economic moat in one breath: what would keep a customer from leaving, and whether this deal has that. Seven choices, in order: the Berkshire textile mill (1962–1965), National Indemnity (1967), See’s Candies (1972), Coca-Cola (1988), Dexter Shoe, BNSF (2009–2010), and Apple (2016–2018). Early on, a cheap weak business is a cigar butt: take the one puff and sell, because time works against it. From See’s on, the lesson is a wonderful business at a fair price: moat, return on capital, and free cash flow, and you hold because time works for it. Dexter is the mistake of paying in stock for a business with no moat. Buy or pass writes the choice into the same save. The dollar figures are the historical deals. The town stake is a few coins, so a new clerk can play the first deal and the shift. Email login and the delayed quote are unchanged.

`npm run migrate` applies `migrations/` when `DATABASE_URL` is set, and does nothing when it is not. The account server also creates the tables on startup.

## What's in the game

| Skill | How you train it | What it teaches |
| --- | --- | --- |
| Earning | Tally ledgers at the Counting House, hand them to Foreman Gus | Gross vs net pay, guild tax |
| Budgeting | Sort expenses at the Budget Hall; pay rent from your purse | 50/30/20, needs vs wants |
| Saving | Keep coins in the Bank of Thrift | Compound interest, APY, comparing accounts |
| Investing | Hold assets from the Exchange | Risk and return, diversification, fees |
| Credit | Borrow from the Credit Union and repay on time | APR, amortization, credit scores |
| Knowledge | Answer Scholar Ines's quiz; spot the pyramid scheme | Rule of 72, inflation, scams |

Every month-end (25, 40 or 60 seconds, your choice) rent is due, savings pay interest, prices move, loans come due, inflation nudges costs up and sometimes a surprise bill arrives. A month report shows exactly what happened to your net worth.

The first time you meet Guide Tamsin, a seven-day week starts and the month clock waits. Tally two ledgers for Foreman Gus. He pays the usual piece-rate, then a weekly wage of 40 coins gross (36 after the guild’s 10% tax). You choose whether that net pay goes to the bank or stays in your purse. On day 5 a 70-coin guild due comes due. Banking the wage leaves a new clerk short; keeping it covers the bill and earns nothing. The payday window shows what 36 coins become at 2% APY in one year and in five, which is not enough to pay this week’s bill. Pay Landlady Pim, cover the gap from savings, or put the due on a tab. A tab drops your credit score by 35 (50 if you let day 7 arrive unpaid). While the tab is open the town reacts: the Exchange fee rises from 1 coin to 3, Guildhall Bonds come off the board, the auditor’s desk and the analyst’s orrery stay shut, rent is 4 coins higher, and Warden Hale, Landlady Pim, Broker Marlo and the townspeople say so. Loan Officer Basil will take payments on the tab. Each payment lifts the score a little, up to 15 points once the balance hits zero. The rest of the drop stays. At zero the town opens back up: the Exchange fee returns to 1 coin, Guildhall Bonds go back on the board, the auditor’s desk and the analyst’s orrery answer again, and the 4-coin rent surcharge comes off. Hale, Pim, Marlo and the townspeople say so. After that, the month clock runs again and the old quests are waiting.

Seven quests lead you through the town. The **Next step** card in the corner always tells you what to do and walks you there when clicked.

## Controls

| Input | Action |
| --- | --- |
| Click | Walk, talk or use |
| Right-click / press and hold | All options, including Examine |
| WASD or arrow keys | Walk |
| 1–4, Enter | Pick a dialogue reply or quiz answer |
| P | Pause the clock |
| M | Town map |
| K I Q L J | Skills, pack, quests, ledger, journal tabs |
| Mouse wheel | Zoom |
| Esc | Close |

## Project layout

```
index.html          markup: world, HUD, side panel, title screen
styles.css          all styling (ink, gilt and ledger parchment)
src/data.js         content: skills, items, assets, budget cards, quiz, glossary
src/game.js         engine, world, rules, UI
scripts/bundle.mjs  makes a single-file build in dist/
scripts/account-server.mjs  email login, the one save per player, and the delayed quote
scripts/market.mjs  one delayed public quote, cached, no API key
scripts/db.mjs      Postgres when DATABASE_URL is set, local database otherwise
migrations/         tables for players, sessions, and saves
```

To change what the game teaches, edit `src/data.js`. Quests live in `src/game.js` because their goals read the game state.

## Single-file build

```bash
npm run bundle            # dist/ledgerlands.html
npm run bundle:fragment   # dist/ledgerlands.fragment.html (no <html>/<head>/<body> wrapper)
```

## Notes

- With the account server, one save is kept per email. Settings → Start over erases that save and leaves the account. Without the server, progress stays in this browser's storage.
- Rates, prices and events are simplified and fictional. This is a teaching game, not financial advice.
