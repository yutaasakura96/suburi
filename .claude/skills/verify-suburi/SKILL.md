---
name: verify-suburi
description: Start Suburi as a production build on a disposable local database with the synthetic record, drive its screens in a headless browser with a fake microphone, and keep screenshots, ARIA snapshots and error reports as proof. Use after any UI or API change in this repo, before calling it done, or to check a screen, journey or bug fix locally.
---

# Verify Suburi

`npm run verify` runs `next build` and `next start` on `localhost:3101` against its own database,
`suburi_verify`, on the docker-compose Postgres (`localhost:5433`). It doesn't touch `next dev`
(3000), the e2e build (3100), or any Neon branch.

- Every secret is a placeholder, and the server gets none of `.env.local`'s values for the database,
  auth, OpenAI, S3, Sentry or cron.
- Audio goes to the e2e mock S3 on port 3198.
- Model calls go to a closed local port and fail, so **nothing reaches OpenAI and nothing is spent**.

**Never:** Neon `main` holds the real CV. The CLI refuses any database that isn't a local
`suburi_verify`, or any URL with parameters, in code, before anything connects. Don't work around
that, and don't verify on Neon `develop` with this skill.

## Launch

```bash
npm run db:up                               # the docker-compose Postgres, if not already up
npm run verify -- up --seed synthetic       # rebuild suburi_verify, seed, sign in, build, start
```

- `--seed synthetic` loads the record Neon `develop` gets (`scripts/seed-develop.mts`): two CVs (応募書類
  for 𠮷田 美咲, a CV for Alex Morgan), rubrics, questions, seven past rounds and research. Without it
  you get only the user row: empty states.
- `--keep` reuses the database and only mints a new session.
- `--no-build` skips `next build`. Use it only when no app code changed since the last build.

`up` takes about 25 seconds with the build. It fails fast if port 3101 or 3198 is in use, for
example by a running `npm run test:e2e`.

## Doctor

```bash
npm run verify -- doctor
```

It checks four things:
- the server was started by `up`
- `/sign-in` answers 200
- `/` without a session redirects to `/sign-in`
- `/` with the verify session doesn't

The server's output is in `.verify/server.log`.

## Drive

```bash
npm run verify -- drive /history
npm run verify -- drive /history --script .claude/skills/verify-suburi/journeys/open-round.ts
npm run verify -- drive /cv --label before      # change code, down, up, then:
npm run verify -- drive /cv --label after
```

- Each drive opens a **new 1440x900 Chromium context** with the e2e suite's fake microphone and the
  verify session.
- It refuses any origin but `http://localhost:3101`.
- It exits 1 if the journey fails or if there is a console error, page error, or a request that
  answered 400 or above.
- Cancelled Next.js prefetches (`?_rsc=` with `ERR_ABORTED`) are ignored.
- `--allow "<regex>"` marks a response the app gives on purpose.

Suburi is desktop-only by design, so leave the viewport alone unless the change is about that
statement.

**Journeys** live inside the repo, because `@playwright/test` resolves only from here. Reusable ones go
in `journeys/`, throwaway ones in `.verify/`. A journey's default export gets the page and
`{ dir, label }`. Use roles and accessible names, as in
[journeys/open-round.ts](journeys/open-round.ts).

## What this can't verify

Anything that calls the model: starting a round (question generation), scoring, follow-ups,
transcription, research. Those steps answer "The scoring model is unreachable" here, by design. Use
the e2e specs (`e2e/round.spec.ts` and the rest), which script `e2e/mock-openai.ts` per test, or
`develop` on Vercel. What `drive` does cover is every screen that reads stored rounds, scores, CVs
and research.

## Evidence

`.verify/evidence/<time>-<page>/` (gitignored):

| File | Contents |
| --- | --- |
| `<label>.png` | screenshot |
| `<label>.aria.txt` | the ARIA snapshot. Read this first |
| `<label>.json` | final URL, viewport, every error |

Proof rules:
- Use the real user path.
- Capture the action and the resulting state.
- Read a mutation back from a second view.
- Take a `before` and an `after` for visual changes.
- Check invariants on screen where they apply: no composite score anywhere, first attempts
  unchanged.

## Cleanup

```bash
npm run verify -- down
```

`down` stops the group `up` started (the server, `next start` and the mock S3), by its recorded
process ID. Evidence stays.

## Feature map

[features/README.md](features/README.md). When routes or screens change, run
`maintain-verification-skill`.
