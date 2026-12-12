# Suburi verification map

This folder is the maintained source for checking Suburi's user-facing behaviour. Read this index
before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- `npm run db:up` is running.
- `npm run verify -- up --seed synthetic` printed `ready`.
- `npm run verify -- doctor` prints `ok`.
- Only the instance `up` started is ever driven, at `http://localhost:3101`.

## Driving conventions

- The main navigation (`navigation "Main"`) has the links "Home", "Progress", "History" and "CV".
- Use ARIA roles and names. Seeded rounds carry fixed dates, so a link like
  `/^Behavioural 2026-09-12 Japanese/` is stable. Ages like "112 days ago" are not.
- A recipe that starts a round, scores, transcribes or researches needs the model. It can't pass
  here (see the skill's "What this can't verify"). Report it as unreachable here, with that reason.

## Proof and skip reporting

- Keep the `.aria.txt`, `.png` and `.json` for each step that matters.
- Report a path you couldn't reach with the command and the missing precondition. Never report it
  as verified through a different path.

## Feature entry contract

Each file has an H1 title, one paragraph, and four H2 sections: `Sub-features`,
`How to get to it (user POV)`, `Driving it with npm run verify`, `Gotchas`.

## Features

- [Home](./home.md): what's due, first-attempt counts, and the way into a round.
- [History](./history.md): past rounds and one round's per-dimension scores.
- [Round setup](./round-setup.md): choosing type, language and length. Starting needs the model.
- [CV](./cv.md): the Japanese and English application documents, and their claims.
