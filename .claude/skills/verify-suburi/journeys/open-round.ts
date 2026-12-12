/**
 * Journey: open one past round from History and see its questions.
 *
 *   npm run verify -- drive /history --script .claude/skills/verify-suburi/journeys/open-round.ts
 *
 * Needs the synthetic record (`up --seed synthetic`). Its rounds carry fixed dates.
 */
import { expect, type Page } from "@playwright/test";

export default async function journey(page: Page, evidence: { dir: string; label: string }) {
  const rounds = page.getByRole("navigation", { name: "Rounds" });
  const round = rounds.getByRole("link", { name: /^Behavioural 2026-09-12 Japanese/ });
  await expect(round).toBeVisible();
  await page.screenshot({ path: `${evidence.dir}/${evidence.label}-1-list.png` });
  await round.click();
  await expect(page).toHaveURL(/\/history\/[0-9a-f-]{36}$/);
  await expect(round).toHaveAttribute("aria-current", "page");
}
