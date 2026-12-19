# Ticket Duplicate Finder

A tiny static web app: drop in a helpdesk ticket export (CSV) and get back
every ticket whose customer email appears on another ticket — including
obvious typos such as `gmial.com`, `hotmail.con` or a missing letter in the
name — as a CSV of **Ticket ID, Agent, Email, Note**, sorted by
email so each customer's tickets sit together.

Everything runs client-side in the browser, with no libraries. No server,
no upload: the export never leaves your machine, which matters because it is
full of customer emails. The page's Content-Security-Policy forbids any
network connection (`connect-src 'none'`), so even a future bug couldn't send
the data anywhere.

## Using it

Open `index.html` directly in a browser, or host the folder as a static site
(e.g. GitHub Pages). Then drop in the export. Results show instantly; click
**Download duplicates CSV** for Ticket ID, Agent, Email and Note, or
**Download with all columns** for the same rows with every column from the
export and the Note added at the end.

The export needs `Ticket ID` and `Email` columns. `Agent` is optional — if
the export doesn't include it, the result won't either.

## How typos are matched

- **Domain typos**: a domain that appears at most twice in the export and is
  1–2 edits away from a well-known mail domain (1 edit for short ones like
  `me.com`). Swapped letters count as one edit. Swapping one real country
  domain for another (`gmx.at` vs `gmx.de`) is never treated as a typo, and
  real look-alikes (`myyahoo.com`, `online.de`, …) are listed in `NOT_TYPOS`
  in `dupes.js`.
- **Name typos**: two addresses on the same domain that differ only by dots,
  or by one extra/missing character in a name of 8+ characters
  (`annabellejones@` / `annabelejones@`). Different digits (`john1` / `john2`) are
  never merged.
- **Same inbox**: `x@googlemail.com` and `x@gmail.com` are one Google
  mailbox, so they're grouped and noted as *Same inbox as …*, not as a typo
  (`ALIASES` in `dupes.js`).

Typos that don't match any other ticket are listed separately on the page
(they aren't duplicates, but the customer's email may still want fixing).
Matching is a best guess: check a highlighted row before acting on it.

## Files

- `dupes.js` — all the logic, no DOM; also loads in Node for testing.
- `app.js` — page wiring.
- `index.html` — the page.
