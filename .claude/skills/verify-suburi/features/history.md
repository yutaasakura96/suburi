# History

History lists every round, newest first, and shows the selected round beside the list. Each
question and follow-up has a 1 to 5 score per rubric dimension and its time. There is never a
composite score. Unscored and abandoned rounds are labelled.

## Sub-features

- `history-list`: navigation "Rounds", with its count and one link per round ("<type> <date>
  <language> · <mode> · <n> questions", and "Unscored — retry scoring" or "Abandoned — not counted in
  progress" where they apply).
- `history-detail`: the selected round. Each dimension is a column (構成, 根拠, 関連性 and so on for
  Japanese), with the rubric, prompt and CV version stamps at the foot.
- `history-study`: "Study past questions" opens `/history/study`.

## How to get to it (user POV)

- The "History" link in the main navigation. `/history` opens the newest round.

## Driving it with npm run verify

Preconditions: baseline (`up --seed synthetic`).

- **List.** `npm run verify -- drive /history`. The navigation "Rounds" shows `7` and seven round
  links. `finalUrl` is `/history/<uuid>`. Proven 2026-12-12.
- **Detail.** `npm run verify -- drive /history --script .claude/skills/verify-suburi/journeys/open-round.ts`.
  It opens "Behavioural 2026-09-12 Japanese". It passes when the URL is `/history/<uuid>` and that
  link has `aria-current="page"`. The screenshot shows Q1 to Q3 with follow-ups, seven dimension
  columns, one "The follow-up was not generated. It is recorded as a gap." row, and no total.
  Proven 2026-12-12.

## Gotchas

- "Retry scoring" needs the model and fails here. Don't treat that as a regression.
- Round ids are random per seed. Find rounds by their accessible name.
- Invariant 1: if any screenshot shows an overall, average or total score, that is a defect, not a
  design.
