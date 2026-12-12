# Home

Home tells the user what's due, as a suggestion only: round types and languages, ordered by how
long since each was practised in a realistic round. It also shows first-attempt counts per language
and links to start a round.

## Sub-features

- `home-due`: the "Due" list, one item per round type and language, with "never practised" or
  "last practised N days ago".
- `home-counts`: "First attempts", with Japanese and English out of 30.
- `home-start`: the link "Start a round" opens `/round/new`.
- `home-status`: a status line links to the status page ("Open the status page").

## How to get to it (user POV)

- Signing in lands here. `/` is Home.
- The "Home" link in the main navigation.

## Driving it with npm run verify

Preconditions: baseline (`up --seed synthetic`).

- **View.** `npm run verify -- drive /`. The ARIA snapshot has region "Home", heading "Home", heading
  "Due" with eight list items, heading "First attempts" reading "Japanese 11 / 30 English 7 / 30",
  and the link "Start a round". Proven 2026-12-12.

## Gotchas

- "N days ago" grows every day against the seed's fixed dates. Never assert on the number.
- "Self-check has never run" is expected locally: the cron job doesn't run here.
- Due is a suggestion. Nothing on Home may block starting any round type.
