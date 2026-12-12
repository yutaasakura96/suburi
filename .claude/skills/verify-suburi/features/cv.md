# CV

CV shows the current version of each application document, in Japanese (応募書類: 履歴書, 職務経歴書
and project notes) and in English (CV and project notes). Each claim that past answers have used
is marked with a heavier underline. A new version is made, never an edit in place.

## Sub-features

- `cv-ja`: the region "応募書類", with its version, date and claim counts ("記載事項 9件・未使用 9件").
- `cv-en`: the region "CV", with its version and "7 claims · 7 never used".
- `cv-new-version`: the button "新しいバージョンをつくる" starts a new version.

## How to get to it (user POV)

- The "CV" link in the main navigation.

## Driving it with npm run verify

Preconditions: baseline (`up --seed synthetic`).

- **View.** `npm run verify -- drive /cv`. The ARIA snapshot has region "応募書類" (headings 履歴書,
  職務経歴書, 在庫連携バッチ再設計) and region "CV" (headings CV, PostgreSQL migration). Every name and
  address is invented: 𠮷田 美咲, Alex Morgan, `example.test`. Proven 2026-12-12.
- **New version:** not yet driven. Saving a version extracts claims with the model, so expect the
  model-unreachable path here.

## Gotchas

- The seed's family name is 𠮷田, with 𠮷 (tsuchi-yoshi), a character outside the Basic
  Multilingual Plane. It should render as written. 吉 or an empty box is worth a look.
- CV text must never appear in logs (AGENTS.md). Check `.verify/server.log` after a CV change.
