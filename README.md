# Oddscalc

A small Firefox extension that finds possible arbitrage in Over/Under player markets on oddschecker.com,
such as shots on target. Written in January 2026 in plain JavaScript, with no libraries. Built with AI
assistance for writing the code as I hadn't used JavaScript before.

## What it does

Oddschecker lists every bookmaker's price for each outcome, but doesn't show how the best prices on
opposite sides combine. This extension adds a panel to the page that:

1. lists the markets on the page and lets you pick one
2. pairs each player's Over and Under prices for the same line (e.g. over/under 0.5 shots)
3. takes the best price on each side and adds up the implied probabilities
4. sorts the lines so the lowest totals come first

## How the maths works

Decimal odds of `d` imply a probability of `1 / d`. For the two sides of a line, the total is

```
1 / best_over + 1 / best_under
```

Bookmakers normally build in a margin, so this comes to more than 100%. If it's under 100%, backing both
sides in the right proportions would, on paper, return a profit whichever way it goes.

| Best Over | Best Under | Total | |
|---|---|---|---|
| 6/5 (2.20) | Evens (2.00) | 45.45% + 50.00% = 95.45% | possible arbitrage |
| 2/1 (3.00) | 1/3 (1.33) | 33.33% + 75.00% = 108.33% | bookmaker margin |

## Install

1. Download this folder.
2. Open `about:debugging#/runtime/this-firefox`.
3. Choose **Load Temporary Add-on** and select `manifest.json`. Firefox removes it when you restart.
4. Open a match on oddschecker.com, expand a player market and click **Odds View**. If the button
   is missing, allow the extension to access the site from the extensions menu.

## Limits

- A total under 100% is a lead, not a guaranteed profit. Prices move, stakes get limited, and bookmakers can
  have different rules for settling the same bet.
- It doesn't show which bookmaker offers each price, or work out stakes.
- It only reads lines written like "Player Name Over 0.5".
- It depends on the site's HTML class names, so a redesign would break it.
- Known bug: the panel reopens after being closed if the page updates. The code is left as I used it, so this
  isn't fixed.

It reads only the page already open in your browser. It doesn't collect or send data, fetch other pages or
place bets. Check the site's terms before using it. Not affiliated with Oddschecker, and not betting advice.
