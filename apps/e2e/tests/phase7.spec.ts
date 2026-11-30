/** Phase 7 through the real UI: period attendance (FR-047), absence policy (FR-052), server PDFs & exports (FR-081 – FR-083). */
import { expect, test } from "@playwright/test";
import { query, seededGuardian, signIn } from "./fixtures";

test("teachers switch between daily roll call and subject/period attendance", async ({ page }) => {
  const [e] = await query<{ section_id: string; day_of_week: number }>(
    `SELECT e.section_id, e.day_of_week FROM timetable_entries e JOIN tenants t ON t.id = e.tenant_id WHERE t.slug = 'dhaka-ideal' ORDER BY e.section_id, e.day_of_week LIMIT 1`,
  );
  const d = new Date();
  while (d.getDay() !== e!.day_of_week) d.setDate(d.getDate() - 1);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await signIn(page, "principal@dhaka-ideal.test");
  await page.goto(`/en/attendance?section=${e!.section_id}&date=${date}`);
  await expect(page.getByRole("radio", { name: /Daily roll call/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: /Subject \/ period/ }).click();
  const periods = page.getByRole("region", { name: "Today’s periods" });
  await expect(periods).toBeVisible();
  await periods.getByRole("button").first().click();
  await expect(periods.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/mode=period.*subject=.*period=\d/);
  await expect(page.getByRole("list", { name: "Section" })).toBeVisible();
});

test("guardians download an official transcript PDF from the results page", async ({ page }) => {
  const g = await seededGuardian();
  await signIn(page, g.phone);
  await page.goto("/en/portal/results");
  const card = page.locator("article").first();
  await expect(card).toBeVisible();
  const download = page.waitForEvent("download");
  await card.getByRole("button", { name: /Download mark sheet/ }).click();
  expect((await download).suggestedFilename()).toMatch(/^transcript-.*\.pdf$/);
});

test("the owner sees the guardian absence-alert policy; accountants export reports in the background", async ({ page, browser }) => {
  await signIn(page, "principal@dhaka-ideal.test");
  await page.goto("/en/settings/institution");
  await expect(page.getByRole("switch", { name: /Alert guardians when a student is absent/ })).toBeEnabled();

  const acc = await browser.newPage();
  await signIn(acc, "accounts@dhaka-ideal.test");
  await acc.goto("/en/reports?report=outstanding-dues&run=1");
  await expect(acc.locator("table")).toBeVisible();
  const pdf = acc.waitForEvent("download");
  await acc.getByRole("button", { name: "PDF", exact: true }).click();
  expect((await pdf).suggestedFilename()).toMatch(/\.pdf$/);

  await acc.getByRole("button", { name: /Export in background/ }).click();
  await acc.getByRole("menuitem", { name: "Large CSV" }).click();
  const panel = acc.getByRole("region", { name: "Your exports" });
  await expect(panel.getByText("Ready").first()).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByRole("button", { name: "Download" }).first()).toBeVisible();
});
