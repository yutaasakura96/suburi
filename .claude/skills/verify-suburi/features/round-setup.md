# Round setup

Round setup (`/round/new`) is where the user picks a round type, a language, a length and an
optional role context, then starts. Starting fixes the questions and checks that the scoring model
is reachable before anything else happens.

## Sub-features

- `setup-choices`: the radiogroups "Round type" (Behavioural, Technical, HR, CEO / final),
  "Language" (Japanese, English) and "Length" (3, 5 or 7 questions).
- `setup-research`: the button "Research a company".
- `setup-start`: the button "Start this round".
- `setup-preflight`: when the model can't be reached, an alert says so and no round starts.

## How to get to it (user POV)

- "Start a round" on Home.
- `/round/new` directly.

## Driving it with npm run verify

Preconditions: baseline (`up --seed synthetic`).

- **Choices.** `npm run verify -- drive /round/new`. The ARIA snapshot has heading "Start a round",
  the three radiogroups with "Behavioural", "English" and "5 questions" checked, and the button
  "Start this round". Proven 2026-12-12.
- **Preflight refusal.** A journey checks "3 questions" and clicks "Start this round". It passes
  when `POST /api/rounds` answers 503 (pass `--allow "503 POST .*/api/rounds$"`), an alert reads
  "The scoring model is unreachable. A round cannot start until it recovers.", and the URL stays at
  `/round/new`. Proven 2026-12-12: this is the only start path verify can prove, because it has no
  model.
- **Start, record, score:** unreachable here (no model). Use `e2e/round.spec.ts`.

## Gotchas

- The 503 on start is verify's setup, not a bug. Allow it only on the preflight recipe.
- Research also calls the model, so it fails the same way.
